import type { DiscoveryNoteCandidate } from '@/emails/InstantAlertEmail';
import { sendInstantAlertEmail } from '@/lib/dispatch-reader/email';
import {
  fetchAndParseFeed,
  normalizeDomain,
  type ParsedFeedPost,
} from '@/lib/dispatch-reader/feed-parser';
import { getDispatchSupabaseAdmin } from '@/lib/dispatch-reader/supabase-admin';
import type {
  DispatchPost,
  DispatchPostInsert,
  DispatchSource,
} from '@/types/dispatch';

export interface SourceIngestSummary {
  sourceId: string;
  sourceName: string;
  alertMode: DispatchSource['alert_mode'];
  feedUrl: string;
  parsedCount: number;
  insertedCount: number;
  candidatesTouched: number;
  instantAlertsSent: number;
  instantAlertErrors?: string[];
  error?: string;
}

export interface IngestRunReport {
  ok: boolean;
  durationMs: number;
  sourcesProcessed: number;
  newPostsInserted: number;
  candidatesTouched: number;
  instantAlertsSent: number;
  results: SourceIngestSummary[];
}

interface CandidateMention {
  domain: string;
  samplePostUrl: string;
  sampleTitle: string | null;
  foundViaSourceId: string;
  mentionsInBatch: number;
}

