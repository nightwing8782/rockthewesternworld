import {
  createAdminSupabaseClient,
  verifyDispatchAccess,
} from '../_shared/auth.ts';
import { handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';
import {
  getNewsletterSenderConfig,
  renderNewsletterIssueEmail,
  type NewsletterIssueEmailOptions,
} from '../_shared/newsletter-email.ts';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface SubscriberRow {
  id: string;
  email: string;
  status: 'active' | 'unsubscribed';
  unsubscribe_token: string;
  source?: string | null;
  subscribed_at?: string | null;
  unsubscribed_at?: string | null;
  welcome_sent_at?: string | null;
  created_at?: string | null;
}

function buildUnsubscribeUrls(
  siteUrl: string,
  supabaseUrl: string,
  token: string
): { pageUrl: string; oneClickUrl: string } {
  const encoded = encodeURIComponent(token);
  return {
    pageUrl: `${siteUrl.replace(/\/+$/, '')}/unsubscribe/?token=${encoded}`,
    oneClickUrl: `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/newsletter-unsubscribe?token=${encoded}`,
  };
}

function parseIssuePayload(body: Record<string, unknown>): NewsletterIssueEmailOptions {
  const issueNumRaw = body.issueNumber;
  const issueNumber =
    typeof issueNumRaw === 'number' && Number.isFinite(issueNumRaw) && issueNumRaw > 0
      ? Math.floor(issueNumRaw)
      : typeof issueNumRaw === 'string' && /^\d+$/.test(issueNumRaw.trim())
        ? Number.parseInt(issueNumRaw.trim(), 10)
        : null;

  return {
    title: typeof body.title === 'string' && body.title.trim() ? body.title.trim() : 'Untitled Issue',
    slug: typeof body.slug === 'string' && body.slug.trim() ? body.slug.trim() : 'untitled',
    issueNumber,
    kicker: typeof body.kicker === 'string' ? body.kicker.trim() : null,
    category: typeof body.category === 'string' ? body.category.trim() : null,
    deck: typeof body.deck === 'string' ? body.deck.trim() : null,
    excerpt: typeof body.excerpt === 'string' ? body.excerpt.trim() : null,
    personalNote: typeof body.personalNote === 'string' ? body.personalNote.trim() : null,
    contentHtml: typeof body.contentHtml === 'string' ? body.contentHtml : null,
    coverImageUrl: typeof body.coverImageUrl === 'string' ? body.coverImageUrl.trim() : null,
    coverCaption: typeof body.coverCaption === 'string' ? body.coverCaption.trim() : null,
    publishedAt: typeof body.publishedAt === 'string' ? body.publishedAt : null,
    deliveryMode: body.deliveryMode === 'excerpt' ? 'excerpt' : 'full_text',
    previewText: typeof body.previewText === 'string' ? body.previewText.trim() : null,
  };
}

async function sendSingleResendEmail(params: {
  apiKey: string;
  from: string;
  replyTo: string | null;
  to: string;
  subject: string;
  html: string;
  text: string;
  oneClickUnsubUrl?: string;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const payload: Record<string, unknown> = {
    from: params.from,
    to: [params.to],
    subject: params.subject,
    html: params.html,
    text: params.text,
  };

  if (params.replyTo) {
    payload.reply_to = params.replyTo;
  }

  if (params.oneClickUnsubUrl) {
    payload.headers = {
      'List-Unsubscribe': `<${params.oneClickUnsubUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    };
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.id) {
    return {
      ok: false,
      error: String(data?.message || data?.error || `Resend HTTP ${res.status}`),
    };
  }

  return { ok: true, id: String(data.id) };
}

async function sendBatchResendEmails(params: {
  apiKey: string;
  emails: Array<Record<string, unknown>>;
}): Promise<{ ok: true; ids: string[] } | { ok: false; error: string }> {
  const res = await fetch('https://api.resend.com/emails/batch', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params.emails),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      ok: false,
      error: String(data?.message || data?.error || `Resend Batch HTTP ${res.status}`),
    };
  }

  const list = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
  return {
    ok: true,
    ids: list.map((item: { id?: string }) => String(item?.id || '')),
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  }

  try {
    const supabase = createAdminSupabaseClient();
    const authError = await verifyDispatchAccess(req, supabase);
    if (authError) return authError;

    // Resolve authenticated user ID when called via JWT
    let actorUserId: string | null = null;
    const authHeader = req.headers.get('authorization')?.trim() ?? '';
    if (authHeader.toLowerCase().startsWith('bearer ')) {
      const token = authHeader.slice(7).trim();
      const { data: userData } = await supabase.auth.getUser(token);
      actorUserId = userData?.user?.id ?? null;
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = typeof body.action === 'string' ? body.action : 'status';
    const config = getNewsletterSenderConfig();
    const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim() || '';

    // ------------------------------------------------------------------------
    // ACTION: status — Server sender health, subscriber counts & send history
    // ------------------------------------------------------------------------
    if (action === 'status') {
      const [subsRes, broadcastsRes] = await Promise.all([
        supabase
          .from('subscribers')
          .select('id, email, status, source, subscribed_at, unsubscribed_at, welcome_sent_at, created_at')
          .order('created_at', { ascending: false }),
        supabase
          .from('newsletter_broadcasts')
          .select('*')
          .order('sent_at', { ascending: false })
          .limit(30),
      ]);

      const subscribers = (subsRes.data ?? []) as SubscriberRow[];
      const broadcasts = broadcastsRes.data ?? [];
      const activeCount = subscribers.filter((s) => s.status === 'active').length;
      const unsubscribedCount = subscribers.filter((s) => s.status === 'unsubscribed').length;

      const highestBroadcastIssue = broadcasts.reduce((max: number, b: { issue_number?: number | null }) => {
        const n = Number(b.issue_number || 0);
        return n > max ? n : max;
      }, 0);

      return jsonResponse({
        ok: true,
        config: {
          hasResendApiKey: Boolean(config.apiKey),
          from: config.from,
          replyTo: config.replyTo,
          siteUrl: config.siteUrl,
          isSandboxSender: config.isSandboxSender,
          fromDomain: config.fromDomain,
        },
        counts: {
          active: activeCount,
          unsubscribed: unsubscribedCount,
          total: subscribers.length,
        },
        highestBroadcastIssue,
        subscribers,
        broadcasts,
      });
    }

    // ------------------------------------------------------------------------
    // ACTION: add_subscriber / update_subscriber — Studio list management
    // ------------------------------------------------------------------------
    if (action === 'add_subscriber') {
      const rawEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (!EMAIL_REGEX.test(rawEmail)) {
        return jsonResponse({ ok: false, error: 'Please enter a valid email address.' }, 400);
      }

      const { data, error } = await supabase
        .from('subscribers')
        .upsert(
          {
            email: rawEmail,
            status: 'active',
            source: 'studio_manual',
            subscribed_at: new Date().toISOString(),
            unsubscribed_at: null,
          },
          { onConflict: 'email' }
        )
        .select('id, email, status, source, subscribed_at, created_at')
        .single();

      if (error) {
        return jsonResponse({ ok: false, error: error.message }, 500);
      }
      return jsonResponse({ ok: true, subscriber: data });
    }

    if (action === 'set_subscriber_status') {
      const subscriberId = typeof body.subscriberId === 'string' ? body.subscriberId : '';
      const nextStatus = body.status === 'unsubscribed' ? 'unsubscribed' : 'active';
      if (!subscriberId) {
        return jsonResponse({ ok: false, error: 'Missing subscriberId.' }, 400);
      }

      const { error } = await supabase
        .from('subscribers')
        .update({
          status: nextStatus,
          ...(nextStatus === 'unsubscribed'
            ? { unsubscribed_at: new Date().toISOString() }
            : { unsubscribed_at: null, subscribed_at: new Date().toISOString() }),
        })
        .eq('id', subscriberId);

      if (error) {
        return jsonResponse({ ok: false, error: error.message }, 500);
      }
      return jsonResponse({ ok: true, status: nextStatus });
    }

    // ------------------------------------------------------------------------
    // ACTION: test — Send a single test issue email
    // ------------------------------------------------------------------------
    if (action === 'test') {
      if (!config.apiKey) {
        return jsonResponse(
          { ok: false, error: 'RESEND_API_KEY is not set in Supabase Edge Function Secrets.' },
          500
        );
      }

      const testEmail =
        typeof body.testEmail === 'string' ? body.testEmail.trim().toLowerCase() : '';
      if (!EMAIL_REGEX.test(testEmail)) {
        return jsonResponse(
          { ok: false, error: 'Please provide a valid recipient email for the test send.' },
          400
        );
      }

      const issueOpts = parseIssuePayload(body);
      const rawSubject =
        typeof body.subject === 'string' && body.subject.trim()
          ? body.subject.trim()
          : issueOpts.title;
      const subject = rawSubject.startsWith('[TEST]') ? rawSubject : `[TEST] ${rawSubject}`;

      const rendered = renderNewsletterIssueEmail({
        ...issueOpts,
        siteUrl: config.siteUrl,
        unsubscribeUrl: `${config.siteUrl}/unsubscribe/?preview=1`,
        isTest: true,
      });

      const sendRes = await sendSingleResendEmail({
        apiKey: config.apiKey,
        from: config.from,
        replyTo: config.replyTo,
        to: testEmail,
        subject,
        html: rendered.html,
        text: rendered.text,
      });

      if (!sendRes.ok) {
        return jsonResponse({ ok: false, error: sendRes.error }, 502);
      }

      return jsonResponse({
        ok: true,
        id: sendRes.id,
        to: testEmail,
        from: config.from,
        isSandboxSender: config.isSandboxSender,
      });
    }

    // ------------------------------------------------------------------------
    // ACTION: broadcast — Full newsletter broadcast to all active subscribers
    // ------------------------------------------------------------------------
    if (action === 'broadcast') {
      if (!config.apiKey) {
        return jsonResponse(
          { ok: false, error: 'RESEND_API_KEY is not set in Supabase Edge Function Secrets.' },
          500
        );
      }

      const issueOpts = parseIssuePayload(body);
      const entryId =
        typeof body.entryId === 'string' && body.entryId.trim() ? body.entryId.trim() : null;
      const subject =
        typeof body.subject === 'string' && body.subject.trim()
          ? body.subject.trim()
          : issueOpts.issueNumber
            ? `Issue #${issueOpts.issueNumber}: ${issueOpts.title}`
            : issueOpts.title;

      const { data: activeSubs, error: subsError } = await supabase
        .from('subscribers')
        .select('id, email, status, unsubscribe_token')
        .eq('status', 'active')
        .order('created_at', { ascending: true });

      if (subsError) {
        return jsonResponse(
          { ok: false, error: `Failed to load active subscribers: ${subsError.message}` },
          500
        );
      }

      const recipients = (activeSubs ?? []) as SubscriberRow[];
      if (recipients.length === 0) {
        return jsonResponse(
          { ok: false, error: 'No active subscribers found to broadcast to.' },
          400
        );
      }

      // Create audit log record in `sending` state
      const { data: broadcastRow, error: broadcastInsertErr } = await supabase
        .from('newsletter_broadcasts')
        .insert({
          entry_id: entryId,
          entry_slug: issueOpts.slug,
          issue_number: issueOpts.issueNumber,
          subject,
          preview_text: issueOpts.previewText,
          personal_note: issueOpts.personalNote,
          kicker: issueOpts.kicker,
          category: issueOpts.category,
          from_address: config.from,
          reply_to: config.replyTo,
          delivery_mode: issueOpts.deliveryMode || 'full_text',
          status: 'sending',
          recipient_count: recipients.length,
          sent_count: 0,
          failed_count: 0,
          created_by: actorUserId,
        })
        .select('id')
        .single();

      if (broadcastInsertErr || !broadcastRow) {
        return jsonResponse(
          {
            ok: false,
            error: `Failed to initialize broadcast log: ${broadcastInsertErr?.message}`,
          },
          500
        );
      }

      const broadcastId = broadcastRow.id;
      let sentCount = 0;
      let failedCount = 0;
      const errorMessages: string[] = [];
      const deliveryRows: Array<{
        broadcast_id: string;
        subscriber_id: string;
        email: string;
        resend_id: string | null;
        status: 'sent' | 'failed';
        error_message: string | null;
      }> = [];

      // Send in chunks of 50 using Resend Batch API (each recipient keeps a unique unsubscribe token)
      const CHUNK_SIZE = 50;
      for (let i = 0; i < recipients.length; i += CHUNK_SIZE) {
        const chunk = recipients.slice(i, i + CHUNK_SIZE);

        const preparedChunk = chunk.map((sub) => {
          const token = sub.unsubscribe_token || crypto.randomUUID();
          const { pageUrl, oneClickUrl } = buildUnsubscribeUrls(
            config.siteUrl,
            supabaseUrl,
            token
          );
          const rendered = renderNewsletterIssueEmail({
            ...issueOpts,
            siteUrl: config.siteUrl,
            unsubscribeUrl: pageUrl,
            isTest: false,
          });

          const emailObj: Record<string, unknown> = {
            from: config.from,
            to: [sub.email],
            subject,
            html: rendered.html,
            text: rendered.text,
            headers: {
              'List-Unsubscribe': `<${oneClickUrl}>`,
              'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
            },
          };
          if (config.replyTo) {
            emailObj.reply_to = config.replyTo;
          }
          return { sub, emailObj, rendered, oneClickUrl };
        });

        if (preparedChunk.length === 1) {
          const item = preparedChunk[0];
          const res = await sendSingleResendEmail({
            apiKey: config.apiKey,
            from: config.from,
            replyTo: config.replyTo,
            to: item.sub.email,
            subject,
            html: item.rendered.html,
            text: item.rendered.text,
            oneClickUnsubUrl: item.oneClickUrl,
          });

          if (res.ok) {
            sentCount += 1;
            deliveryRows.push({
              broadcast_id: broadcastId,
              subscriber_id: item.sub.id,
              email: item.sub.email,
              resend_id: res.id,
              status: 'sent',
              error_message: null,
            });
          } else {
            failedCount += 1;
            errorMessages.push(`${item.sub.email}: ${res.error}`);
            deliveryRows.push({
              broadcast_id: broadcastId,
              subscriber_id: item.sub.id,
              email: item.sub.email,
              resend_id: null,
              status: 'failed',
              error_message: res.error,
            });
          }
        } else {
          const batchRes = await sendBatchResendEmails({
            apiKey: config.apiKey,
            emails: preparedChunk.map((p) => p.emailObj),
          });

          if (batchRes.ok) {
            preparedChunk.forEach((item, idx) => {
              sentCount += 1;
              deliveryRows.push({
                broadcast_id: broadcastId,
                subscriber_id: item.sub.id,
                email: item.sub.email,
                resend_id: batchRes.ids[idx] || null,
                status: 'sent',
                error_message: null,
              });
            });
          } else {
            // Fall back to individual sends so one invalid/sandbox recipient doesn't block everyone else
            for (const item of preparedChunk) {
              const single = await sendSingleResendEmail({
                apiKey: config.apiKey,
                from: config.from,
                replyTo: config.replyTo,
                to: item.sub.email,
                subject,
                html: item.rendered.html,
                text: item.rendered.text,
                oneClickUnsubUrl: item.oneClickUrl,
              });
              if (single.ok) {
                sentCount += 1;
                deliveryRows.push({
                  broadcast_id: broadcastId,
                  subscriber_id: item.sub.id,
                  email: item.sub.email,
                  resend_id: single.id,
                  status: 'sent',
                  error_message: null,
                });
              } else {
                failedCount += 1;
                errorMessages.push(`${item.sub.email}: ${single.error}`);
                deliveryRows.push({
                  broadcast_id: broadcastId,
                  subscriber_id: item.sub.id,
                  email: item.sub.email,
                  resend_id: null,
                  status: 'failed',
                  error_message: single.error,
                });
              }
              await sleep(550);
            }
          }
        }

        if (i + CHUNK_SIZE < recipients.length) {
          await sleep(600);
        }
      }

      if (deliveryRows.length > 0) {
        await supabase
          .from('newsletter_broadcast_deliveries')
          .insert(deliveryRows);
      }

      const finalStatus =
        sentCount === recipients.length
          ? 'completed'
          : sentCount > 0
            ? 'partial'
            : 'failed';
      const errorSummary =
        errorMessages.length > 0 ? errorMessages.slice(0, 5).join(' | ') : null;

      await supabase
        .from('newsletter_broadcasts')
        .update({
          status: finalStatus,
          sent_count: sentCount,
          failed_count: failedCount,
          error_summary: errorSummary,
        })
        .eq('id', broadcastId);

      // Stamp newsletter metadata onto the canonical entry if entryId was provided and at least one email succeeded
      if (entryId && sentCount > 0) {
        const { data: entryRow } = await supabase
          .from('entries')
          .select('metadata')
          .eq('id', entryId)
          .maybeSingle();

        if (entryRow) {
          const existingMeta = (entryRow.metadata || {}) as Record<string, unknown>;
          await supabase
            .from('entries')
            .update({
              metadata: {
                ...existingMeta,
                ...(issueOpts.issueNumber ? { issue_number: issueOpts.issueNumber } : {}),
                is_newsletter_issue: true,
                newsletter_sent_at: new Date().toISOString(),
                newsletter_subject: subject,
                ...(issueOpts.personalNote
                  ? { newsletter_personal_note: issueOpts.personalNote }
                  : {}),
              },
            })
            .eq('id', entryId);
        }
      }

      return jsonResponse({
        ok: sentCount > 0,
        broadcastId,
        status: finalStatus,
        recipientCount: recipients.length,
        sentCount,
        failedCount,
        errorSummary,
        from: config.from,
        isSandboxSender: config.isSandboxSender,
      });
    }

    return jsonResponse({ ok: false, error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      500
    );
  }
});
