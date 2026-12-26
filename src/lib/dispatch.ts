import { createClient } from './supabase/client';

export interface Subscriber {
  id?: string;
  email: string;
  created_at?: string;
  subscribed_at?: string | null;
  unsubscribed_at?: string | null;
  welcome_sent_at?: string | null;
  source?: string | null;
  status?: 'active' | 'unsubscribed' | string;
}

export interface NewsletterBroadcastRecord {
  id: string;
  entry_id?: string | null;
  entry_slug: string;
  issue_number?: number | null;
  subject: string;
  preview_text?: string | null;
  personal_note?: string | null;
  kicker?: string | null;
  category?: string | null;
  from_address: string;
  reply_to?: string | null;
  delivery_mode: 'full_text' | 'excerpt';
  status: 'sending' | 'completed' | 'partial' | 'failed';
  recipient_count: number;
  sent_count: number;
  failed_count: number;
  error_summary?: string | null;
  sent_at: string;
}

export interface NewsletterSenderStatus {
  hasResendApiKey: boolean;
  from: string;
  replyTo: string | null;
  siteUrl: string;
  isSandboxSender: boolean;
  fromDomain: string | null;
}

export interface NewsletterStatusResponse {
  ok: boolean;
  error?: string;
  config?: NewsletterSenderStatus;
  counts?: {
    active: number;
    unsubscribed: number;
    total: number;
  };
  highestBroadcastIssue?: number;
  subscribers?: Subscriber[];
  broadcasts?: NewsletterBroadcastRecord[];
}

export interface DispatchEmailOptions {
  title: string;
  slug: string;
  issueNumber?: number | null;
  kicker?: string;
  category?: string;
  deck?: string;
  excerpt?: string;
  personalNote?: string;
  contentHtml?: string;
  coverImageUrl?: string;
  coverCaption?: string;
  publishedAt?: string;
  readingTime?: number;
  deliveryMode?: 'full_text' | 'excerpt';
  previewText?: string;
  baseUrl?: string;
}

export interface BroadcastDispatchPayload extends DispatchEmailOptions {
  entryId?: string | null;
  subject: string;
}

export interface BroadcastSendResult {
  ok: boolean;
  broadcastId?: string;
  status?: 'completed' | 'partial' | 'failed';
  recipientCount?: number;
  sentCount?: number;
  failedCount?: number;
  errorSummary?: string | null;
  from?: string;
  isSandboxSender?: boolean;
  error?: string;
}

export interface TestSendResult {
  ok: boolean;
  id?: string;
  to?: string;
  from?: string;
  isSandboxSender?: boolean;
  error?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolvePublicUrl(rawUrl: string | undefined, baseUrl: string): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  const trimmed = rawUrl.trim();
  if (trimmed.includes('rockthewesternworld.com/wp-content/uploads/')) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/')) return `${baseUrl.replace(/\/+$/, '')}${trimmed}`;
  return null;
}

