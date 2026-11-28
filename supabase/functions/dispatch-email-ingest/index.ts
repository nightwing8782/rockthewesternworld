import * as cheerio from 'npm:cheerio@1.2.0';
import { createAdminSupabaseClient } from '../_shared/auth.ts';
import { handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';
import {
  sendInstantAlertEmail,
  type DiscoveryNoteCandidate,
} from '../_shared/email.ts';
import {
  extractOutboundLinks,
  extractPlainTextSummary,
  isSameSiteDomain,
  normalizeDomain,
} from '../_shared/feed-parser.ts';

interface DispatchSourceRow {
  id: string;
  name: string;
  site_url: string;
  feed_url: string;
  alert_mode: 'instant' | 'daily_digest';
  is_active: boolean;
  capture_method?: 'rss' | 'email' | 'clip';
  inbound_sender_pattern?: string | null;
}

interface ResendReceivedEmail {
  id: string;
  from: string;
  to: string[];
  subject: string;
  html?: string | null;
  text?: string | null;
  created_at?: string;
  message_id?: string;
  reply_to?: string[] | string | null;
  headers?: Record<string, string>;
}

function timingSafeEqualString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Verifies Resend's Svix webhook signature (`svix-id`, `svix-timestamp`,
 * `svix-signature`) using native Web Crypto HMAC-SHA256.
 * Also supports `Authorization: Bearer <CRON_SECRET>` for direct CLI testing.
 */
async function verifyWebhookAuth(
  req: Request,
  rawBody: string
): Promise<boolean> {
  const authHeader = req.headers.get('authorization')?.trim() ?? '';
  const cronSecret = Deno.env.get('CRON_SECRET')?.trim();
  if (
    cronSecret &&
    authHeader.toLowerCase().startsWith('bearer ') &&
    timingSafeEqualString(authHeader.slice(7).trim(), cronSecret)
  ) {
    return true;
  }

  const webhookSecret = Deno.env.get('RESEND_WEBHOOK_SECRET')?.trim();
  if (!webhookSecret) {
    return false;
  }

  const svixId = req.headers.get('svix-id')?.trim();
  const svixTimestamp = req.headers.get('svix-timestamp')?.trim();
  const svixSignature = req.headers.get('svix-signature')?.trim();
  if (!svixId || !svixTimestamp || !svixSignature) {
    return false;
  }

  // Enforce 5-minute replay tolerance window
  const tsSeconds = Number(svixTimestamp);
  if (!Number.isFinite(tsSeconds)) return false;
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - tsSeconds) > 300) {
    return false;
  }

  const secretKeyPart = webhookSecret.startsWith('whsec_')
    ? webhookSecret.slice(6)
    : webhookSecret;

  let keyBytes: Uint8Array<ArrayBuffer>;
  try {
    keyBytes = base64ToBytes(secretKeyPart);
  } catch {
    return false;
  }

  const signedPayload = `${svixId}.${svixTimestamp}.${rawBody}`;
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const sigBuffer = await crypto.subtle.sign(
    'HMAC',
    cryptoKey,
    new TextEncoder().encode(signedPayload)
  );
  const expectedSig = bytesToBase64(new Uint8Array(sigBuffer));

  // Header format: "v1,<base64> v1,<base64>"
  const candidates = svixSignature.split(/\s+/);
  for (const candidate of candidates) {
    const [version, signature] = candidate.split(',', 2);
    if (version === 'v1' && signature && timingSafeEqualString(signature, expectedSig)) {
      return true;
    }
  }

  return false;
}

