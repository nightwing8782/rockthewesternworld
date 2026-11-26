import type {
  DigestCandidateItem,
  DigestSourceGroup,
} from '@/emails/DailyDigestEmail';
import {
  renderDailyDigestEmail,
  sendDailyDigestEmail,
} from '@/lib/dispatch-reader/email';
import { getDispatchSupabaseAdmin } from '@/lib/dispatch-reader/supabase-admin';

function formatEditionDate(date = new Date()): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export interface DigestRunReport {
  ok: boolean;
  skipped: boolean;
  dryRun: boolean;
  durationMs: number;
  reason?: string;
  editionDate?: string;
  emailId?: string;
  to?: string;
  subject?: string;
  postCount: number;
  sourceCount?: number;
  candidateCount?: number;
  markedEmailedCount?: number;
  htmlLength?: number;
  textPreview?: string;
  error?: string;
}

/**
 * Daily digest runner executed by `scripts/dispatch-digest.ts` and the
 * scheduled GitHub Actions workflow `.github/workflows/dispatch-digest.yml`.
 */
export async function runDispatchDigest(
  options: { dryRun?: boolean } = {}
): Promise<DigestRunReport> {
  const dryRun = Boolean(options.dryRun);
  const startedAt = Date.now();
  const supabase = getDispatchSupabaseAdmin();

  const { data: allSources, error: sourcesError } = await supabase
    .from('dispatch_sources')
    .select('id, name, site_url, alert_mode, is_active');

  if (sourcesError) {
    throw new Error(`Failed to load dispatch_sources: ${sourcesError.message}`);
  }

  const sourceById = new Map((allSources ?? []).map((s) => [s.id, s]));
  const activeDigestSources = (allSources ?? []).filter(
    (s) => s.is_active && s.alert_mode === 'daily_digest'
  );

  if (activeDigestSources.length === 0) {
    return {
      ok: true,
      skipped: true,
      dryRun,
      reason: 'No active daily_digest sources configured.',
      postCount: 0,
      durationMs: Date.now() - startedAt,
    };
  }

  const digestSourceIds = activeDigestSources.map((s) => s.id);

  const [postsRes, candidatesRes] = await Promise.all([
    supabase
      .from('dispatch_posts')
      .select('id, source_id, title, url, author, published_at, summary')
      .eq('is_emailed', false)
      .in('source_id', digestSourceIds)
      .order('published_at', { ascending: false }),
    supabase
      .from('dispatch_candidates')
      .select(
        'id, domain, sample_post_url, sample_title, mention_count, found_via_source_id'
      )
      .eq('status', 'pending')
      .order('mention_count', { ascending: false })
      .order('last_seen_at', { ascending: false })
      .limit(3),
  ]);

  if (postsRes.error) {
    throw new Error(
      `Failed to query un-emailed dispatch_posts: ${postsRes.error.message}`
    );
  }

  if (candidatesRes.error) {
    throw new Error(
      `Failed to query dispatch_candidates: ${candidatesRes.error.message}`
    );
  }

  const unemailedPosts = postsRes.data ?? [];

  if (unemailedPosts.length === 0) {
    return {
      ok: true,
      skipped: true,
      dryRun,
      reason: 'No un-emailed daily_digest posts to send.',
      postCount: 0,
      durationMs: Date.now() - startedAt,
    };
  }

  const groupMap = new Map<string, DigestSourceGroup>();

  for (const post of unemailedPosts) {
    const source = sourceById.get(post.source_id);
    if (!source) continue;

    let group = groupMap.get(source.id);
    if (!group) {
      group = {
        sourceId: source.id,
        sourceName: source.name,
        sourceSiteUrl: source.site_url,
        posts: [],
      };
      groupMap.set(source.id, group);
    }

    group.posts.push({
      id: post.id,
      title: post.title,
      url: post.url,
      author: post.author,
      publishedAt: post.published_at,
      summary: post.summary,
    });
  }

  const sourceGroups = Array.from(groupMap.values());
  const candidates: DigestCandidateItem[] = (candidatesRes.data ?? []).map(
    (candidate) => ({
      id: candidate.id,
      domain: candidate.domain,
      samplePostUrl: candidate.sample_post_url,
      sampleTitle: candidate.sample_title,
      mentionCount: candidate.mention_count,
      foundViaSourceName: candidate.found_via_source_id
        ? (sourceById.get(candidate.found_via_source_id)?.name ?? null)
        : null,
    })
  );

  const editionDate = formatEditionDate();
  const emailProps = { editionDate, sourceGroups, candidates };

  if (dryRun) {
    const rendered = await renderDailyDigestEmail(emailProps);
    return {
      ok: true,
      skipped: false,
      dryRun: true,
      durationMs: Date.now() - startedAt,
      editionDate,
      subject: rendered.subject,
      postCount: unemailedPosts.length,
      sourceCount: sourceGroups.length,
      candidateCount: candidates.length,
      htmlLength: rendered.html.length,
      textPreview: rendered.text.slice(0, 800),
    };
  }

  const sendResult = await sendDailyDigestEmail(emailProps);
  const emailedPostIds = unemailedPosts.map((p) => p.id);

  const { error: updateError } = await supabase
    .from('dispatch_posts')
    .update({ is_emailed: true })
    .in('id', emailedPostIds);

  if (updateError) {
    throw new Error(
      `Digest email sent (${sendResult.id}) but failed updating dispatch_posts.is_emailed: ${updateError.message}`
    );
  }

  return {
    ok: true,
    skipped: false,
    dryRun: false,
    durationMs: Date.now() - startedAt,
    emailId: sendResult.id,
    to: sendResult.to,
    subject: sendResult.subject,
    editionDate,
    postCount: emailedPostIds.length,
    sourceCount: sourceGroups.length,
    candidateCount: candidates.length,
    markedEmailedCount: emailedPostIds.length,
  };
}
