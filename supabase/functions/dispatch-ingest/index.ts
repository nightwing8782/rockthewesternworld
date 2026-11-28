import {
  createAdminSupabaseClient,
  verifyDispatchAccess,
} from '../_shared/auth.ts';
import { handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';
import {
  sendInstantAlertEmail,
  type DiscoveryNoteCandidate,
} from '../_shared/email.ts';
import {
  crawlSourceBlogroll,
  discoverFeedFromUrl,
  fetchAndParseFeed,
  isSameSiteDomain,
  normalizeDomain,
  type DispatchOutboundLink,
  type ParsedFeedPost,
} from '../_shared/feed-parser.ts';

const BLOGROLL_RESCAN_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

interface DispatchSourceRow {
  id: string;
  name: string;
  site_url: string;
  feed_url: string;
  alert_mode: 'instant' | 'daily_digest';
  is_active: boolean;
  capture_method?: 'rss' | 'email' | 'clip';
  source_type?: 'blog' | 'newsletter' | 'social';
  last_fetched_at: string | null;
  blogroll_scanned_at?: string | null;
  created_at: string;
}

interface DispatchPostRow {
  id: string;
  source_id: string;
  guid: string;
  title: string;
  url: string;
  author: string | null;
  published_at: string;
  summary: string | null;
  content_html: string | null;
  outbound_links: DispatchOutboundLink[];
  is_emailed: boolean;
  is_starred: boolean;
}

interface CandidateMention {
  domain: string;
  samplePostUrl: string;
  sampleTitle: string | null;
  foundViaSourceId: string;
  mentionsInBatch: number;
  fromBlogrollOnly: boolean;
}

async function parseRequestOptions(req: Request): Promise<{
  forceBlogrollScan: boolean;
  discoverUrl: string | null;
}> {
  const url = new URL(req.url);
  const qScan = url.searchParams.get('scanBlogrolls')?.toLowerCase();
  const qDiscover = url.searchParams.get('discoverUrl')?.trim() || null;

  let forceBlogrollScan = qScan === 'true' || qScan === '1';
  let discoverUrl = qDiscover;

  if (req.method === 'POST') {
    try {
      const body = await req.clone().json();
      if (body) {
        if (body.scanBlogrolls === true || body.scan_blogrolls === true) {
          forceBlogrollScan = true;
        }
        if (typeof body.discoverUrl === 'string' && body.discoverUrl.trim()) {
          discoverUrl = body.discoverUrl.trim();
        }
      }
    } catch {
      // Optional JSON body
    }
  }
  return { forceBlogrollScan, discoverUrl };
}

function shouldScanBlogroll(
  source: DispatchSourceRow,
  forceBlogrollScan: boolean
): boolean {
  if (source.source_type === 'social') return false;
  if (forceBlogrollScan) return true;
  if (!source.blogroll_scanned_at) return true;
  const lastMs = Date.parse(source.blogroll_scanned_at);
  if (Number.isNaN(lastMs)) return true;
  return Date.now() - lastMs >= BLOGROLL_RESCAN_INTERVAL_MS;
}

function isAlreadySubscribed(
  domain: string,
  subscribedDomains: Set<string>
): boolean {
  for (const sub of subscribedDomains) {
    if (isSameSiteDomain(domain, sub)) return true;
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

    const { forceBlogrollScan, discoverUrl } = await parseRequestOptions(req);

    // Fast server-side RSS/Atom discovery mode (used by Safari Quick-Add & VIP Sources)
    if (discoverUrl) {
      const discovered = await discoverFeedFromUrl(discoverUrl);
      return jsonResponse({
        ok: true,
        mode: 'discover',
        durationMs: Date.now() - startedAt,
        ...discovered,
      });
    }

    const { data: allSourcesData, error: sourcesError } = await supabase
      .from('dispatch_sources')
      .select('*')
      .order('created_at', { ascending: true });

    if (sourcesError) {
      return jsonResponse(
        {
          ok: false,
          error: `Failed to load dispatch_sources: ${sourcesError.message}`,
        },
        500
      );
    }

    const allSources = (allSourcesData ?? []) as DispatchSourceRow[];
    const subscribedDomains = new Set<string>();
    for (const src of allSources) {
      const siteDomain = normalizeDomain(src.site_url);
      if (siteDomain) subscribedDomains.add(siteDomain);
      const feedDomain = normalizeDomain(src.feed_url);
      if (feedDomain) subscribedDomains.add(feedDomain);
    }

    const activeSources = allSources.filter(
      (s) =>
        s.is_active &&
        (s.capture_method ?? 'rss') === 'rss' &&
        /^https?:\/\//i.test(s.feed_url)
    );
    const results = [];

    for (const source of activeSources) {
      try {
        const parsed = await fetchAndParseFeed(
          source.feed_url,
          source.site_url,
          { sourceType: source.source_type }
        );

        let insertedPosts: DispatchPostRow[] = [];
        const freshPosts: ParsedFeedPost[] = [];

        if (parsed.posts.length > 0) {
          const guids = parsed.posts.map((p) => p.guid);
          const urls = parsed.posts.map((p) => p.url);

          const [existingByGuidRes, existingByUrlRes] = await Promise.all([
            supabase
              .from('dispatch_posts')
              .select('id, guid, url, content_html, summary')
              .in('guid', guids),
            supabase
              .from('dispatch_posts')
              .select('id, guid, url, content_html, summary')
              .in('url', urls),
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

          type ExistingPostStub = {
            id: string;
            guid: string;
            url: string;
            content_html: string | null;
            summary: string | null;
          };

          const existingByGuid = new Map<string, ExistingPostStub>();
          const existingByUrl = new Map<string, ExistingPostStub>();
          for (const row of [
            ...((existingByGuidRes.data ?? []) as ExistingPostStub[]),
            ...((existingByUrlRes.data ?? []) as ExistingPostStub[]),
          ]) {
            existingByGuid.set(row.guid, row);
            existingByUrl.set(row.url, row);
          }

          const seenBatchGuids = new Set<string>();
          const seenBatchUrls = new Set<string>();
          const placeholderRe = /\[contains quote post or other embedded content\]/i;

          for (const post of parsed.posts) {
            const existingRow =
              existingByGuid.get(post.guid) ?? existingByUrl.get(post.url);
            if (existingRow) {
              // Auto-heal older Bluesky RSS rows that had placeholder text once AppView resolves real embeds
              const hadPlaceholder =
                placeholderRe.test(existingRow.content_html ?? '') ||
                placeholderRe.test(existingRow.summary ?? '');
              const nowResolved =
                Boolean(post.content_html) &&
                !placeholderRe.test(post.content_html ?? '');
              if (hadPlaceholder && nowResolved) {
                await supabase
                  .from('dispatch_posts')
                  .update({
                    title: post.title,
                    author: post.author,
                    summary: post.summary,
                    content_html: post.content_html,
                    outbound_links: post.outbound_links,
                  })
                  .eq('id', existingRow.id);
              }
              continue;
            }
            if (seenBatchGuids.has(post.guid) || seenBatchUrls.has(post.url)) {
              continue;
            }
            seenBatchGuids.add(post.guid);
            seenBatchUrls.add(post.url);
            freshPosts.push(post);
          }

          if (freshPosts.length > 0) {
            const rowsToInsert = freshPosts.map((post) => ({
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
              throw new Error(
                `Failed inserting dispatch_posts: ${insertError.message}`
              );
            }

            insertedPosts = (insertedRows ?? []) as DispatchPostRow[];
          }
        }

        // 1. Aggregate Discovery Radar candidates from newly inserted posts
        const candidateMap = new Map<string, CandidateMention>();
        for (const post of freshPosts) {
          const domainsInPost = new Set<string>();
          for (const link of post.outbound_links) {
            if (isAlreadySubscribed(link.domain, subscribedDomains)) continue;
            if (domainsInPost.has(link.domain)) continue;
            domainsInPost.add(link.domain);

            const existing = candidateMap.get(link.domain);
            if (existing) {
              existing.mentionsInBatch += 1;
              existing.fromBlogrollOnly = false;
            } else {
              candidateMap.set(link.domain, {
                domain: link.domain,
                samplePostUrl: link.url,
                sampleTitle: link.context || link.anchor_text || post.title,
                foundViaSourceId: source.id,
                mentionsInBatch: 1,
                fromBlogrollOnly: false,
              });
            }
          }
        }

        // 2. V1.1 Homepage Blogroll Crawler (runs on initial add, weekly, or explicit scanBlogrolls=true)
        let blogrollScanned = false;
        let blogrollPagesScanned = 0;
        let blogrollLinksFound = 0;

        if (shouldScanBlogroll(source, forceBlogrollScan)) {
          const crawl = await crawlSourceBlogroll(source.site_url);
          blogrollScanned = true;
          blogrollPagesScanned = crawl.pagesScanned.length;
          blogrollLinksFound = crawl.links.length;

          for (const link of crawl.links) {
            if (isAlreadySubscribed(link.domain, subscribedDomains)) continue;
            if (candidateMap.has(link.domain)) continue;

            candidateMap.set(link.domain, {
              domain: link.domain,
              samplePostUrl: link.url,
              sampleTitle:
                link.anchor_text || `Blogroll recommendation via ${source.name}`,
              foundViaSourceId: source.id,
              mentionsInBatch: 1,
              fromBlogrollOnly: true,
            });
          }
        }

        let candidatesTouched = 0;
        let blogrollCandidatesAdded = 0;
        const newlyDiscoveredDomains = new Set<string>();
        const candidateDomains = Array.from(candidateMap.keys());

        if (candidateDomains.length > 0) {
          const { data: existingCandidates, error: fetchCandidatesErr } =
            await supabase
              .from('dispatch_candidates')
              .select('id, domain, mention_count, status')
              .in('domain', candidateDomains);

          if (fetchCandidatesErr) {
            throw new Error(
              `Failed querying dispatch_candidates: ${fetchCandidatesErr.message}`
            );
          }

          const existingByDomain = new Map(
            (existingCandidates ?? []).map(
              (c: {
                id: string;
                domain: string;
                mention_count: number;
                status: string;
              }) => [c.domain, c]
            )
          );

          const nowIso = new Date().toISOString();
          const newCandidates = [];

          for (const mention of candidateMap.values()) {
            const existing = existingByDomain.get(mention.domain);
            if (existing) {
              // Do not inflate mention_count on repeat blogroll scans of already-known domains
              if (mention.fromBlogrollOnly) {
                continue;
              }
              const { error: updateErr } = await supabase
                .from('dispatch_candidates')
                .update({
                  mention_count:
                    existing.mention_count + mention.mentionsInBatch,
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
              if (mention.fromBlogrollOnly) {
                blogrollCandidatesAdded += 1;
              }
              newCandidates.push({
                domain: mention.domain,
                sample_post_url: mention.samplePostUrl,
                sample_title: mention.sampleTitle,
                found_via_source_id: mention.foundViaSourceId,
                mention_count: mention.mentionsInBatch,
                status: 'pending',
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

        // Send instant Resend alerts for `alert_mode = 'instant'` sources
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

              const { error: markErr } = await supabase
                .from('dispatch_posts')
                .update({ is_emailed: true })
                .eq('id', post.id);

              if (markErr) {
                instantAlertErrors.push(
                  `Sent alert for "${post.title}" but failed marking is_emailed=true: ${markErr.message}`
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

        const nowIso = new Date().toISOString();
        const sourceUpdate: Record<string, string> = {
          last_fetched_at: nowIso,
        };
        if (blogrollScanned && 'blogroll_scanned_at' in source) {
          sourceUpdate.blogroll_scanned_at = nowIso;
        }

        const { error: touchErr } = await supabase
          .from('dispatch_sources')
          .update(sourceUpdate)
          .eq('id', source.id);

        if (touchErr) {
          throw new Error(
            `Failed updating dispatch_sources timestamps: ${touchErr.message}`
          );
        }

        results.push({
          sourceId: source.id,
          sourceName: source.name,
          alertMode: source.alert_mode,
          feedUrl: source.feed_url,
          parsedCount: parsed.posts.length,
          insertedCount: insertedPosts.length,
          candidatesTouched,
          blogrollScanned,
          blogrollPagesScanned,
          blogrollLinksFound,
          blogrollCandidatesAdded,
          instantAlertsSent,
          ...(instantAlertErrors.length > 0 ? { instantAlertErrors } : {}),
        });
      } catch (err) {
        results.push({
          sourceId: source.id,
          sourceName: source.name,
          alertMode: source.alert_mode,
          feedUrl: source.feed_url,
          parsedCount: 0,
          insertedCount: 0,
          candidatesTouched: 0,
          blogrollScanned: false,
          blogrollPagesScanned: 0,
          blogrollLinksFound: 0,
          blogrollCandidatesAdded: 0,
          instantAlertsSent: 0,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    const newPostsInserted = results.reduce(
      (sum, r) => sum + r.insertedCount,
      0
    );
    const candidatesTouched = results.reduce(
      (sum, r) => sum + r.candidatesTouched,
      0
    );
    const blogrollCandidatesAdded = results.reduce(
      (sum, r) => sum + r.blogrollCandidatesAdded,
      0
    );
    const instantAlertsSent = results.reduce(
      (sum, r) => sum + r.instantAlertsSent,
      0
    );
    const hasErrors = results.some(
      (r) =>
        'error' in r ||
        ('instantAlertErrors' in r &&
          Array.isArray(r.instantAlertErrors) &&
          r.instantAlertErrors.length > 0)
    );

    return jsonResponse({
      ok: !hasErrors,
      durationMs: Date.now() - startedAt,
      sourcesProcessed: activeSources.length,
      newPostsInserted,
      candidatesTouched,
      blogrollCandidatesAdded,
      instantAlertsSent,
      results,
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