async function fetchResendReceivedEmail(
  emailId: string
): Promise<ResendReceivedEmail> {
  const apiKey = Deno.env.get('RESEND_API_KEY')?.trim();
  if (!apiKey) {
    throw new Error(
      'Missing RESEND_API_KEY secret (must have Full access for Receiving API).'
    );
  }

  const res = await fetch(
    `https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(15_000),
    }
  );

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      `Resend Receiving API failed (${res.status}): ${body?.message || body?.error || res.statusText}`
    );
  }

  return body as ResendReceivedEmail;
}

function cleanSubject(rawSubject: string | undefined): string {
  const cleaned = (rawSubject ?? 'Untitled Newsletter Dispatch')
    .replace(/^(?:\s*(?:fwd?|fw|re)\s*:\s*)+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Untitled Newsletter Dispatch';
}

function parseDisplayAuthor(rawFrom: string | undefined): string | null {
  if (!rawFrom) return null;
  const trimmed = rawFrom.trim();
  const angleMatch = trimmed.match(/^"?([^"<]+?)"?\s*<[^>]+>/);
  if (angleMatch && angleMatch[1]?.trim()) {
    return angleMatch[1].trim();
  }
  return trimmed.split('@')[0] || null;
}

/**
 * Extracts original sender hints from Gmail/Apple Mail forwarded message blocks
 * so forwarded newsletters match the real paid publication rather than the user's own email.
 */
function extractForwardedHeaderText(
  textBody: string | null | undefined,
  htmlBody: string | null | undefined
): string {
  const snippet = (textBody || htmlBody || '').slice(0, 2500);
  const lines = snippet.split(/\r?\n/).slice(0, 40);
  const relevant = lines.filter((line) =>
    /(?:from:|reply-to:|subject:|forwarded message|substack|patreon|puck\.news|platformer|offmessage|lawdork|lenny|foreignpolicy)/i.test(
      line
    )
  );
  return relevant.join(' ');
}

/**
 * Extracts the original newsletter author from a Gmail/Apple Mail manual
 * forward block (e.g. "---------- Forwarded message ---------\nFrom: Casey Newton <...>").
 */
function extractOriginalForwardedAuthor(
  textBody: string | null | undefined,
  htmlBody: string | null | undefined
): string | null {
  const sourceText =
    textBody ||
    (htmlBody ? cheerio.load(htmlBody).text() : '');
  const head = sourceText.slice(0, 2000);
  const blockMatch = head.match(
    /(?:-{3,}\s*Forwarded message\s*-{3,}|Begin forwarded message\s*:)[\s\S]{0,600}?From:\s*([^\r\n]+)/i
  );
  if (!blockMatch?.[1]) return null;
  const rawFrom = blockMatch[1]
    .replace(/\s+(?:Date|Sent|Subject|To):[\s\S]*$/i, '')
    .trim();
  return parseDisplayAuthor(rawFrom);
}

/**
 * Strips leading Gmail/Apple Mail manual forward header blocks from plain text.
 */
function stripForwardedHeaderFromText(rawText: string | null | undefined): string {
  if (!rawText) return '';
  return rawText
    .replace(
      /^\s*(?:[\s\S]{0,120}?)(?:-{3,}\s*Forwarded message\s*-{3,}|Begin forwarded message\s*:)\s*(?:\r?\n)+(?:(?:From|Date|Sent|Subject|To|Cc|Reply-To):[^\r\n]*(?:\r?\n)+){1,8}/i,
      ''
    )
    .trim();
}

function matchEmailSource(
  email: ResendReceivedEmail,
  emailSources: DispatchSourceRow[]
): DispatchSourceRow | null {
  const replyToText = Array.isArray(email.reply_to)
    ? email.reply_to.join(' ')
    : (email.reply_to ?? '');
  const toText = Array.isArray(email.to) ? email.to.join(' ') : '';
  const forwardedHint = extractForwardedHeaderText(email.text, email.html);
  const listId = email.headers?.['list-id'] ?? email.headers?.['List-Id'] ?? '';

  const haystack = [
    email.from ?? '',
    replyToText,
    toText,
    listId,
    email.subject ?? '',
    forwardedHint,
  ]
    .join(' ')
    .toLowerCase();

  for (const source of emailSources) {
    if (!source.is_active) continue;

    // 1. Explicit comma-separated patterns configured on dispatch_sources.inbound_sender_pattern
    if (source.inbound_sender_pattern) {
      const patterns = source.inbound_sender_pattern
        .split(',')
        .map((p) => p.trim().toLowerCase())
        .filter(Boolean);
      if (patterns.some((pat) => haystack.includes(pat))) {
        return source;
      }
    }

    // 2. Match source domain (ignoring generic patreon.com/substack.com apex to prevent false positives)
    const domain = normalizeDomain(source.site_url);
    if (
      domain &&
      domain !== 'patreon.com' &&
      domain !== 'substack.com' &&
      haystack.includes(domain)
    ) {
      return source;
    }
  }

  return null;
}

/**
 * Strips email tracking pixels, boilerplate style/script tags, and Gmail forward
 * headers while trying to extract a canonical "Read online / View in browser" URL.
 */
function cleanNewsletterHtml(
  rawHtml: string | null | undefined,
  rawText: string | null | undefined,
  sourceSiteUrl: string
): { contentHtml: string; canonicalUrl: string | null } {
  if (!rawHtml || !rawHtml.trim()) {
    const cleanedPlain = stripForwardedHeaderFromText(rawText);
    const escaped = cleanedPlain
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    const paragraphs = escaped
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => `<p>${p.replace(/\n/g, '<br />')}</p>`)
      .join('');
    return { contentHtml: paragraphs, canonicalUrl: null };
  }

  const $ = cheerio.load(rawHtml);

  // Extract canonical web article URL before stripping header/footer links
  let canonicalUrl: string | null = null;
  const sourceDomain = normalizeDomain(sourceSiteUrl);
  $('a[href^="http"]').each((_, el) => {
    if (canonicalUrl) return;
    const href = $(el).attr('href')?.trim() ?? '';
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    if (
      /(?:read\s+(?:in\s+(?:browser|app)|online|full\s+post|more|on\s+the\s+web)|view\s+(?:in\s+browser|online|post))/i.test(
        text
      )
    ) {
      canonicalUrl = href;
      return;
    }
    if (
      sourceDomain &&
      href.toLowerCase().includes(sourceDomain) &&
      /(?:\/p\/|\/posts\/|\/\d{4}\/)/.test(href) &&
      !/unsubscribe|manage|account|subscribe|settings/i.test(href)
    ) {
      canonicalUrl = href;
    }
  });

  // Remove executable, hidden preheader, and Gmail forward attribution elements
  $(
    'script, style, noscript, iframe, form, head, meta, link, title, .gmail_attr'
  ).remove();

  // Remove manual Gmail / Apple Mail forwarded-message header blocks even without .gmail_attr
  $('div, p, span').each((_, el) => {
    const $el = $(el);
    if ($el.find('table, article').length > 0) return;
    const text = $el.text().replace(/\s+/g, ' ').trim();
    if (
      text.length > 0 &&
      text.length < 700 &&
      /^(?:-{3,}\s*Forwarded message\s*-{3,}|Begin forwarded message\s*:)/i.test(
        text
      )
    ) {
      $el.remove();
    }
  });

  // Remove 1x1 tracking pixels and open-tracking beacons
  $('img').each((_, el) => {
    const width = $(el).attr('width');
    const height = $(el).attr('height');
    const src = ($(el).attr('src') ?? '').toLowerCase();
    if (
      width === '1' ||
      height === '1' ||
      width === '0' ||
      height === '0' ||
      /\/open\?|track|pixel|beacon|list-manage\.com\/track|substack\.com\/open/i.test(
        src
      )
    ) {
      $(el).remove();
    }
  });

  // Remove common newsletter footer blocks containing unsubscribe links
  $('table, div, p, footer').each((_, el) => {
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    if (
      text.length < 400 &&
      /(?:unsubscribe|manage your subscription|update your preferences|start writing|get the app)/i.test(
        text
      )
    ) {
      $(el).remove();
    }
  });

  const bodyHtml = $('body').length > 0 ? $('body').html() : $.html();
  return {
    contentHtml: (bodyHtml ?? '').trim(),
    canonicalUrl,
  };
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  }

  const startedAt = Date.now();
  const rawBody = await req.text();

  try {
    const isAuthorized = await verifyWebhookAuth(req, rawBody);
    if (!isAuthorized) {
      return jsonResponse(
        { ok: false, error: 'Unauthorized: invalid webhook signature or token.' },
        401
      );
    }

    const payload = JSON.parse(rawBody || '{}');
    let email: ResendReceivedEmail;

    if (payload.type === 'email.received' && payload.data?.email_id) {
      // Official Resend Inbound webhook (metadata-only -> fetch body from Receiving API)
      email = await fetchResendReceivedEmail(String(payload.data.email_id));
      if (!email.id) email.id = String(payload.data.email_id);
      if (!email.from && payload.data.from) email.from = String(payload.data.from);
      if (!email.subject && payload.data.subject) {
        email.subject = String(payload.data.subject);
      }
      if (!email.message_id && payload.data.message_id) {
        email.message_id = String(payload.data.message_id);
      }
      if (!email.created_at && payload.data.created_at) {
        email.created_at = String(payload.data.created_at);
      }
    } else if (payload.type && payload.type !== 'email.received') {
      // Acknowledge non-inbound Resend events cleanly
      return jsonResponse({
        ok: true,
        ignored: true,
        reason: `Event type ${payload.type} ignored by dispatch-email-ingest.`,
      });
    } else if (payload.subject && (payload.html || payload.text)) {
      // Direct JSON test payload (when authorized with CRON_SECRET)
      email = {
        id: String(payload.id || crypto.randomUUID()),
        from: String(payload.from || 'unknown@newsletter.local'),
        to: Array.isArray(payload.to) ? payload.to : [],
        subject: String(payload.subject),
        html: payload.html ?? null,
        text: payload.text ?? null,
        created_at: payload.created_at || new Date().toISOString(),
        message_id: payload.message_id || undefined,
      };
    } else {
      return jsonResponse(
        { ok: false, error: 'Unrecognized inbound email payload.' },
        400
      );
    }

    const supabase = createAdminSupabaseClient();

    const { data: allSourcesData, error: sourcesErr } = await supabase
      .from('dispatch_sources')
      .select('*');

    if (sourcesErr) {
      return jsonResponse(
        { ok: false, error: `Failed loading dispatch_sources: ${sourcesErr.message}` },
        500
      );
    }

    const allSources = (allSourcesData ?? []) as DispatchSourceRow[];
    const emailSources = allSources.filter(
      (s) => s.capture_method === 'email' || Boolean(s.inbound_sender_pattern)
    );

    const matchedSource = matchEmailSource(email, emailSources);
    if (!matchedSource) {
      // Return 200 OK so Resend does not retry promotional / excluded emails
      return jsonResponse({
        ok: true,
        ignored: true,
        reason: 'Sender did not match any active paid email source in dispatch_sources.',
        from: email.from,
        subject: email.subject,
        durationMs: Date.now() - startedAt,
      });
    }

    const guid = `email:${(email.message_id || email.id).trim()}`;
    const { data: existingPost } = await supabase
      .from('dispatch_posts')
      .select('id')
      .eq('guid', guid)
      .maybeSingle();

    if (existingPost) {
      return jsonResponse({
        ok: true,
        duplicate: true,
        postId: existingPost.id,
        sourceName: matchedSource.name,
        durationMs: Date.now() - startedAt,
      });
    }

    const { contentHtml, canonicalUrl } = cleanNewsletterHtml(
      email.html,
      email.text,
      matchedSource.site_url
    );

    const title = cleanSubject(email.subject);
    const postUrl =
      canonicalUrl ||
      `${matchedSource.site_url.replace(/\/$/, '')}/#dispatch-email-${encodeURIComponent(email.id)}`;
    const cleanedPlainText = stripForwardedHeaderFromText(email.text);
    const summary = extractPlainTextSummary(
      contentHtml || cleanedPlainText,
      280
    );
    const outboundLinks = extractOutboundLinks(
      contentHtml,
      matchedSource.site_url
    );
    const publishedAt =
      email.created_at && !Number.isNaN(Date.parse(email.created_at))
        ? new Date(email.created_at).toISOString()
        : new Date().toISOString();
    const author =
      extractOriginalForwardedAuthor(email.text, email.html) ||
      parseDisplayAuthor(email.from);

    const { data: insertedPost, error: insertErr } = await supabase
      .from('dispatch_posts')
      .insert({
        source_id: matchedSource.id,
        guid,
        title,
        url: postUrl,
        author,
        published_at: publishedAt,
        summary,
        content_html: contentHtml || null,
        outbound_links: outboundLinks,
        is_emailed: false,
        is_starred: false,
      })
      .select('*')
      .single();

    if (insertErr) {
      if (insertErr.code === '23505') {
        return jsonResponse({
          ok: true,
          duplicate: true,
          sourceName: matchedSource.name,
          durationMs: Date.now() - startedAt,
        });
      }
      throw new Error(`Failed inserting dispatch_posts: ${insertErr.message}`);
    }

    // Update Discovery Radar candidates from newsletter outbound links
    const subscribedDomains = new Set<string>();
    for (const s of allSources) {
      const d = normalizeDomain(s.site_url);
      if (d) subscribedDomains.add(d);
    }

    let candidatesTouched = 0;
    const newlyDiscovered: DiscoveryNoteCandidate[] = [];
    const seenDomains = new Set<string>();
    const candidateLinks = outboundLinks.filter((link) => {
      if (seenDomains.has(link.domain)) return false;
      for (const sub of subscribedDomains) {
        if (isSameSiteDomain(link.domain, sub)) return false;
      }
      seenDomains.add(link.domain);
      return true;
    });

    if (candidateLinks.length > 0) {
      const domains = candidateLinks.map((l) => l.domain);
      const { data: existingCands } = await supabase
        .from('dispatch_candidates')
        .select('id, domain, mention_count')
        .in('domain', domains);

      const existingMap = new Map(
        (existingCands ?? []).map(
          (c: { id: string; domain: string; mention_count: number }) => [
            c.domain,
            c,
          ]
        )
      );

      const nowIso = new Date().toISOString();
      const toInsert = [];

      for (const link of candidateLinks.slice(0, 25)) {
        const existing = existingMap.get(link.domain);
        if (existing) {
          await supabase
            .from('dispatch_candidates')
            .update({
              mention_count: existing.mention_count + 1,
              sample_post_url: link.url,
              sample_title: link.context || link.anchor_text || title,
              found_via_source_id: matchedSource.id,
              last_seen_at: nowIso,
            })
            .eq('id', existing.id);
          candidatesTouched += 1;
        } else {
          newlyDiscovered.push({
            domain: link.domain,
            samplePostUrl: link.url,
            sampleTitle: link.context || link.anchor_text || null,
          });
          toInsert.push({
            domain: link.domain,
            sample_post_url: link.url,
            sample_title: link.context || link.anchor_text || title,
            found_via_source_id: matchedSource.id,
            mention_count: 1,
            status: 'pending',
            last_seen_at: nowIso,
          });
        }
      }

      if (toInsert.length > 0) {
        await supabase.from('dispatch_candidates').insert(toInsert);
        candidatesTouched += toInsert.length;
      }
    }

    await supabase
      .from('dispatch_sources')
      .update({ last_fetched_at: new Date().toISOString() })
      .eq('id', matchedSource.id);

    // Optional instant alert if source is set to `instant`
    let instantAlertSent = false;
    if (matchedSource.alert_mode === 'instant' && insertedPost) {
      try {
        await sendInstantAlertEmail({
          sourceName: matchedSource.name,
          sourceSiteUrl: matchedSource.site_url,
          postTitle: title,
          postUrl,
          author,
          publishedAt,
          summary,
          newCandidates: newlyDiscovered,
        });
        await supabase
          .from('dispatch_posts')
          .update({ is_emailed: true })
          .eq('id', insertedPost.id);
        instantAlertSent = true;
      } catch {
        // Non-fatal; post is already stored cleanly
      }
    }

    return jsonResponse({
      ok: true,
      postId: insertedPost.id,
      sourceId: matchedSource.id,
      sourceName: matchedSource.name,
      title,
      url: postUrl,
      candidatesTouched,
      instantAlertSent,
      durationMs: Date.now() - startedAt,
    });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      500
    );
  }
});
