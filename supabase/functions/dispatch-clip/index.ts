import * as cheerio from 'npm:cheerio@1.2.0';
import {
  createAdminSupabaseClient,
  verifyDispatchAccess,
} from '../_shared/auth.ts';
import { handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';
import {
  extractOutboundLinks,
  extractPlainTextSummary,
  isSameSiteDomain,
  normalizeDomain,
} from '../_shared/feed-parser.ts';

interface ClipPayload {
  url: string;
  title?: string | null;
  author?: string | null;
  siteName?: string | null;
  publishedAt?: string | null;
  summary?: string | null;
  contentHtml?: string | null;
  autoStar?: boolean;
}

const KNOWN_PUBLICATION_NAMES: Record<string, string> = {
  'nytimes.com': 'The New York Times',
  'theatlantic.com': 'The Atlantic',
  'vanityfair.com': 'Vanity Fair',
  'newyorker.com': 'The New Yorker',
  'wired.com': 'WIRED',
  'harpers.org': "Harper's Magazine",
  'theparisreview.org': 'The Paris Review',
  'nybooks.com': 'The New York Review of Books',
  'nationalgeographic.com': 'National Geographic',
  'foreignpolicy.com': 'Foreign Policy',
  'puck.news': 'Puck',
  'writersdigest.com': "Writer's Digest",
  'kentucky.com': 'Lexington Herald-Leader',
  '177milkstreet.com': "Christopher Kimball's Milk Street",
  'americastestkitchen.com': "Cook's Illustrated",
  'medium.com': 'Medium',
};

function cleanClippedHtml(
  rawHtml: string | null | undefined,
  baseUrl: string
): string | null {
  if (!rawHtml?.trim()) return null;

  const $ = cheerio.load(rawHtml, null, false);
  $(
    'script, style, noscript, iframe, form, input, button, select, textarea, svg, nav, aside'
  ).remove();

  // Resolve relative links & images against the clipped article's URL
  $('a[href]').each((_, el) => {
    const raw = $(el).attr('href')?.trim();
    if (!raw) return;
    try {
      const resolved = new URL(raw, baseUrl);
      if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
        $(el).attr('href', resolved.toString());
        $(el).attr('target', '_blank');
        $(el).attr('rel', 'noopener noreferrer');
      } else {
        $(el).removeAttr('href');
      }
    } catch {
      $(el).removeAttr('href');
    }
  });

  $('img[src]').each((_, el) => {
    const raw = $(el).attr('src')?.trim();
    if (!raw) {
      $(el).remove();
      return;
    }
    try {
      const resolved = new URL(raw, baseUrl);
      if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
        $(el).attr('src', resolved.toString());
        $(el).removeAttr('srcset');
      } else {
        $(el).remove();
      }
    } catch {
      $(el).remove();
    }
  });

  const cleaned = $.html().trim();
  return cleaned || null;
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  }

  const startedAt = Date.now();

  try {
    const supabase = createAdminSupabaseClient();
    const authError = await verifyDispatchAccess(req, supabase);
    if (authError) return authError;

    const body = (await req.json().catch(() => null)) as ClipPayload | null;
    if (!body || typeof body.url !== 'string' || !body.url.trim()) {
      return jsonResponse(
        { ok: false, error: 'Missing required `url` in clip payload.' },
        400
      );
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(body.url.trim());
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        throw new Error('Only http(s) URLs are supported.');
      }
    } catch {
      return jsonResponse(
        { ok: false, error: 'Invalid http(s) article URL.' },
        400
      );
    }

    // Strip tracking query params for clean canonical URL deduplication
    parsedUrl.hash = '';
    for (const param of [
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'utm_term',
      'utm_content',
      'fbclid',
      'gclid',
      'smid',
      'unlocked_article_code',
    ]) {
      parsedUrl.searchParams.delete(param);
    }
    const canonicalUrl = parsedUrl.toString();
    const domain = parsedUrl.hostname.toLowerCase().replace(/^www\./, '');
    const siteUrl = `${parsedUrl.origin}/`;

    // 1. Find existing matching source by domain, or auto-create a `capture_method = 'clip'` source
    const { data: allSources, error: sourcesErr } = await supabase
      .from('dispatch_sources')
      .select('id, name, site_url, feed_url, capture_method');

    if (sourcesErr) {
      throw new Error(`Failed loading dispatch_sources: ${sourcesErr.message}`);
    }

    type SourceBrief = {
      id: string;
      name: string;
      site_url: string;
      feed_url: string;
      capture_method?: string;
    };

    const sourceList = (allSources ?? []) as SourceBrief[];
    let targetSource = sourceList.find((s) =>
      isSameSiteDomain(domain, normalizeDomain(s.site_url))
    );

    if (!targetSource) {
      const displayName =
        KNOWN_PUBLICATION_NAMES[domain] ||
        body.siteName?.trim() ||
        domain;

      const { data: createdSource, error: createErr } = await supabase
        .from('dispatch_sources')
        .insert({
          name: displayName,
          site_url: siteUrl,
          feed_url: `clip://${domain}`,
          alert_mode: 'daily_digest',
          is_active: true,
          capture_method: 'clip',
        })
        .select('id, name, site_url, feed_url, capture_method')
        .single();

      if (createErr) {
        throw new Error(
          `Failed creating clipped publication source: ${createErr.message}`
        );
      }

      targetSource = createdSource as SourceBrief;
    }

    // 2. Sanitize clipped full-text HTML & extract summary / outbound links
    const cleanedHtml = cleanClippedHtml(body.contentHtml, canonicalUrl);
    const title = body.title?.replace(/\s+/g, ' ').trim() || canonicalUrl;
    const author = body.author?.replace(/\s+/g, ' ').trim() || null;
    const summary =
      extractPlainTextSummary(body.summary || cleanedHtml, 280) || null;
    const outboundLinks = extractOutboundLinks(cleanedHtml, siteUrl);
    const publishedAt =
      body.publishedAt && !Number.isNaN(Date.parse(body.publishedAt))
        ? new Date(body.publishedAt).toISOString()
        : new Date().toISOString();
    const shouldStar = body.autoStar !== false;

    // 3. Upsert by canonical URL so re-clipping an article refreshes its full text cleanly
    const { data: existingPost } = await supabase
      .from('dispatch_posts')
      .select('id')
      .eq('url', canonicalUrl)
      .maybeSingle();

    let savedPostId: string;
    let updatedExisting = false;

    if (existingPost) {
      const { error: updateErr } = await supabase
        .from('dispatch_posts')
        .update({
          title,
          author,
          summary,
          content_html: cleanedHtml,
          outbound_links: outboundLinks,
          ...(shouldStar ? { is_starred: true } : {}),
        })
        .eq('id', existingPost.id);

      if (updateErr) {
        throw new Error(
          `Failed updating clipped dispatch_post: ${updateErr.message}`
        );
      }
      savedPostId = existingPost.id;
      updatedExisting = true;
    } else {
      const { data: inserted, error: insertErr } = await supabase
        .from('dispatch_posts')
        .insert({
          source_id: targetSource.id,
          guid: `clip:${canonicalUrl}`,
          title,
          url: canonicalUrl,
          author,
          published_at: publishedAt,
          summary,
          content_html: cleanedHtml,
          outbound_links: outboundLinks,
          is_emailed: true, // Clipped manually by the reader — no need to email back in digest
          is_starred: shouldStar,
        })
        .select('id')
        .single();

      if (insertErr) {
        throw new Error(
          `Failed inserting clipped dispatch_post: ${insertErr.message}`
        );
      }
      savedPostId = inserted.id;
    }

    // 4. Touch source timestamp & record any outbound links on Discovery Radar
    await supabase
      .from('dispatch_sources')
      .update({ last_fetched_at: new Date().toISOString() })
      .eq('id', targetSource.id);

    const subscribedDomains = new Set<string>();
    for (const s of sourceList) {
      const d = normalizeDomain(s.site_url);
      if (d) subscribedDomains.add(d);
    }
    subscribedDomains.add(domain);

    const seenDomains = new Set<string>();
    const freshLinks = outboundLinks.filter((l) => {
      if (seenDomains.has(l.domain)) return false;
      for (const sub of subscribedDomains) {
        if (isSameSiteDomain(l.domain, sub)) return false;
      }
      seenDomains.add(l.domain);
      return true;
    });

    if (freshLinks.length > 0 && !updatedExisting) {
      const candidateDomains = freshLinks.slice(0, 20).map((l) => l.domain);
      const { data: existingCands } = await supabase
        .from('dispatch_candidates')
        .select('id, domain, mention_count')
        .in('domain', candidateDomains);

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

      for (const link of freshLinks.slice(0, 20)) {
        const existing = existingMap.get(link.domain);
        if (existing) {
          await supabase
            .from('dispatch_candidates')
            .update({
              mention_count: existing.mention_count + 1,
              sample_post_url: link.url,
              sample_title: link.anchor_text || title,
              found_via_source_id: targetSource.id,
              last_seen_at: nowIso,
            })
            .eq('id', existing.id);
        } else {
          toInsert.push({
            domain: link.domain,
            sample_post_url: link.url,
            sample_title: link.anchor_text || title,
            found_via_source_id: targetSource.id,
            mention_count: 1,
            status: 'pending',
            last_seen_at: nowIso,
          });
        }
      }

      if (toInsert.length > 0) {
        await supabase.from('dispatch_candidates').insert(toInsert);
      }
    }

    return jsonResponse({
      ok: true,
      postId: savedPostId,
      updatedExisting,
      sourceId: targetSource.id,
      sourceName: targetSource.name,
      title,
      url: canonicalUrl,
      htmlLength: cleanedHtml?.length ?? 0,
      durationMs: Date.now() - startedAt,
    });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      500
    );
  }
});
