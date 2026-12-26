export const DEFAULT_SITE_URL = 'https://rockthewesternworld.com';
export const DEFAULT_SANDBOX_FROM =
  'Rock The Western World <onboarding@resend.dev>';

export interface NewsletterSenderConfig {
  apiKey: string | null;
  from: string;
  replyTo: string | null;
  siteUrl: string;
  isSandboxSender: boolean;
  fromDomain: string | null;
}

export interface NewsletterIssueEmailOptions {
  title: string;
  slug: string;
  issueNumber?: number | null;
  kicker?: string | null;
  category?: string | null;
  deck?: string | null;
  excerpt?: string | null;
  personalNote?: string | null;
  contentHtml?: string | null;
  coverImageUrl?: string | null;
  coverCaption?: string | null;
  publishedAt?: string | null;
  readingTime?: number | null;
  deliveryMode?: 'full_text' | 'excerpt';
  previewText?: string | null;
  unsubscribeUrl?: string;
  siteUrl?: string;
  isTest?: boolean;
}

export interface WelcomeEmailOptions {
  email: string;
  unsubscribeUrl: string;
  siteUrl?: string;
}

export function getNewsletterSenderConfig(): NewsletterSenderConfig {
  const apiKey = Deno.env.get('RESEND_API_KEY')?.trim() || null;
  const from =
    Deno.env.get('NEWSLETTER_FROM_EMAIL')?.trim() ||
    Deno.env.get('RESEND_FROM_EMAIL')?.trim() ||
    DEFAULT_SANDBOX_FROM;
  const replyTo =
    Deno.env.get('NEWSLETTER_REPLY_TO')?.trim() ||
    Deno.env.get('ALERT_RECIPIENT_EMAIL')?.trim() ||
    null;
  const siteUrl = (
    Deno.env.get('PUBLIC_SITE_URL')?.trim() || DEFAULT_SITE_URL
  ).replace(/\/+$/, '');

  const emailMatch = from.match(/<([^>]+)>/) || from.match(/([^\s<>]+@[^\s<>]+)/);
  const rawEmail = emailMatch ? emailMatch[1].trim().toLowerCase() : '';
  const fromDomain = rawEmail.includes('@') ? rawEmail.split('@')[1] : null;
  const isSandboxSender =
    !fromDomain || fromDomain === 'resend.dev' || rawEmail === 'onboarding@resend.dev';

  return {
    apiKey,
    from,
    replyTo,
    siteUrl,
    isSandboxSender,
    fromDomain,
  };
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<\/(p|div|h1|h2|h3|h4|h5|h6|li|blockquote|tr)>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function resolvePublicUrl(
  rawUrl: string | null | undefined,
  siteUrl = DEFAULT_SITE_URL
): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  const trimmed = rawUrl.trim();
  if (trimmed.includes('rockthewesternworld.com/wp-content/uploads/')) {
    return null;
  }
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/')) {
    return `${siteUrl.replace(/\/+$/, '')}${trimmed}`;
  }
  return null;
}

/**
 * Transforms TipTap / broadsheet prose HTML into email-client-safe inline-styled HTML.
 * Strips dangerous tags (script, style, object, embed), converts relative URLs to absolute,
 * and replaces iframes with a clean "View embedded media on the web" link.
 */
