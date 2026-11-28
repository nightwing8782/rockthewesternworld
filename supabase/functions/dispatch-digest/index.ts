import {
  createAdminSupabaseClient,
  verifyDispatchAccess,
} from '../_shared/auth.ts';
import { handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';
import {
  renderDailyDigestEmail,
  sendDailyDigestEmail,
  type DigestCandidateItem,
  type DigestSourceGroup,
} from '../_shared/email.ts';

function formatEditionDate(date = new Date()): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

async function resolveDryRunFlag(req: Request): Promise<boolean> {
  const url = new URL(req.url);
  const queryFlag = url.searchParams.get('dryRun')?.toLowerCase();
  if (queryFlag === 'true' || queryFlag === '1') return true;

  if (req.method === 'POST') {
    try {
      const body = await req.clone().json();
      if (body && (body.dryRun === true || body.dry_run === true)) {
        return true;
      }
    } catch {
      // Body is optional or empty
    }
  }
  return false;
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== 'GET' && req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  }

  const startedAt = Date.now();

  try {
    const supabase = createAdminSupabaseClient();
    const authError = await verifyDispatchAccess(req, supabase);
    if (authError) return authError;

    const dryRun = await resolveDryRunFlag(req);

    const { data: allSources, error: sourcesError } = await supabase
      .from('dispatch_sources')
      .select('id, name, site_url, alert_mode, source_type, is_active');

    if (sourcesError) {
      return jsonResponse(
        {
          ok: false,
          error: `Failed to load dispatch_sources: ${sourcesError.message}`,
        },
        500
      );
    }

    type SourceBrief = {
      id: string;
      name: string;
      site_url: string;
      alert_mode: 'instant' | 'daily_digest';
      source_type?: 'blog' | 'newsletter' | 'social';
      is_active: boolean;
    };

    const sourceList = (allSources ?? []) as SourceBrief[];
    const sourceById = new Map(sourceList.map((s) => [s.id, s]));
    const activeDigestSources = sourceList.filter(
      (s) => s.is_active && s.alert_mode === 'daily_digest'
    );

    if (activeDigestSources.length === 0) {
      return jsonResponse({
        ok: true,
        skipped: true,
        dryRun,
        reason: 'No active daily_digest sources configured.',
        postCount: 0,
        durationMs: Date.now() - startedAt,
      });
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
      return jsonResponse(
        {
          ok: false,
          error: `Failed to query un-emailed dispatch_posts: ${postsRes.error.message}`,
        },
        500
      );
    }

    if (candidatesRes.error) {
      return jsonResponse(
        {
          ok: false,
          error: `Failed to query dispatch_candidates: ${candidatesRes.error.message}`,
        },
        500
      );
    }

    type UnemailedPost = {
      id: string;
      source_id: string;
      title: string;
      url: string;
      author: string | null;
      published_at: string;
      summary: string | null;
    };

    type PendingCandidate = {
      id: string;
      domain: string;
      sample_post_url: string;
      sample_title: string | null;
      mention_count: number;
      found_via_source_id: string | null;
    };

    const unemailedPosts = (postsRes.data ?? []) as UnemailedPost[];

    if (unemailedPosts.length === 0) {
      return jsonResponse({
        ok: true,
        skipped: true,
        dryRun,
        reason: 'No un-emailed daily_digest posts to send.',
        postCount: 0,
        durationMs: Date.now() - startedAt,
      });
    }

    const editorialGroupMap = new Map<string, DigestSourceGroup>();
    const socialGroupMap = new Map<string, DigestSourceGroup>();

    for (const post of unemailedPosts) {
      const source = sourceById.get(post.source_id);
      if (!source) continue;

      const targetMap =
        source.source_type === 'social' ? socialGroupMap : editorialGroupMap;

      let group = targetMap.get(source.id);
      if (!group) {
        group = {
          sourceId: source.id,
          sourceName: source.name,
          sourceSiteUrl: source.site_url,
          posts: [],
        };
        targetMap.set(source.id, group);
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

    const sourceGroups = Array.from(editorialGroupMap.values());
    const socialGroups = Array.from(socialGroupMap.values());
    const candidates: DigestCandidateItem[] = (
      (candidatesRes.data ?? []) as PendingCandidate[]
    ).map((candidate) => ({
      id: candidate.id,
      domain: candidate.domain,
      samplePostUrl: candidate.sample_post_url,
      sampleTitle: candidate.sample_title,
      mentionCount: candidate.mention_count,
      foundViaSourceName: candidate.found_via_source_id
        ? (sourceById.get(candidate.found_via_source_id)?.name ?? null)
        : null,
    }));

    const editionDate = formatEditionDate();
    const emailPayload = { editionDate, sourceGroups, socialGroups, candidates };

    if (dryRun) {
      const rendered = renderDailyDigestEmail(emailPayload);
      return jsonResponse({
        ok: true,
        skipped: false,
        dryRun: true,
        durationMs: Date.now() - startedAt,
        editionDate,
        subject: rendered.subject,
        postCount: unemailedPosts.length,
        sourceCount: sourceGroups.length,
        socialSourceCount: socialGroups.length,
        candidateCount: candidates.length,
        htmlLength: rendered.html.length,
        textPreview: rendered.text.slice(0, 800),
      });
    }

    const sendResult = await sendDailyDigestEmail(emailPayload);
    const emailedPostIds = unemailedPosts.map((p) => p.id);

    const { error: updateErr } = await supabase
      .from('dispatch_posts')
      .update({ is_emailed: true })
      .in('id', emailedPostIds);

    if (updateErr) {
      return jsonResponse(
        {
          ok: false,
          emailId: sendResult.id,
          error: `Digest email sent (${sendResult.id}) but failed updating dispatch_posts.is_emailed: ${updateErr.message}`,
        },
        500
      );
    }

    return jsonResponse({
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
      socialSourceCount: socialGroups.length,
      candidateCount: candidates.length,
      markedEmailedCount: emailedPostIds.length,
    });
  } catch (err) {
    return jsonResponse(
      {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      },
      500
    );
  }
});
