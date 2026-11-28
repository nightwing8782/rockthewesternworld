const DEFAULT_FROM_ADDRESS =
  'Rock The Western World Dispatch <onboarding@resend.dev>';

export interface DiscoveryNoteCandidate {
  domain: string;
  samplePostUrl: string;
  sampleTitle?: string | null;
}

export interface InstantAlertPayload {
  sourceName: string;
  sourceSiteUrl: string;
  postTitle: string;
  postUrl: string;
  author?: string | null;
  publishedAt: string;
  summary?: string | null;
  newCandidates?: DiscoveryNoteCandidate[];
}

export interface DigestPostItem {
  id: string;
  title: string;
  url: string;
  author: string | null;
  publishedAt: string;
  summary: string | null;
}

export interface DigestSourceGroup {
  sourceId: string;
  sourceName: string;
  sourceSiteUrl: string;
  posts: DigestPostItem[];
}

export interface DigestCandidateItem {
  id: string;
  domain: string;
  samplePostUrl: string;
  sampleTitle: string | null;
  mentionCount: number;
  foundViaSourceName: string | null;
}

export interface DailyDigestPayload {
  editionDate: string;
  sourceGroups: DigestSourceGroup[];
  socialGroups?: DigestSourceGroup[];
  candidates?: DigestCandidateItem[];
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatEditorialDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(date);
}

function formatPostTimestamp(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

async function sendViaResend(params: {
  subject: string;
  html: string;
  text: string;
}): Promise<{ id: string; subject: string; to: string }> {
  const apiKey = Deno.env.get('RESEND_API_KEY')?.trim();
  const to = Deno.env.get('ALERT_RECIPIENT_EMAIL')?.trim();
  const from = Deno.env.get('RESEND_FROM_EMAIL')?.trim() || DEFAULT_FROM_ADDRESS;

  if (!apiKey) {
    throw new Error('Missing RESEND_API_KEY secret in Edge Function environment.');
  }
  if (!to) {
    throw new Error(
      'Missing ALERT_RECIPIENT_EMAIL secret in Edge Function environment.'
    );
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to,
      subject: params.subject,
      html: params.html,
      text: params.text,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.id) {
    throw new Error(
      `Resend API error (${res.status}): ${data?.message || data?.error || res.statusText}`
    );
  }

  return { id: String(data.id), subject: params.subject, to };
}

export function renderInstantAlertEmail(payload: InstantAlertPayload): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = `[${payload.sourceName}] ${payload.postTitle}`;
  const formattedDate = formatEditorialDate(payload.publishedAt);
  const candidates = (payload.newCandidates ?? []).slice(0, 5);

  const radarHtml =
    candidates.length > 0
      ? `<hr style="border:none;border-top:1px solid #DDD5C7;margin:24px 0;" />
         <div style="background:#F2ECE1;border:1px solid #DDD5C7;padding:16px 18px;">
           <p style="font-family:Helvetica,Arial,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:#B45309;margin:0 0 8px;">
             DISCOVERY RADAR · NEW OUTBOUND LINKS
           </p>
           ${candidates
             .map(
               (c) =>
                 `<p style="font-family:Helvetica,Arial,sans-serif;font-size:13px;line-height:1.5;color:#1C1917;margin:0 0 6px;">◆ <a href="${escapeHtml(c.samplePostUrl)}" style="color:#1E40AF;font-weight:700;">${escapeHtml(c.domain)}</a>${c.sampleTitle ? ` — ${escapeHtml(c.sampleTitle)}` : ''}</p>`
             )
             .join('')}
         </div>`
      : '';

  const html = `<!DOCTYPE html>
<html lang="en">
<body style="background-color:#F3EFEA;margin:0;padding:28px 12px;font-family:Georgia,'Times New Roman',serif;color:#1C1917;">
  <div style="max-width:620px;margin:0 auto;background-color:#FAF8F5;border:2px solid #1C1917;">
    <div style="background-color:#1C1917;padding:8px 16px;text-align:center;">
      <p style="color:#D4AF37;font-size:10px;font-weight:700;letter-spacing:0.22em;text-transform:uppercase;margin:0;">
        ◆ &nbsp; ROCK THE WESTERN WORLD · INSTANT DISPATCH &nbsp; ◆
      </p>
    </div>
    <div style="padding:28px 32px 24px;">
      <p style="font-family:Helvetica,Arial,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.18em;text-transform:uppercase;color:#B45309;margin:0 0 6px;">
        VIP WIRE ALERT
      </p>
      <a href="${escapeHtml(payload.sourceSiteUrl)}" style="font-size:16px;font-weight:700;color:#1C1917;text-decoration:none;">
        ${escapeHtml(payload.sourceName)}
      </a>
      <hr style="border:none;border-top:2px solid #1C1917;margin:14px 0 24px;" />
      <h1 style="font-size:26px;line-height:1.25;font-weight:700;margin:0 0 10px;">
        <a href="${escapeHtml(payload.postUrl)}" style="color:#1C1917;text-decoration:none;">${escapeHtml(payload.postTitle)}</a>
      </h1>
      <p style="font-family:Helvetica,Arial,sans-serif;font-size:12px;color:#66615C;margin:0 0 20px;">
        ${payload.author ? `By ${escapeHtml(payload.author)} · ` : ''}${escapeHtml(formattedDate)}
      </p>
      <p style="font-size:16px;line-height:1.7;color:#292524;margin:0 0 24px;">
        ${payload.summary ? escapeHtml(payload.summary) : 'A new post has been published. Open the original article to read the full text.'}
      </p>
      <a href="${escapeHtml(payload.postUrl)}" style="display:inline-block;background-color:#1E40AF;color:#FAF8F5;font-family:Helvetica,Arial,sans-serif;font-size:12px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;text-decoration:none;padding:12px 22px;">
        Read Full Post →
      </a>
      ${radarHtml}
      <hr style="border:none;border-top:1px solid #DDD5C7;margin:24px 0 16px;" />
      <p style="font-family:Helvetica,Arial,sans-serif;font-size:11px;color:#78716C;margin:0;">
        Personal Dispatch &amp; Discovery Reader · Rock The Western World
      </p>
    </div>
  </div>
</body>
</html>`;

  const text = [
    `INSTANT DISPATCH — ${payload.sourceName}`,
    '',
    payload.postTitle,
    `${payload.author ? `By ${payload.author} · ` : ''}${formattedDate}`,
    '',
    payload.summary ?? 'Open the original article to read the full text.',
    '',
    `Read full post: ${payload.postUrl}`,
    ...(candidates.length > 0
      ? [
          '',
          'DISCOVERY RADAR:',
          ...candidates.map(
            (c) =>
              `- ${c.domain}: ${c.samplePostUrl}${c.sampleTitle ? ` (${c.sampleTitle})` : ''}`
          ),
        ]
      : []),
  ].join('\n');

  return { subject, html, text };
}