export function prepareEmailBodyHtml(
  rawHtml: string,
  articleUrl: string,
  siteUrl = DEFAULT_SITE_URL
): string {
  if (!rawHtml || !rawHtml.trim()) return '';

  const cleanBase = siteUrl.replace(/\/+$/, '');

  let html = rawHtml
    // Strip unsafe tags entirely
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<object[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[^>]*>/gi, '')
    .replace(/<form[\s\S]*?<\/form>/gi, '')
    // Remove inline event handlers (onclick, onerror, etc.)
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    // Neutralize javascript: URLs
    .replace(/(href|src)\s*=\s*(['"])\s*javascript:[^'"]*\2/gi, '$1=$2#$2')
    // Replace iframes with a clean email-friendly callout link
    .replace(
      /<iframe[\s\S]*?(?:<\/iframe>|\/?>)/gi,
      `<p style="margin: 20px 0; padding: 12px 16px; background-color: #F2ECE1; border: 1px solid #DDD5C7; font-family: Helvetica, Arial, sans-serif; font-size: 13px; color: #44403C;">◆ Embedded media included in the web edition — <a href="${escapeHtml(articleUrl)}" style="color: #1E40AF; font-weight: bold; text-decoration: underline;" target="_blank">view on rockthewesternworld.com &rarr;</a></p>`
    );

  // Rewrite relative href/src attributes to absolute URLs
  html = html.replace(
    /\b(href|src)=(['"])(\/[^'"]*)\2/gi,
    (_m, attr, quote, relPath) => `${attr}=${quote}${cleanBase}${relPath}${quote}`
  );

  // Apply consistent broadsheet typography inline styles to standard elements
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
    [
      /<li(?:\s+[^>]*)?>/gi,
      '<li style="margin: 0 0 8px 0;">',
    ],
    [
      /<hr(?:\s+[^>]*)?\/?>/gi,
      '<hr style="border: none; border-top: 1px solid #DDD5C7; margin: 28px auto; width: 45%;" />',
    ],
    [
      /<pre(?:\s+[^>]*)?>/gi,
      '<pre style="margin: 20px 0; padding: 14px 16px; background-color: #F2ECE1; border: 1px solid #DDD5C7; font-family: Menlo, Consolas, monospace; font-size: 13px; line-height: 1.55; overflow-x: auto; color: #1C1917;">',
    ],
    [
      /<figcaption(?:\s+[^>]*)?>/gi,
      '<figcaption style="margin-top: 8px; font-family: Helvetica, Arial, sans-serif; font-size: 12px; color: #66615C; font-style: italic;">',
    ],
  ];

  for (const [pattern, replacement] of styleMap) {
    html = html.replace(pattern, replacement);
  }

  // Ensure links have consistent color & underline without losing href
  html = html.replace(/<a\s+([^>]*?)>/gi, (_match, attrs) => {
    const withoutStyle = String(attrs).replace(/\s*style=(['"])[^'"]*\1/gi, '');
    return `<a ${withoutStyle} style="color: #1E40AF; text-decoration: underline;">`;
  });

  // Ensure images are responsive in email clients without losing src/alt
  html = html.replace(/<img\s+([^>]*?)\/?\s*>/gi, (_match, attrs) => {
    const withoutStyle = String(attrs).replace(/\s*style=(['"])[^'"]*\1/gi, '');
    return `<img ${withoutStyle} style="display: block; max-width: 100%; height: auto; margin: 20px auto; border: 1px solid #DDD5C7;" />`;
  });

  return html;
}

export function renderNewsletterIssueEmail(opts: NewsletterIssueEmailOptions): {
  html: string;
  text: string;
} {
  const siteUrl = (opts.siteUrl || DEFAULT_SITE_URL).replace(/\/+$/, '');
  const cleanSlug = opts.slug.replace(/^\/+|\/+$/g, '');
  const articleUrl = `${siteUrl}/${cleanSlug}/`;
  const archiveUrl = `${siteUrl}/archive/`;
  const aboutUrl = `${siteUrl}/about/`;
  const unsubscribeUrl = opts.unsubscribeUrl || `${siteUrl}/unsubscribe/`;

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

  const previewText =
    opts.previewText?.trim() ||
    opts.personalNote?.trim().slice(0, 140) ||
    opts.deck?.trim() ||
    opts.excerpt?.trim() ||
    plainBody.slice(0, 140);

  const heroImageUrl = resolvePublicUrl(opts.coverImageUrl, siteUrl);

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

  const deckText = opts.deck?.trim() || opts.excerpt?.trim() || '';
  const deckHtml = deckText
    ? `<p style="margin: 0 0 22px 0; font-family: Georgia, 'Times New Roman', serif; font-size: 18px; line-height: 1.55; color: #44403C; font-style: italic;">${escapeHtml(deckText)}</p>`
    : '';

  const heroHtml = heroImageUrl
    ? `
      <div style="margin: 0 0 26px 0;">
        <a href="${escapeHtml(articleUrl)}" target="_blank" style="text-decoration: none;">
          <img src="${escapeHtml(heroImageUrl)}" alt="${escapeHtml(opts.title)}" style="display: block; width: 100%; max-width: 100%; height: auto; border: 1px solid #DDD5C7;" />
        </a>
        ${
          opts.coverCaption?.trim()
            ? `<p style="margin: 8px 0 0 0; font-family: Helvetica, Arial, sans-serif; font-size: 11px; color: #66615C; font-style: italic;">${escapeHtml(opts.coverCaption.trim())}</p>`
            : ''
        }
      </div>`
    : '';

  const bodySectionHtml =
    deliveryMode === 'full_text' && opts.contentHtml?.trim()
      ? `<div style="margin: 0 0 28px 0;">${prepareEmailBodyHtml(opts.contentHtml, articleUrl, siteUrl)}</div>`
      : `<p style="margin: 0 0 28px 0; font-family: Georgia, 'Times New Roman', serif; font-size: 17px; line-height: 1.78; color: #242120;">${escapeHtml(
          opts.excerpt?.trim() ||
            plainBody.slice(0, 420) ||
            'A new issue has just been published on Rock The Western World.'
        )}</p>`;

  const topBannerLabel = issueBadge
    ? `◆ &nbsp; THE DISPATCH &nbsp; ◆ &nbsp; ${escapeHtml(issueBadge)} &nbsp; ◆ &nbsp; LEXINGTON, KY &nbsp; ◆`
    : `◆ &nbsp; THE DISPATCH &nbsp; ◆ &nbsp; LEXINGTON, KY &nbsp; ◆`;

  const testRibbon = opts.isTest
    ? `
      <tr>
        <td style="background-color: #B45309; color: #FAF8F5; padding: 8px 16px; text-align: center; font-family: Helvetica, Arial, sans-serif; font-size: 11px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase;">
          TEST PREVIEW DISPATCH — NOT SENT TO SUBSCRIBERS
        </td>
      </tr>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(opts.title)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F3EFEA; font-family: Georgia, 'Times New Roman', serif; color: #1C1917; -webkit-font-smoothing: antialiased;">
  <!-- Hidden Inbox Preheader -->
  <div style="display: none; max-height: 0; overflow: hidden; opacity: 0; mso-hide: all;">
    ${escapeHtml(previewText)}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;
  </div>

  <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F3EFEA; padding: 24px 10px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 640px; background-color: #FAF8F5; border: 1px solid #DDD5C7;">
          ${testRibbon}

          <!-- Top Art Deco Bar -->
          <tr>
            <td style="background-color: #1C1917; padding: 8px 16px; text-align: center;">
              <p style="margin: 0; color: #D4AF37; font-size: 10px; letter-spacing: 0.22em; text-transform: uppercase; font-family: Georgia, 'Times New Roman', serif; font-weight: bold;">
                ${topBannerLabel}
              </p>
            </td>
          </tr>

          <!-- Masthead -->
          <tr>
            <td style="padding: 28px 32px 20px 32px; text-align: center; border-bottom: 2px double #DDD5C7;">
              <a href="${escapeHtml(siteUrl)}" style="text-decoration: none; color: #1C1917;" target="_blank">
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

          <!-- Main Issue Body -->
          <tr>
            <td style="padding: 34px 32px 24px 32px;">
              <!-- Kicker & Date -->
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

              <!-- Headline -->
              <h1 style="margin: 0 0 12px 0; font-family: Georgia, 'Times New Roman', serif; font-size: 30px; font-weight: 700; line-height: 1.22; color: #1C1917;">
                <a href="${escapeHtml(articleUrl)}" style="color: #1C1917; text-decoration: none;" target="_blank">
                  ${escapeHtml(opts.title)}
                </a>
              </h1>

              <!-- Deck -->
              ${deckHtml}

              <!-- Byline -->
              <p style="margin: 0 0 24px 0; padding-bottom: 16px; border-bottom: 1px solid #DDD5C7; font-size: 12px; color: #66615C; font-family: Helvetica, Arial, sans-serif;">
                By <strong style="color: #1C1917;">Dan Billings</strong> &nbsp;&middot;&nbsp; ${readingTime} min read
              </p>

              <!-- Optional Author Note Preamble -->
              ${personalNoteHtml}

              <!-- Hero Image -->
              ${heroHtml}

              <!-- Full Essay or Excerpt Body -->
              ${bodySectionHtml}

              <!-- Ornamental Flourish -->
              <p style="margin: 28px 0 24px 0; text-align: center; color: #B45309; font-size: 13px; letter-spacing: 0.3em;">
                ◆ ◆ ◆
              </p>

              <!-- Reply & Web Discussion Box -->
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

          <!-- Footer -->
          <tr>
            <td style="background-color: #F2ECE1; padding: 24px 32px; text-align: center; border-top: 1px solid #DDD5C7;">
              <p style="margin: 0 0 8px 0; font-family: Georgia, 'Times New Roman', serif; font-size: 13px; font-weight: bold; letter-spacing: 0.12em; color: #1C1917; text-transform: uppercase;">
                Rock The Western World
              </p>
              <p style="margin: 0 0 12px 0; font-size: 11px; line-height: 1.6; color: #66615C; font-family: Helvetica, Arial, sans-serif;">
                Delivered from the Lexington, KY drafting desk. You are receiving this issue because you subscribed at <a href="${escapeHtml(siteUrl)}" style="color: #1E40AF; text-decoration: underline;" target="_blank">rockthewesternworld.com</a>.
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

  const textParts: string[] = [
    `ROCK THE WESTERN WORLD${issueBadge ? ` — ${issueBadge}` : ''}`,
    `${kicker} · ${dateFormatted}`,
    '',
    opts.title,
    ...(deckText ? [deckText] : []),
    `By Dan Billings · ${readingTime} min read`,
    `Read on the web: ${articleUrl}`,
    '',
    ...(opts.personalNote?.trim()
      ? ['--- A NOTE FROM THE DESK ---', opts.personalNote.trim(), '----------------------------', '']
      : []),
    deliveryMode === 'full_text' && plainBody
      ? plainBody
      : opts.excerpt?.trim() || plainBody.slice(0, 420) || 'Read the full issue on rockthewesternworld.com.',
    '',
    '---',
    'Have a thought? Just hit Reply to write back directly.',
    `Web edition & comments: ${articleUrl}`,
    `Browse past issues: ${archiveUrl}`,
    `Unsubscribe: ${unsubscribeUrl}`,
  ];

  return { html, text: textParts.join('\n') };
}

export function renderWelcomeEmail(opts: WelcomeEmailOptions): {
  subject: string;
  html: string;
  text: string;
} {
  const siteUrl = (opts.siteUrl || DEFAULT_SITE_URL).replace(/\/+$/, '');
  const issueOneUrl = `${siteUrl}/never-good-enough/`;
  const archiveUrl = `${siteUrl}/archive/`;
  const aboutUrl = `${siteUrl}/about/`;
  const subject = 'Welcome to Rock The Western World (Start with Issue #1)';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F3EFEA; font-family: Georgia, 'Times New Roman', serif; color: #1C1917;">
  <!-- Hidden Inbox Preheader -->
  <div style="display: none; max-height: 0; overflow: hidden; opacity: 0; mso-hide: all;">
    Glad you&rsquo;re here — start with Issue #1: Never Good Enough, and hit Reply anytime.&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;
  </div>

  <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F3EFEA; padding: 28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #FAF8F5; border: 1px solid #DDD5C7;">
          <tr>
            <td style="background-color: #1C1917; padding: 8px 16px; text-align: center;">
              <p style="margin: 0; color: #D4AF37; font-size: 10px; letter-spacing: 0.22em; text-transform: uppercase; font-weight: bold;">
                ◆ &nbsp; THE DISPATCH &nbsp; ◆ &nbsp; WELCOME LETTER &nbsp; ◆
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px 32px 28px 32px;">
              <p style="margin: 0 0 6px 0; font-family: Helvetica, Arial, sans-serif; font-size: 11px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: #B45309;">
                ROCK THE WESTERN WORLD
              </p>
              <h1 style="margin: 0 0 18px 0; font-size: 26px; line-height: 1.25; color: #1C1917;">
                Glad you&rsquo;re here.
              </h1>
              <p style="margin: 0 0 16px 0; font-size: 16px; line-height: 1.75; color: #242120;">
                Thank you for subscribing to <strong>Rock The Western World</strong>. You&rsquo;ll receive full-text issues straight in your inbox whenever a new piece is published — no filler, no algorithm, and no rigid content-mill schedule.
              </p>
              <p style="margin: 0 0 22px 0; font-size: 16px; line-height: 1.75; color: #242120;">
                Through a new column called <strong>The Room Where It Happens</strong>, I&rsquo;m documenting my leap out of nineteen years of corporate life into public education — and exploring how work itself is changing in the age of AI — alongside the books, comics, music, and civic essays that have always lived on the broadsheet.
              </p>

              <!-- Start Here: Issue #1 Feature Box -->
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 0 0 24px 0; background-color: #F2ECE1; border-left: 3px solid #B45309; border-top: 1px solid #DDD5C7; border-right: 1px solid #DDD5C7; border-bottom: 1px solid #DDD5C7;">
                <tr>
                  <td style="padding: 18px 20px;">
                    <p style="margin: 0 0 6px 0; font-family: Helvetica, Arial, sans-serif; font-size: 10px; font-weight: 700; letter-spacing: 0.18em; text-transform: uppercase; color: #B45309;">
                      ◆ START HERE · ISSUE NO. 1
                    </p>
                    <p style="margin: 0 0 6px 0; font-size: 19px; font-weight: 700; color: #1C1917; line-height: 1.3;">
                      <a href="${escapeHtml(issueOneUrl)}" target="_blank" style="color: #1C1917; text-decoration: none;">Never Good Enough</a>
                    </p>
                    <p style="margin: 0 0 14px 0; font-size: 14px; line-height: 1.6; color: #44403C; font-style: italic;">
                      Why I walked away from nineteen years of corporate life, endless sign-offs, and the &ldquo;what about X?&rdquo; grind.
                    </p>
                    <a href="${escapeHtml(issueOneUrl)}" target="_blank" style="display: inline-block; padding: 10px 18px; background-color: #1E40AF; color: #FAF8F5; font-family: Helvetica, Arial, sans-serif; font-size: 11px; font-weight: 700; letter-spacing: 0.15em; text-transform: uppercase; text-decoration: none;">
                      Read Issue #1 &rarr;
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin: 0 0 22px 0; font-size: 16px; line-height: 1.75; color: #242120;">
                <strong>One quick favor:</strong> hit <strong>Reply</strong> and tell me what you&rsquo;re working on — or if you&rsquo;ve ever stared down a career pivot yourself. Every reply lands straight in my personal inbox, and I read every one.
              </p>
              <p style="margin: 0 0 20px 0; font-size: 16px; line-height: 1.75; color: #1C1917;">
                — Dan Billings<br />
                <span style="font-size: 13px; color: #66615C; font-style: italic;">Lexington, Kentucky</span>
              </p>
              <p style="margin: 0; font-family: Helvetica, Arial, sans-serif; font-size: 12px; color: #66615C;">
                <a href="${escapeHtml(archiveUrl)}" target="_blank" style="color: #1E40AF; text-decoration: underline;">Browse the Issue Archive</a>
                &nbsp;&middot;&nbsp;
                <a href="${escapeHtml(aboutUrl)}" target="_blank" style="color: #44403C; text-decoration: underline;">About This Chapter</a>
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color: #F2ECE1; padding: 18px 32px; text-align: center; border-top: 1px solid #DDD5C7; font-family: Helvetica, Arial, sans-serif; font-size: 11px; color: #66615C;">
              You subscribed with ${escapeHtml(opts.email)} at <a href="${escapeHtml(siteUrl)}" style="color: #1E40AF;">rockthewesternworld.com</a> &middot;
              <a href="${escapeHtml(opts.unsubscribeUrl)}" style="color: #44403C; text-decoration: underline;">Unsubscribe</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    'ROCK THE WESTERN WORLD — WELCOME',
    '',
    "Glad you're here.",
    '',
    "Thank you for subscribing to Rock The Western World. You'll receive full-text issues straight in your inbox whenever a new piece is published — no filler, no algorithm, and no rigid schedule.",
    '',
    "Through a new column called The Room Where It Happens, I'm documenting my leap out of nineteen years of corporate life into public education — and exploring how work itself is changing in the age of AI — alongside the books, comics, music, and civic essays that have always lived on the broadsheet.",
    '',
    'START HERE — ISSUE NO. 1: Never Good Enough',
    'Why I walked away from nineteen years of corporate life, endless sign-offs, and the "what about X?" grind.',
    issueOneUrl,
    '',
    "One quick favor: hit Reply and tell me what you're working on — or if you've ever stared down a career pivot yourself. Every reply lands straight in my personal inbox.",
    '',
    '— Dan Billings (Lexington, KY)',
    '',
    `Browse the archive: ${archiveUrl}`,
    `About this chapter: ${aboutUrl}`,
    `Unsubscribe: ${opts.unsubscribeUrl}`,
  ].join('\n');

  return { subject, html, text };
}