async function ingestSingleSource(
  source: DispatchSource,
  subscribedDomains: Set<string>
): Promise<SourceIngestSummary> {
  const supabase = getDispatchSupabaseAdmin();
  const parsed = await fetchAndParseFeed(source.feed_url, source.site_url);

  if (parsed.posts.length === 0) {
    await supabase
      .from('dispatch_sources')
      .update({ last_fetched_at: new Date().toISOString() })
      .eq('id', source.id);

    return {
      sourceId: source.id,
      sourceName: source.name,
      alertMode: source.alert_mode,
      feedUrl: source.feed_url,
      parsedCount: 0,
      insertedCount: 0,
      candidatesTouched: 0,
      instantAlertsSent: 0,
    };
  }

  const guids = parsed.posts.map((p) => p.guid);
  const urls = parsed.posts.map((p) => p.url);

  const [existingByGuidRes, existingByUrlRes] = await Promise.all([
    supabase.from('dispatch_posts').select('guid').in('guid', guids),
    supabase.from('dispatch_posts').select('url').in('url', urls),
  ]);

  if (existingByGuidRes.error) {
    throw new Error(
      `Failed checking existing guids: ${existingByGuidRes.error.message}`
    );
  }
  if (existingByUrlRes.error) {
    throw new Error(
      `Failed checking existing urls: ${existingByUrlRes.error.message}`
    );
  }

  const existingGuids = new Set(existingByGuidRes.data.map((r) => r.guid));
  const existingUrls = new Set(existingByUrlRes.data.map((r) => r.url));

  const seenBatchGuids = new Set<string>();
  const seenBatchUrls = new Set<string>();
  const freshPosts: ParsedFeedPost[] = [];

  for (const post of parsed.posts) {
    if (
      existingGuids.has(post.guid) ||
      existingUrls.has(post.url) ||
      seenBatchGuids.has(post.guid) ||
      seenBatchUrls.has(post.url)
    ) {
      continue;
    }
    seenBatchGuids.add(post.guid);
    seenBatchUrls.add(post.url);
    freshPosts.push(post);
  }

  let insertedPosts: DispatchPost[] = [];

  if (freshPosts.length > 0) {
    const rowsToInsert: DispatchPostInsert[] = freshPosts.map((post) => ({
      source_id: source.id,
      guid: post.guid,
      title: post.title,
      url: post.url,
      author: post.author,
      published_at: post.published_at,
      summary: post.summary,
      content_html: post.content_html,
      outbound_links: post.outbound_links,
      is_emailed: false,
      is_starred: false,
    }));

    const { data: insertedRows, error: insertError } = await supabase
      .from('dispatch_posts')
      .insert(rowsToInsert)
      .select('*');

    if (insertError) {
      throw new Error(`Failed inserting dispatch_posts: ${insertError.message}`);
    }

    insertedPosts = insertedRows ?? [];
  }

  // Aggregate Discovery Radar candidate domains from newly inserted posts only
  const candidateMap = new Map<string, CandidateMention>();

  for (const post of freshPosts) {
    const domainsInPost = new Set<string>();

    for (const link of post.outbound_links) {
      if (subscribedDomains.has(link.domain)) continue;
      if (domainsInPost.has(link.domain)) continue;
      domainsInPost.add(link.domain);

      const existing = candidateMap.get(link.domain);
      if (existing) {
        existing.mentionsInBatch += 1;
      } else {
        candidateMap.set(link.domain, {
          domain: link.domain,
          samplePostUrl: link.url,
          sampleTitle: link.anchor_text || post.title,
          foundViaSourceId: source.id,
          mentionsInBatch: 1,
        });
      }
    }
  }

  let candidatesTouched = 0;
  const newlyDiscoveredDomains = new Set<string>();
  const candidateDomains = Array.from(candidateMap.keys());

  if (candidateDomains.length > 0) {
    const { data: existingCandidates, error: fetchCandidatesError } =
      await supabase
        .from('dispatch_candidates')
        .select('id, domain, mention_count')
        .in('domain', candidateDomains);

    if (fetchCandidatesError) {
      throw new Error(
        `Failed querying dispatch_candidates: ${fetchCandidatesError.message}`
      );
    }

    const existingByDomain = new Map(
      (existingCandidates ?? []).map((c) => [c.domain, c])
    );

    const nowIso = new Date().toISOString();
    const newCandidates = [];

    for (const mention of candidateMap.values()) {
      const existing = existingByDomain.get(mention.domain);
      if (existing) {
        const { error: updateErr } = await supabase
          .from('dispatch_candidates')
          .update({
            mention_count: existing.mention_count + mention.mentionsInBatch,
            sample_post_url: mention.samplePostUrl,
            sample_title: mention.sampleTitle,
            found_via_source_id: mention.foundViaSourceId,
            last_seen_at: nowIso,
          })
          .eq('id', existing.id);

        if (updateErr) {
          throw new Error(
            `Failed updating candidate ${mention.domain}: ${updateErr.message}`
          );
        }
        candidatesTouched += 1;
      } else {
        newlyDiscoveredDomains.add(mention.domain);
        newCandidates.push({
          domain: mention.domain,
          sample_post_url: mention.samplePostUrl,
          sample_title: mention.sampleTitle,
          found_via_source_id: mention.foundViaSourceId,
          mention_count: mention.mentionsInBatch,
          status: 'pending' as const,
          last_seen_at: nowIso,
        });
      }
    }

    if (newCandidates.length > 0) {
      const { error: insertCandidatesErr } = await supabase
        .from('dispatch_candidates')
        .insert(newCandidates);

      if (insertCandidatesErr) {
        throw new Error(
          `Failed inserting dispatch_candidates: ${insertCandidatesErr.message}`
        );
      }
      candidatesTouched += newCandidates.length;
    }
  }

  let instantAlertsSent = 0;
  const instantAlertErrors: string[] = [];

  if (source.alert_mode === 'instant' && insertedPosts.length > 0) {
    for (const post of insertedPosts) {
      const postNewCandidates: DiscoveryNoteCandidate[] = [];
      const seenDomains = new Set<string>();

      for (const link of post.outbound_links ?? []) {
        if (
          newlyDiscoveredDomains.has(link.domain) &&
          !seenDomains.has(link.domain)
        ) {
          seenDomains.add(link.domain);
          postNewCandidates.push({
            domain: link.domain,
            samplePostUrl: link.url,
            sampleTitle: link.anchor_text ?? null,
          });
        }
      }

      try {
        await sendInstantAlertEmail({
          sourceName: source.name,
          sourceSiteUrl: source.site_url,
          postTitle: post.title,
          postUrl: post.url,
          author: post.author,
          publishedAt: post.published_at,
          summary: post.summary,
          newCandidates: postNewCandidates,
        });

        const { error: markError } = await supabase
          .from('dispatch_posts')
          .update({ is_emailed: true })
          .eq('id', post.id);

        if (markError) {
          instantAlertErrors.push(
            `Sent alert for "${post.title}" but failed to mark is_emailed=true: ${markError.message}`
          );
        } else {
          instantAlertsSent += 1;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        instantAlertErrors.push(
          `Instant alert failed for "${post.title}": ${msg}`
        );
      }
    }
  }

  const { error: touchSourceErr } = await supabase
    .from('dispatch_sources')
    .update({ last_fetched_at: new Date().toISOString() })
    .eq('id', source.id);

  if (touchSourceErr) {
    throw new Error(
      `Failed updating last_fetched_at: ${touchSourceErr.message}`
    );
  }

  return {
    sourceId: source.id,
    sourceName: source.name,
    alertMode: source.alert_mode,
    feedUrl: source.feed_url,
    parsedCount: parsed.posts.length,
    insertedCount: insertedPosts.length,
    candidatesTouched,
    instantAlertsSent,
    ...(instantAlertErrors.length > 0 ? { instantAlertErrors } : {}),
  };
}

/**
 * Ingestion pipeline executed by `scripts/dispatch-ingest.ts` and the
 * scheduled GitHub Actions workflow `.github/workflows/dispatch-ingest.yml`.
 */
export async function runDispatchIngestion(): Promise<IngestRunReport> {
  const startedAt = Date.now();
  const supabase = getDispatchSupabaseAdmin();

  const { data: allSources, error: sourcesError } = await supabase
    .from('dispatch_sources')
    .select('*')
    .order('created_at', { ascending: true });

  if (sourcesError) {
    throw new Error(`Failed to load dispatch_sources: ${sourcesError.message}`);
  }

  const subscribedDomains = new Set<string>();
  for (const src of allSources ?? []) {
    const siteDomain = normalizeDomain(src.site_url);
    if (siteDomain) subscribedDomains.add(siteDomain);
    const feedDomain = normalizeDomain(src.feed_url);
    if (feedDomain) subscribedDomains.add(feedDomain);
  }

  const activeSources = (allSources ?? []).filter((s) => s.is_active);
  const results: SourceIngestSummary[] = [];

  for (const source of activeSources) {
    try {
      const summary = await ingestSingleSource(source, subscribedDomains);
      results.push(summary);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      results.push({
        sourceId: source.id,
        sourceName: source.name,
        alertMode: source.alert_mode,
        feedUrl: source.feed_url,
        parsedCount: 0,
        insertedCount: 0,
        candidatesTouched: 0,
        instantAlertsSent: 0,
        error: message,
      });
    }
  }

  const newPostsInserted = results.reduce((sum, r) => sum + r.insertedCount, 0);
  const candidatesTouched = results.reduce(
    (sum, r) => sum + r.candidatesTouched,
    0
  );
  const instantAlertsSent = results.reduce(
    (sum, r) => sum + r.instantAlertsSent,
    0
  );
  const errors = results.filter(
    (r) => r.error || (r.instantAlertErrors && r.instantAlertErrors.length > 0)
  );

  return {
    ok: errors.length === 0,
    durationMs: Date.now() - startedAt,
    sourcesProcessed: activeSources.length,
    newPostsInserted,
    candidatesTouched,
    instantAlertsSent,
    results,
  };
}