export async function sendInstantAlertEmail(payload: InstantAlertPayload) {
  const rendered = renderInstantAlertEmail(payload);
  return await sendViaResend(rendered);
}

export function renderDailyDigestEmail(payload: DailyDigestPayload): {
  subject: string;
  html: string;
  text: string;
} {
  const socialGroups = payload.socialGroups ?? [];
  const editorialPostsCount = payload.sourceGroups.reduce(
    (sum, g) => sum + g.posts.length,
    0
  );
  const socialPostsCount = socialGroups.reduce(
    (sum, g) => sum + g.posts.length,
    0
  );
  const totalPosts = editorialPostsCount + socialPostsCount;
  const totalSources = payload.sourceGroups.length + socialGroups.length;
  const subject = `Daily Dispatch (${payload.editionDate}) — ${totalPosts} new ${
    totalPosts === 1 ? 'post' : 'posts'
  }`;
  const topCandidates = (payload.candidates ?? []).slice(0, 3);

  const groupsHtml = payload.sourceGroups
    .map(
      (group, groupIdx) => `
      <div style="margin-bottom:${groupIdx < payload.sourceGroups.length - 1 ? '26px' : '0'};">
        <div style="border-bottom:1px solid #1C1917;padding-bottom:6px;margin-bottom:16px;">
          <a href="${escapeHtml(group.sourceSiteUrl)}" style="font-family:Helvetica,Arial,sans-serif;font-size:13px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:#1C1917;text-decoration:none;">
            ${escapeHtml(group.sourceName)}
          </a>
          <p style="font-family:Helvetica,Arial,sans-serif;font-size:11px;color:#78716C;margin:2px 0 0;">
            ${group.posts.length} ${group.posts.length === 1 ? 'post' : 'posts'}
          </p>
        </div>
        ${group.posts
          .map(
            (post, postIdx) => `
            <div style="padding-bottom:${postIdx === group.posts.length - 1 ? '4px' : '16px'};margin-bottom:${postIdx === group.posts.length - 1 ? '0' : '16px'};${postIdx < group.posts.length - 1 ? 'border-bottom:1px solid #EDE7DC;' : ''}">
              <h2 style="font-size:19px;line-height:1.3;font-weight:700;margin:0 0 4px;">
                <a href="${escapeHtml(post.url)}" style="color:#1C1917;text-decoration:none;">${escapeHtml(post.title)}</a>
              </h2>
              <p style="font-family:Helvetica,Arial,sans-serif;font-size:12px;color:#78716C;margin:0 0 8px;">
                ${post.author ? `${escapeHtml(post.author)} · ` : ''}${escapeHtml(formatPostTimestamp(post.publishedAt))}
              </p>
              ${post.summary ? `<p style="font-size:15px;line-height:1.65;color:#292524;margin:0 0 8px;">${escapeHtml(post.summary)}</p>` : ''}
              <a href="${escapeHtml(post.url)}" style="font-family:Helvetica,Arial,sans-serif;font-size:12px;font-weight:700;color:#1E40AF;">Read original dispatch →</a>
            </div>`
          )
          .join('')}
      </div>`
    )
    .join('<hr style="border:none;border-top:1px solid #DDD5C7;margin:24px 0;" />');

  const socialHtml =
    socialGroups.length > 0
      ? `${payload.sourceGroups.length > 0 ? '<hr style="border:none;border-top:2px solid #1C1917;margin:28px 0 20px;" />' : ''}
         <div>
           <p style="font-family:Helvetica,Arial,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.18em;text-transform:uppercase;color:#B45309;margin:0 0 4px;">
             ◆ SOCIAL DISPATCHES
           </p>
           <p style="font-family:Helvetica,Arial,sans-serif;font-size:12px;color:#57534E;margin:0 0 16px;">
             Short-form updates from your VIP social voices (replies filtered)
           </p>
           ${socialGroups
             .map(
               (group, gIdx) => `
               <div style="margin-bottom:${gIdx < socialGroups.length - 1 ? '18px' : '0'};padding:14px 16px;background:#FFFFFF;border:1px solid #DDD5C7;">
                 <p style="font-family:Helvetica,Arial,sans-serif;font-size:12px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;margin:0 0 10px;">
                   <a href="${escapeHtml(group.sourceSiteUrl)}" style="color:#1C1917;text-decoration:none;">${escapeHtml(group.sourceName)}</a>
                 </p>
                 ${group.posts
                   .map(
                     (post, pIdx) => `
                     <div style="${pIdx < group.posts.length - 1 ? 'padding-bottom:10px;margin-bottom:10px;border-bottom:1px solid #EDE7DC;' : ''}">
                       <p style="font-size:14px;line-height:1.55;color:#292524;margin:0 0 4px;">
                         ${escapeHtml(post.summary || post.title)}
                       </p>
                       <p style="font-family:Helvetica,Arial,sans-serif;font-size:11px;color:#78716C;margin:0;">
                         ${escapeHtml(formatPostTimestamp(post.publishedAt))} · <a href="${escapeHtml(post.url)}" style="color:#1E40AF;font-weight:700;text-decoration:none;">View post →</a>
                       </p>
                     </div>`
                   )
                   .join('')}
               </div>`
             )
             .join('')}
         </div>`
      : '';

  const radarHtml =
    topCandidates.length > 0
      ? `<hr style="border:none;border-top:2px solid #1C1917;margin:28px 0 20px;" />
         <div style="background:#F2ECE1;border:1px solid #DDD5C7;padding:18px 20px;">
           <p style="font-family:Helvetica,Arial,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.16em;text-transform:uppercase;color:#B45309;margin:0 0 4px;">
             DISCOVERY RADAR
           </p>
           <p style="font-family:Helvetica,Arial,sans-serif;font-size:12px;color:#57534E;margin:0 0 14px;">
             External blogs linked most frequently by your VIP writers
           </p>
           ${topCandidates
             .map(
               (c, idx) => `
               <div style="${idx < topCandidates.length - 1 ? 'padding-bottom:10px;margin-bottom:10px;border-bottom:1px solid #DDD5C7;' : ''}">
                 <p style="font-family:Helvetica,Arial,sans-serif;font-size:13px;margin:0 0 3px;">
                   <a href="${escapeHtml(c.samplePostUrl)}" style="font-weight:700;color:#1E40AF;">${escapeHtml(c.domain)}</a>
                   <span style="color:#57534E;"> · ${c.mentionCount} ${c.mentionCount === 1 ? 'mention' : 'mentions'}</span>
                 </p>
                 ${c.sampleTitle ? `<p style="font-size:13px;line-height:1.45;color:#44403C;margin:0;">“${escapeHtml(c.sampleTitle)}”${c.foundViaSourceName ? ` — spotted via ${escapeHtml(c.foundViaSourceName)}` : ''}</p>` : ''}
               </div>`
             )
             .join('')}
         </div>`
      : '';

  const html = `<!DOCTYPE html>
<html lang="en">
<body style="background-color:#F3EFEA;margin:0;padding:28px 12px;font-family:Georgia,'Times New Roman',serif;color:#1C1917;">
  <div style="max-width:620px;margin:0 auto;background-color:#FAF8F5;border:2px solid #1C1917;">
    <div style="background-color:#1C1917;padding:8px 16px;text-align:center;">
      <p style="color:#D4AF37;font-size:10px;font-weight:700;letter-spacing:0.22em;text-transform:uppercase;margin:0;">
        ◆ &nbsp; ROCK THE WESTERN WORLD · PERSONAL DISPATCH &nbsp; ◆
      </p>
    </div>
    <div style="padding:28px 32px 24px;">
      <p style="font-family:Helvetica,Arial,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.18em;text-transform:uppercase;color:#B45309;margin:0 0 6px;">
        DAILY EDITORIAL DIGEST
      </p>
      <h1 style="font-size:26px;line-height:1.2;font-weight:700;margin:0 0 6px;">${escapeHtml(payload.editionDate)}</h1>
      <p style="font-family:Helvetica,Arial,sans-serif;font-size:13px;color:#66615C;margin:0;">
        ${totalPosts} ${totalPosts === 1 ? 'dispatch' : 'dispatches'} across ${totalSources} ${totalSources === 1 ? 'source' : 'sources'}
      </p>
      <hr style="border:none;border-top:2px solid #1C1917;margin:16px 0 24px;" />
      ${groupsHtml}
      ${socialHtml}
      ${radarHtml}
      <hr style="border:none;border-top:1px solid #DDD5C7;margin:28px 0 16px;" />
      <p style="font-family:Helvetica,Arial,sans-serif;font-size:11px;color:#78716C;margin:0;">
        Rock The Western World · Personal Dispatch &amp; Discovery Reader
      </p>
    </div>
  </div>
</body>
</html>`;

  const textLines: string[] = [
    `DAILY DISPATCH — ${payload.editionDate}`,
    `${totalPosts} ${totalPosts === 1 ? 'dispatch' : 'dispatches'} across ${totalSources} ${totalSources === 1 ? 'source' : 'sources'}`,
    '',
  ];

  for (const group of payload.sourceGroups) {
    textLines.push(`=== ${group.sourceName} ===`);
    for (const post of group.posts) {
      textLines.push(`* ${post.title}`);
      if (post.summary) textLines.push(`  ${post.summary}`);
      textLines.push(`  ${post.url}`);
      textLines.push('');
    }
  }

  if (socialGroups.length > 0) {
    textLines.push('=== SOCIAL DISPATCHES ===');
    for (const group of socialGroups) {
      textLines.push(`-- ${group.sourceName} --`);
      for (const post of group.posts) {
        textLines.push(`* ${post.summary || post.title}`);
        textLines.push(`  ${post.url}`);
        textLines.push('');
      }
    }
  }

  if (topCandidates.length > 0) {
    textLines.push('=== DISCOVERY RADAR ===');
    for (const c of topCandidates) {
      textLines.push(
        `- ${c.domain} (${c.mentionCount} mentions): ${c.samplePostUrl}`
      );
    }
  }

  return { subject, html, text: textLines.join('\n') };
}

export async function sendDailyDigestEmail(payload: DailyDigestPayload) {
  const rendered = renderDailyDigestEmail(payload);
  return await sendViaResend(rendered);
}