function prepareEmailBodyHtml(rawHtml: string, articleUrl: string, baseUrl: string): string {
  if (!rawHtml || !rawHtml.trim()) return '';
  const cleanBase = baseUrl.replace(/\/+$/, '');

  let html = rawHtml
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<object[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[^>]*>/gi, '')
    .replace(/<form[\s\S]*?<\/form>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(['"])\s*javascript:[^'"]*\2/gi, '$1=$2#$2')
    .replace(
      /<iframe[\s\S]*?(?:<\/iframe>|\/?>)/gi,
      `<p style="margin: 20px 0; padding: 12px 16px; background-color: #F2ECE1; border: 1px solid #DDD5C7; font-family: Helvetica, Arial, sans-serif; font-size: 13px; color: #44403C;">◆ Embedded media included in the web edition — <a href="${escapeHtml(articleUrl)}" style="color: #1E40AF; font-weight: bold; text-decoration: underline;" target="_blank">view on rockthewesternworld.com &rarr;</a></p>`
    )
    .replace(
      /\b(href|src)=(['"])(\/[^'"]*)\2/gi,
      (_m, attr, quote, relPath) => `${attr}=${quote}${cleanBase}${relPath}${quote}`
    );

  const styleMap: Array<[RegExp, string]> = [
    [
      /<p(?:\s+[^>]*)?>/gi,
      '<p style="margin: 0 0 18px 0; font-family: Georgia, \'Times New Roman\', serif; font-size: 17px; line-height: 1.78; color: #242120;">',
    ],
    [
      /<h1(?:\s+[^>]*)?>/gi,
      '<h1 style="margin: 28px 0 12px 0; font-family: Georgia, \'Times New Roman\', serif; font-size: 24px; font-weight: 700; line-height: 1.3; color: #1C1917;">',
    ],
    [
      /<h2(?:\s+[^>]*)?>/gi,
      '<h2 style="margin: 28px 0 12px 0; font-family: Georgia, \'Times New Roman\', serif; font-size: 21px; font-weight: 700; line-height: 1.3; color: #1C1917; border-bottom: 1px solid #E8DFD1; padding-bottom: 6px;">',
    ],
    [
      /<h3(?:\s+[^>]*)?>/gi,
      '<h3 style="margin: 24px 0 10px 0; font-family: Georgia, \'Times New Roman\', serif; font-size: 18px; font-weight: 700; line-height: 1.35; color: #1C1917;">',
    ],
    [
      /<blockquote(?:\s+[^>]*)?>/gi,
      '<blockquote style="margin: 22px 0; padding: 12px 18px; border-left: 3px solid #1E40AF; background-color: #F6F2EA; font-style: italic; color: #292524;">',
    ],
    [
      /<ul(?:\s+[^>]*)?>/gi,
      '<ul style="margin: 0 0 20px 0; padding-left: 24px; font-family: Georgia, \'Times New Roman\', serif; font-size: 17px; line-height: 1.75; color: #242120;">',
    ],
    [
      /<ol(?:\s+[^>]*)?>/gi,
      '<ol style="margin: 0 0 20px 0; padding-left: 24px; font-family: Georgia, \'Times New Roman\', serif; font-size: 17px; line-height: 1.75; color: #242120;">',
    ],
    [/<li(?:\s+[^>]*)?>/gi, '<li style="margin: 0 0 8px 0;">'],
    [
      /<hr(?:\s+[^>]*)?\/?>/gi,
      '<hr style="border: none; border-top: 1px solid #DDD5C7; margin: 28px auto; width: 45%;" />',
    ],
  ];

  for (const [pattern, replacement] of styleMap) {
    html = html.replace(pattern, replacement);
  }

  html = html.replace(/<a\s+([^>]*?)>/gi, (_match, attrs) => {
    const withoutStyle = String(attrs).replace(/\s*style=(['"])[^'"]*\1/gi, '');
    return `<a ${withoutStyle} style="color: #1E40AF; text-decoration: underline;">`;
  });

  html = html.replace(/<img\s+([^>]*?)\/?\s*>/gi, (_match, attrs) => {
    const withoutStyle = String(attrs).replace(/\s*style=(['"])[^'"]*\1/gi, '');
    return `<img ${withoutStyle} style="display: block; max-width: 100%; height: auto; margin: 20px auto; border: 1px solid #DDD5C7;" />`;
  });

  return html;
}

/**
 * Generates the live preview HTML matching the server-side newsletter-broadcast Edge Function.
 */
export function generateDispatchEmailHtml(opts: DispatchEmailOptions): string {
  const baseUrl = (opts.baseUrl || 'https://rockthewesternworld.com').replace(/\/+$/, '');
  const cleanSlug = (opts.slug || 'untitled').replace(/^\/+|\/+$/g, '');
  const articleUrl = `${baseUrl}/${cleanSlug}/`;
  const archiveUrl = `${baseUrl}/archive/`;
  const aboutUrl = `${baseUrl}/about/`;
  const unsubscribeUrl = `${baseUrl}/unsubscribe/?preview=1`;

  const dateFormatted = opts.publishedAt
    ? new Date(opts.publishedAt).toLocaleDateString('en-US', {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      })
    : new Date().toLocaleDateString('en-US', {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      });

  const issueBadge =
    opts.issueNumber && Number.isFinite(opts.issueNumber)
      ? `ISSUE NO. ${opts.issueNumber}`
      : null;

  const kicker = (opts.kicker || opts.category || 'EDITORIAL DISPATCH').toUpperCase();
  const category = opts.category || '';
  const deliveryMode = opts.deliveryMode || 'full_text';

  const plainBody = opts.contentHtml ? stripHtmlToText(opts.contentHtml) : '';
  const wordCount = plainBody ? plainBody.split(/\s+/).filter(Boolean).length : 0;
  const readingTime = opts.readingTime || Math.max(1, Math.ceil(wordCount / 220));

  const heroUrl = resolvePublicUrl(opts.coverImageUrl, baseUrl);
  const deckText = opts.deck?.trim() || opts.excerpt?.trim() || '';

  const personalNoteHtml = opts.personalNote?.trim()
    ? `
      <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 0 0 28px 0; background-color: #F2ECE1; border-left: 3px solid #B45309;">
        <tr>
          <td style="padding: 18px 20px;">
            <p style="margin: 0 0 8px 0; font-family: Helvetica, Arial, sans-serif; font-size: 10px; font-weight: 700; letter-spacing: 0.18em; text-transform: uppercase; color: #B45309;">
              ◆ A NOTE FROM THE DESK
            </p>
            ${opts.personalNote
              .trim()
              .split(/\n{2,}/)
              .map(
                (para) =>
                  `<p style="margin: 0 0 10px 0; font-family: Georgia, 'Times New Roman', serif; font-size: 15px; line-height: 1.7; color: #2C2825; font-style: italic;">${escapeHtml(para).replace(/\n/g, '<br />')}</p>`
              )
              .join('')}
          </td>
        </tr>
      </table>`
    : '';

  const heroHtml = heroUrl
    ? `
      <div style="margin: 0 0 26px 0;">
        <img src="${escapeHtml(heroUrl)}" alt="${escapeHtml(opts.title)}" style="display: block; width: 100%; max-width: 100%; height: auto; border: 1px solid #DDD5C7;" />
        ${
          opts.coverCaption?.trim()
            ? `<p style="margin: 8px 0 0 0; font-family: Helvetica, Arial, sans-serif; font-size: 11px; color: #66615C; font-style: italic;">${escapeHtml(opts.coverCaption.trim())}</p>`
            : ''
        }
      </div>`
    : '';

  const bodySectionHtml =
    deliveryMode === 'full_text' && opts.contentHtml?.trim()
      ? `<div style="margin: 0 0 28px 0;">${prepareEmailBodyHtml(opts.contentHtml, articleUrl, baseUrl)}</div>`
      : `<p style="margin: 0 0 28px 0; font-family: Georgia, 'Times New Roman', serif; font-size: 17px; line-height: 1.78; color: #242120;">${escapeHtml(
          opts.excerpt?.trim() ||
            plainBody.slice(0, 420) ||
            'A new issue has just been published on Rock The Western World.'
        )}</p>`;

  const topBannerLabel = issueBadge
    ? `◆ &nbsp; THE DISPATCH &nbsp; ◆ &nbsp; ${escapeHtml(issueBadge)} &nbsp; ◆ &nbsp; LEXINGTON, KY &nbsp; ◆`
    : `◆ &nbsp; THE DISPATCH &nbsp; ◆ &nbsp; LEXINGTON, KY &nbsp; ◆`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(opts.title)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F3EFEA; font-family: Georgia, 'Times New Roman', serif; color: #1C1917; -webkit-font-smoothing: antialiased;">
  <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F3EFEA; padding: 24px 10px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 640px; background-color: #FAF8F5; border: 1px solid #DDD5C7;">
          <tr>
            <td style="background-color: #1C1917; padding: 8px 16px; text-align: center;">
              <p style="margin: 0; color: #D4AF37; font-size: 10px; letter-spacing: 0.22em; text-transform: uppercase; font-family: Georgia, 'Times New Roman', serif; font-weight: bold;">
                ${topBannerLabel}
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 28px 32px 20px 32px; text-align: center; border-bottom: 2px double #DDD5C7;">
              <a href="${escapeHtml(baseUrl)}" style="text-decoration: none; color: #1C1917;" target="_blank">
                <p style="margin: 0 0 6px 0; font-family: Georgia, 'Times New Roman', serif; font-size: 25px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: #1C1917; line-height: 1.2;">
                  ROCK THE WESTERN WORLD
                </p>
              </a>
              <p style="margin: 0; font-family: Helvetica, Arial, sans-serif; font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; color: #B45309; font-weight: 700;">
                It&rsquo;s Either Sadness or Euphoria
              </p>
              <p style="margin: 8px 0 0 0; font-family: Helvetica, Arial, sans-serif; font-size: 11px; color: #78716C;">
                <a href="${escapeHtml(articleUrl)}" style="color: #1E40AF; text-decoration: none;" target="_blank">Read in browser</a>
                &nbsp;&middot;&nbsp;
                <a href="${escapeHtml(archiveUrl)}" style="color: #66615C; text-decoration: none;" target="_blank">Issue Archive</a>
                &nbsp;&middot;&nbsp;
                <a href="${escapeHtml(aboutUrl)}" style="color: #66615C; text-decoration: none;" target="_blank">About</a>
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 34px 32px 24px 32px;">
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-bottom: 14px;">
                <tr>
                  <td style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.16em; color: #B45309; font-family: Helvetica, Arial, sans-serif;">
                    ${issueBadge ? `${escapeHtml(issueBadge)} &nbsp;◆&nbsp; ` : ''}${escapeHtml(kicker)}${category && category.toUpperCase() !== kicker ? ` &middot; ${escapeHtml(category)}` : ''}
                  </td>
                  <td align="right" style="font-size: 11px; color: #78716C; font-family: Helvetica, Arial, sans-serif; white-space: nowrap;">
                    ${escapeHtml(dateFormatted)}
                  </td>
                </tr>
              </table>
              <h1 style="margin: 0 0 12px 0; font-family: Georgia, 'Times New Roman', serif; font-size: 30px; font-weight: 700; line-height: 1.22; color: #1C1917;">
                <a href="${escapeHtml(articleUrl)}" style="color: #1C1917; text-decoration: none;" target="_blank">
                  ${escapeHtml(opts.title)}
                </a>
              </h1>
              ${deckText ? `<p style="margin: 0 0 22px 0; font-family: Georgia, 'Times New Roman', serif; font-size: 18px; line-height: 1.55; color: #44403C; font-style: italic;">${escapeHtml(deckText)}</p>` : ''}
              <p style="margin: 0 0 24px 0; padding-bottom: 16px; border-bottom: 1px solid #DDD5C7; font-size: 12px; color: #66615C; font-family: Helvetica, Arial, sans-serif;">
                By <strong style="color: #1C1917;">Dan Billings</strong> &nbsp;&middot;&nbsp; ${readingTime} min read
              </p>
              ${personalNoteHtml}
              ${heroHtml}
              ${bodySectionHtml}
              <p style="margin: 28px 0 24px 0; text-align: center; color: #B45309; font-size: 13px; letter-spacing: 0.3em;">
                ◆ ◆ ◆
              </p>
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F2ECE1; border: 1px solid #DDD5C7;">
                <tr>
                  <td style="padding: 20px 22px; text-align: center;">
                    <p style="margin: 0 0 10px 0; font-family: Georgia, 'Times New Roman', serif; font-size: 15px; line-height: 1.6; color: #242120;">
                      Have a thought, memory, or disagreement? <strong>Just hit Reply</strong> — every response lands directly in my inbox.
                    </p>
                    <table role="presentation" border="0" cellspacing="0" cellpadding="0" align="center" style="margin-top: 14px;">
                      <tr>
                        <td align="center" style="background-color: #1E40AF;">
                          <a href="${escapeHtml(articleUrl)}" target="_blank" style="display: inline-block; padding: 12px 24px; font-family: Helvetica, Arial, sans-serif; font-size: 11px; font-weight: 700; color: #FAF8F5; text-decoration: none; text-transform: uppercase; letter-spacing: 0.16em;">
                            ${deliveryMode === 'full_text' ? 'Read on Web &amp; Comment &rarr;' : 'Read Full Issue on Broadsheet &rarr;'}
                          </a>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background-color: #F2ECE1; padding: 24px 32px; text-align: center; border-top: 1px solid #DDD5C7;">
              <p style="margin: 0 0 8px 0; font-family: Georgia, 'Times New Roman', serif; font-size: 13px; font-weight: bold; letter-spacing: 0.12em; color: #1C1917; text-transform: uppercase;">
                Rock The Western World
              </p>
              <p style="margin: 0 0 12px 0; font-size: 11px; line-height: 1.6; color: #66615C; font-family: Helvetica, Arial, sans-serif;">
                Delivered from the Lexington, KY drafting desk. You are receiving this issue because you subscribed at <a href="${escapeHtml(baseUrl)}" style="color: #1E40AF; text-decoration: underline;" target="_blank">rockthewesternworld.com</a>.
              </p>
              <p style="margin: 0 0 10px 0; font-size: 11px; font-family: Helvetica, Arial, sans-serif;">
                <a href="${escapeHtml(archiveUrl)}" style="color: #44403C; text-decoration: underline;" target="_blank">Browse Archive</a>
                &nbsp;&middot;&nbsp;
                <a href="${escapeHtml(unsubscribeUrl)}" style="color: #44403C; text-decoration: underline;" target="_blank">Unsubscribe with one click</a>
              </p>
              <p style="margin: 0; font-size: 10px; color: #9C9589; font-family: Helvetica, Arial, sans-serif;">
                &copy; ${new Date().getFullYear()} Dan Billings &middot; Rock The Western World
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function extractEdgeFunctionError(error: unknown, fallback: string): Promise<string> {
  if (!error || typeof error !== 'object') return fallback;
  const errObj = error as { context?: { json?: () => Promise<{ error?: string }> }; message?: string };
  try {
    if (errObj.context && typeof errObj.context.json === 'function') {
      const body = await errObj.context.json();
      if (body?.error) return String(body.error);
    }
  } catch {
    // Ignore JSON parsing failure on non-JSON error responses
  }
  return errObj.message || fallback;
}

export async function fetchNewsletterStatus(): Promise<NewsletterStatusResponse> {
  const supabase = createClient();
  const { data, error } = await supabase.functions.invoke('newsletter-broadcast', {
    body: { action: 'status' },
  });

  if (error) {
    // Graceful fallback: read subscribers directly via authenticated RLS so UI still renders if function isn't deployed yet
    const [subsRes, broadcastsRes] = await Promise.all([
      supabase
        .from('subscribers')
        .select('id, email, status, created_at')
        .order('created_at', { ascending: false }),
      supabase
        .from('newsletter_broadcasts')
        .select('*')
        .order('sent_at', { ascending: false })
        .limit(20),
    ]);

    const subscribers = (subsRes.data || []) as Subscriber[];
    const broadcasts = (broadcastsRes.data || []) as NewsletterBroadcastRecord[];
    const active = subscribers.filter((s) => !s.status || s.status === 'active').length;
    const unsubscribed = subscribers.filter((s) => s.status === 'unsubscribed').length;

    return {
      ok: false,
      error: await extractEdgeFunctionError(
        error,
        'Could not reach newsletter-broadcast Edge Function. Deploy Supabase Edge Functions to enable sending.'
      ),
      subscribers,
      broadcasts,
      counts: { active, unsubscribed, total: subscribers.length },
      highestBroadcastIssue: broadcasts.reduce(
        (max, b) => Math.max(max, Number(b.issue_number || 0)),
        0
      ),
    };
  }

  return data as NewsletterStatusResponse;
}

export async function sendTestNewsletter(
  testEmail: string,
  payload: BroadcastDispatchPayload
): Promise<TestSendResult> {
  const supabase = createClient();
  const { data, error } = await supabase.functions.invoke('newsletter-broadcast', {
    body: {
      action: 'test',
      testEmail,
      ...payload,
    },
  });

  if (error) {
    return {
      ok: false,
      error: await extractEdgeFunctionError(error, 'Failed to send test dispatch.'),
    };
  }

  if (data && data.ok === false) {
    return { ok: false, error: data.error || 'Failed to send test dispatch.' };
  }

  return data as TestSendResult;
}

export async function broadcastNewsletterIssue(
  payload: BroadcastDispatchPayload
): Promise<BroadcastSendResult> {
  const supabase = createClient();
  const { data, error } = await supabase.functions.invoke('newsletter-broadcast', {
    body: {
      action: 'broadcast',
      ...payload,
    },
  });

  if (error) {
    return {
      ok: false,
      error: await extractEdgeFunctionError(error, 'Failed to broadcast newsletter issue.'),
    };
  }

  return data as BroadcastSendResult;
}

export async function addSubscriberFromStudio(email: string): Promise<{
  ok: boolean;
  subscriber?: Subscriber;
  error?: string;
}> {
  const supabase = createClient();
  const { data, error } = await supabase.functions.invoke('newsletter-broadcast', {
    body: { action: 'add_subscriber', email },
  });

  if (error) {
    return {
      ok: false,
      error: await extractEdgeFunctionError(error, 'Could not add subscriber.'),
    };
  }
  return data;
}

export async function updateSubscriberStatusFromStudio(
  subscriberId: string,
  status: 'active' | 'unsubscribed'
): Promise<{ ok: boolean; error?: string }> {
  const supabase = createClient();
  const { data, error } = await supabase.functions.invoke('newsletter-broadcast', {
    body: { action: 'set_subscriber_status', subscriberId, status },
  });

  if (error) {
    return {
      ok: false,
      error: await extractEdgeFunctionError(error, 'Could not update subscriber status.'),
    };
  }
  return data;
}

export async function unsubscribeByToken(
  token: string,
  action: 'unsubscribe' | 'resubscribe' = 'unsubscribe'
): Promise<{
  ok: boolean;
  status?: 'active' | 'unsubscribed';
  maskedEmail?: string;
  error?: string;
}> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    return { ok: false, error: 'Newsletter service configuration is missing.' };
  }

  const res = await fetch(
    `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/newsletter-unsubscribe?format=json`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${supabaseAnonKey}`,
      },
      body: JSON.stringify({ token, action }),
    }
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    return {
      ok: false,
      error: data?.error || 'Could not process your request. Please try again.',
    };
  }

  return data;
}
