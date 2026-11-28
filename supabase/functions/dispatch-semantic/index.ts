import { handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';
import {
  createAdminSupabaseClient,
  verifyDispatchAccess,
} from '../_shared/auth.ts';
import {
  fetchAndParseFeed,
  isIgnoredDiscoveryDomain,
  isSameSiteDomain,
  normalizeDomain,
} from '../_shared/feed-parser.ts';

declare const Supabase: {
  ai: {
    Session: new (model: string) => {
      run: (
        input: string,
        options?: { mean_pool?: boolean; normalize?: boolean }
      ) => Promise<number[] | Float32Array>;
    };
  };
};

interface WildcardDirectory {
  name: string;
  feedUrl: string;
  siteUrl: string;
}

/**
 * Curated independent essay, culture, comics, and indie-blog RSS directories
 * scored semantically against the user's starred & VIP editorial taste profile.
 */
const WILDCARD_DIRECTORIES: WildcardDirectory[] = [
  {
    name: 'Bear Blog Discover',
    feedUrl: 'https://bearblog.dev/discover/feed/',
    siteUrl: 'https://bearblog.dev/discover/',
  },
  {
    name: 'ooh.directory',
    feedUrl: 'https://ooh.directory/feeds/recently-added.xml',
    siteUrl: 'https://ooh.directory/',
  },
  {
    name: 'Aeon Essays',
    feedUrl: 'https://aeon.co/feed.rss',
    siteUrl: 'https://aeon.co/',
  },
  {
    name: 'Longreads',
    feedUrl: 'https://longreads.com/feed/',
    siteUrl: 'https://longreads.com/',
  },
  {
    name: 'The Marginalian',
    feedUrl: 'https://www.themarginalian.org/feed/',
    siteUrl: 'https://www.themarginalian.org/',
  },
  {
    name: 'The Comics Journal',
    feedUrl: 'https://www.tcj.com/feed/',
    siteUrl: 'https://www.tcj.com/',
  },
  {
    name: 'The Public Domain Review',
    feedUrl: 'https://publicdomainreview.org/rss.xml',
    siteUrl: 'https://publicdomainreview.org/',
  },
];

const MAX_POSTS_TO_EMBED_PER_RUN = 24;
const MAX_ITEMS_PER_DIRECTORY = 6;
const MAX_CANDIDATES_TO_EMBED = 36;
const MAX_WILDCARDS_PER_RUN = 12;
const MAX_WILDCARDS_PER_DOMAIN = 3;
const MIN_SIMILARITY_THRESHOLD = 0.58;

interface SourceRow {
  id: string;
  name: string;
  site_url: string;
  source_type?: string | null;
}

interface PostEmbeddingRow {
  id: string;
  source_id: string;
  title: string;
  url: string;
  author: string | null;
  summary: string | null;
  is_starred: boolean;
  published_at: string;
  embedding: unknown;
}

interface TastePost {
  id: string;
  title: string;
  sourceName: string;
  vector: number[];
}

interface WildcardCandidate {
  url: string;
  domain: string;
  siteUrl: string;
  title: string;
  author: string | null;
  summary: string | null;
  publishedAt: string;
  directoryName: string;
}

function buildEmbeddingInput(parts: {
  title: string;
  sourceName?: string | null;
  author?: string | null;
  summary?: string | null;
}): string {
  const segments: string[] = [];
  const cleanTitle = parts.title.replace(/\s+/g, ' ').trim();
  if (cleanTitle) segments.push(cleanTitle);

  const meta = [parts.sourceName, parts.author]
    .map((v) => v?.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' — ');
  if (meta) segments.push(meta);

  const cleanSummary = parts.summary?.replace(/\s+/g, ' ').trim();
  if (cleanSummary) segments.push(cleanSummary);

  return segments.join('\n').slice(0, 1200);
}

function parseVector(raw: unknown): number[] | null {
  if (!raw) return null;
  if (Array.isArray(raw)) {
    const nums = raw.map(Number);
    return nums.length === 384 && nums.every(Number.isFinite) ? nums : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return null;
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const nums = parsed.map(Number);
        return nums.length === 384 && nums.every(Number.isFinite) ? nums : null;
      }
    } catch {
      return null;
    }
  }
  return null;
}

function normalizeVector(vec: number[]): number[] {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i += 1) {
    sumSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSq);
  if (!norm || !Number.isFinite(norm)) return vec;
  return vec.map((v) => v / norm);
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (!denom || !Number.isFinite(denom)) return 0;
  return Math.max(0, Math.min(1, dot / denom));
}

function computeCentroid(vectors: number[][]): number[] {
  if (vectors.length === 0) return [];
  const dims = vectors[0].length;
  const sum = new Array<number>(dims).fill(0);
  for (const vec of vectors) {
    for (let i = 0; i < dims; i += 1) {
      sum[i] += vec[i];
    }
  }
  return normalizeVector(sum.map((v) => v / vectors.length));
}

function deriveOriginUrl(rawUrl: string, fallbackDomain: string): string {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.protocol}//${parsed.hostname}/`;
  } catch {
    return `https://${fallbackDomain}/`;
  }
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== 'POST' && req.method !== 'GET') {
    return jsonResponse({ ok: false, error: 'Method not allowed.' }, 405);
  }

  const startedAt = Date.now();

  try {
    const supabase = createAdminSupabaseClient();
    const authFailure = await verifyDispatchAccess(req, supabase);
    if (authFailure) return authFailure;

    let embedOnly = false;
    if (req.method === 'POST') {
      try {
        const body = (await req.json()) as { embedOnly?: boolean };
        embedOnly = Boolean(body?.embedOnly);
      } catch {
        // Empty or non-JSON body is fine
      }
    }

    const session = new Supabase.ai.Session('gte-small');

    const embedText = async (text: string): Promise<number[] | null> => {
      const cleaned = text.trim();
      if (!cleaned) return null;
      const raw = await session.run(cleaned, {
        mean_pool: true,
        normalize: true,
      });
      const vec = Array.from(raw, Number);
      if (vec.length !== 384 || !vec.every(Number.isFinite)) {
        return null;
      }
      return normalizeVector(vec);
    };

    // Load VIP sources for metadata & domain exclusion
    const { data: sourcesData, error: sourcesError } = await supabase
      .from('dispatch_sources')
      .select('id, name, site_url, source_type');

    if (sourcesError) {
      return jsonResponse(
        { ok: false, error: `Failed loading sources: ${sourcesError.message}` },
        500
      );
    }

    const sources = (sourcesData ?? []) as SourceRow[];
    const sourceById = new Map(sources.map((s) => [s.id, s]));
    const subscribedDomains = new Set<string>();
    for (const s of sources) {
      const dom = normalizeDomain(s.site_url);
      if (dom) subscribedDomains.add(dom);
    }

    // ------------------------------------------------------------------------
    // Step A: Embed un-embedded dispatch_posts (starred first, then newest)
    // ------------------------------------------------------------------------
    const { data: unembeddedStarred, error: starredErr } = await supabase
      .from('dispatch_posts')
      .select('id, source_id, title, url, author, summary, is_starred, published_at')
      .eq('is_starred', true)
      .is('embedding', null)
      .order('published_at', { ascending: false })
      .limit(15);

    if (starredErr) {
      return jsonResponse(
        {
          ok: false,
          error: `Failed querying un-embedded starred posts (have you run the V2.0 SQL migration?): ${starredErr.message}`,
        },
        500
      );
    }

    const toEmbed: Array<Omit<PostEmbeddingRow, 'embedding'>> = [
      ...((unembeddedStarred ?? []) as Array<Omit<PostEmbeddingRow, 'embedding'>>),
    ];

    const remainingSlots = MAX_POSTS_TO_EMBED_PER_RUN - toEmbed.length;
    if (remainingSlots > 0) {
      const { data: unembeddedRecent } = await supabase
        .from('dispatch_posts')
        .select('id, source_id, title, url, author, summary, is_starred, published_at')
        .is('embedding', null)
        .order('published_at', { ascending: false })
        .limit(remainingSlots + 10);

      const alreadyQueued = new Set(toEmbed.map((p) => p.id));
      for (const row of (unembeddedRecent ?? []) as Array<
        Omit<PostEmbeddingRow, 'embedding'>
      >) {
        if (alreadyQueued.has(row.id)) continue;
        toEmbed.push(row);
        alreadyQueued.add(row.id);
        if (toEmbed.length >= MAX_POSTS_TO_EMBED_PER_RUN) break;
      }
    }

    let postsEmbedded = 0;
    for (const post of toEmbed) {
      const source = sourceById.get(post.source_id);
      const text = buildEmbeddingInput({
        title: post.title,
        sourceName: source?.name ?? null,
        author: post.author,
        summary: post.summary,
      });
      if (!text) continue;

      try {
        const vector = await embedText(text);
        if (!vector) continue;

        const { error: updateErr } = await supabase
          .from('dispatch_posts')
          .update({ embedding: JSON.stringify(vector) })
          .eq('id', post.id);

        if (!updateErr) {
          postsEmbedded += 1;
        }
      } catch {
        // Continue embedding remaining posts if one fails
      }
    }

    if (embedOnly) {
      return jsonResponse({
        ok: true,
        postsEmbedded,
        tasteProfileSize: 0,
        tasteSourceMode: 'embed_only',
        directoriesScanned: 0,
        candidatesScored: 0,
        wildcardsUpserted: 0,
        durationMs: Date.now() - startedAt,
      });
    }

    // ------------------------------------------------------------------------
    // Step B: Build Taste Profile from starred posts (fallback to recent essays)
    // ------------------------------------------------------------------------
    const { data: embeddedStarredRows } = await supabase
      .from('dispatch_posts')
      .select('id, source_id, title, url, author, summary, is_starred, published_at, embedding')
      .eq('is_starred', true)
      .not('embedding', 'is', null)
      .order('published_at', { ascending: false })
      .limit(25);

    const tastePosts: TastePost[] = [];
    const tastePostIds = new Set<string>();

    for (const row of (embeddedStarredRows ?? []) as PostEmbeddingRow[]) {
      const vec = parseVector(row.embedding);
      if (!vec) continue;
      tastePosts.push({
        id: row.id,
        title: row.title,
        sourceName: sourceById.get(row.source_id)?.name ?? 'VIP Source',
        vector: vec,
      });
      tastePostIds.add(row.id);
    }

    let tasteSourceMode: 'starred' | 'blended' | 'recent_essays' = 'starred';

    if (tastePosts.length < 3) {
      tasteSourceMode = tastePosts.length > 0 ? 'blended' : 'recent_essays';
      const { data: embeddedRecentRows } = await supabase
        .from('dispatch_posts')
        .select('id, source_id, title, url, author, summary, is_starred, published_at, embedding')
        .not('embedding', 'is', null)
        .order('published_at', { ascending: false })
        .limit(30);

      const recentEssays = ((embeddedRecentRows ?? []) as PostEmbeddingRow[])
        .filter((row) => !tastePostIds.has(row.id))
        .sort((a, b) => {
          const srcA = sourceById.get(a.source_id);
          const srcB = sourceById.get(b.source_id);
          const isSocialA = srcA?.source_type === 'social' ? 1 : 0;
          const isSocialB = srcB?.source_type === 'social' ? 1 : 0;
          if (isSocialA !== isSocialB) return isSocialA - isSocialB;
          const isPriorityA = /graphicontent|world that'?s coming/i.test(
            srcA?.name ?? ''
          )
            ? 0
            : 1;
          const isPriorityB = /graphicontent|world that'?s coming/i.test(
            srcB?.name ?? ''
          )
            ? 0
            : 1;
          return isPriorityA - isPriorityB;
        });

      for (const row of recentEssays) {
        if (tastePosts.length >= 10) break;
        const vec = parseVector(row.embedding);
        if (!vec) continue;
        tastePosts.push({
          id: row.id,
          title: row.title,
          sourceName: sourceById.get(row.source_id)?.name ?? 'VIP Source',
          vector: vec,
        });
        tastePostIds.add(row.id);
      }
    }

    if (tastePosts.length === 0) {
      return jsonResponse({
        ok: true,
        postsEmbedded,
        tasteProfileSize: 0,
        tasteSourceMode: 'empty',
        directoriesScanned: 0,
        candidatesScored: 0,
        wildcardsUpserted: 0,
        note: 'No embedded posts available yet. Sync feeds or star a few essays and run again.',
        durationMs: Date.now() - startedAt,
      });
    }

    const tasteCentroid = computeCentroid(tastePosts.map((p) => p.vector));

    // ------------------------------------------------------------------------
    // Step C: Fetch curated indie RSS directories in parallel
    // ------------------------------------------------------------------------
    const [{ data: existingWildcardRows }, { data: existingPostUrlRows }] =
      await Promise.all([
        supabase.from('dispatch_wildcards').select('url, status'),
        supabase
          .from('dispatch_posts')
          .select('url')
          .order('published_at', { ascending: false })
          .limit(300),
      ]);

    const blockedWildcardUrls = new Set<string>();
    for (const row of (existingWildcardRows ?? []) as Array<{
      url: string;
      status: string;
    }>) {
      if (row.status === 'dismissed' || row.status === 'saved') {
        blockedWildcardUrls.add(row.url);
      }
    }

    const existingPostUrls = new Set<string>(
      ((existingPostUrlRows ?? []) as Array<{ url: string }>).map((r) => r.url)
    );

    const directoryResults = await Promise.allSettled(
      WILDCARD_DIRECTORIES.map(async (dir) => {
        const parsed = await fetchAndParseFeed(dir.feedUrl, dir.siteUrl, {
          sourceType: 'blog',
        });
        return { dir, posts: parsed.posts.slice(0, MAX_ITEMS_PER_DIRECTORY) };
      })
    );

    const bucketsByDirectory: WildcardCandidate[][] = [];
    const seenCandidateUrls = new Set<string>();
    let directoriesScanned = 0;

    for (const result of directoryResults) {
      if (result.status !== 'fulfilled') continue;
      directoriesScanned += 1;
      const { dir, posts: dirPosts } = result.value;
      const bucket: WildcardCandidate[] = [];

      for (const item of dirPosts) {
        const cleanUrl = item.url?.trim();
        if (!cleanUrl) continue;
        if (
          seenCandidateUrls.has(cleanUrl) ||
          blockedWildcardUrls.has(cleanUrl) ||
          existingPostUrls.has(cleanUrl)
        ) {
          continue;
        }

        const domain = normalizeDomain(cleanUrl);
        if (!domain || isIgnoredDiscoveryDomain(domain)) continue;

        let alreadySubscribed = false;
        for (const subDomain of subscribedDomains) {
          if (isSameSiteDomain(domain, subDomain)) {
            alreadySubscribed = true;
            break;
          }
        }
        if (alreadySubscribed) continue;

        seenCandidateUrls.add(cleanUrl);
        bucket.push({
          url: cleanUrl,
          domain,
          siteUrl: deriveOriginUrl(cleanUrl, domain),
          title: item.title || domain,
          author: item.author ?? null,
          summary: item.summary ?? null,
          publishedAt: item.published_at || new Date().toISOString(),
          directoryName: dir.name,
        });
      }

      if (bucket.length > 0) {
        bucketsByDirectory.push(bucket);
      }
    }

    // Round-robin across directories so every indie directory gets scored fairly
    const selectedCandidates: WildcardCandidate[] = [];
    let round = 0;
    while (selectedCandidates.length < MAX_CANDIDATES_TO_EMBED) {
      let addedInRound = false;
      for (const bucket of bucketsByDirectory) {
        if (round < bucket.length) {
          selectedCandidates.push(bucket[round]);
          addedInRound = true;
          if (selectedCandidates.length >= MAX_CANDIDATES_TO_EMBED) break;
        }
      }
      if (!addedInRound) break;
      round += 1;
    }

    // ------------------------------------------------------------------------
    // Step D: Embed & score each candidate against Taste Profile
    // ------------------------------------------------------------------------
    interface ScoredWildcard {
      candidate: WildcardCandidate;
      score: number;
      matchedPost: TastePost;
    }

    const scored: ScoredWildcard[] = [];
    for (const candidate of selectedCandidates) {
      const text = buildEmbeddingInput({
        title: candidate.title,
        sourceName: candidate.directoryName,
        author: candidate.author,
        summary: candidate.summary,
      });
      if (!text) continue;

      try {
        const vector = await embedText(text);
        if (!vector) continue;

        const centroidSim = cosineSimilarity(vector, tasteCentroid);
        let bestPost = tastePosts[0];
        let bestPostSim = -1;

        for (const tp of tastePosts) {
          const sim = cosineSimilarity(vector, tp.vector);
          if (sim > bestPostSim) {
            bestPostSim = sim;
            bestPost = tp;
          }
        }

        // Balanced score rewarding both overall taste alignment & specific essay resonance
        const blendedScore = Math.max(
          0,
          Math.min(1, centroidSim * 0.55 + Math.max(0, bestPostSim) * 0.45)
        );

        scored.push({
          candidate,
          score: blendedScore,
          matchedPost: bestPost,
        });
      } catch {
        // Skip candidate if embedding fails
      }
    }

    scored.sort((a, b) => b.score - a.score);

    const aboveThreshold = scored.filter(
      (item) => item.score >= MIN_SIMILARITY_THRESHOLD
    );
    const pool = aboveThreshold.length >= 4 ? aboveThreshold : scored.slice(0, 8);

    const chosen: ScoredWildcard[] = [];
    const perDomainCount = new Map<string, number>();

    for (const item of pool) {
      if (chosen.length >= MAX_WILDCARDS_PER_RUN) break;
      const count = perDomainCount.get(item.candidate.domain) ?? 0;
      if (count >= MAX_WILDCARDS_PER_DOMAIN) continue;
      perDomainCount.set(item.candidate.domain, count + 1);
      chosen.push(item);
    }

    let wildcardsUpserted = 0;
    if (chosen.length > 0) {
      const nowIso = new Date().toISOString();
      const upsertRows = chosen.map(({ candidate, score, matchedPost }) => ({
        url: candidate.url,
        domain: candidate.domain,
        site_url: candidate.siteUrl,
        title: candidate.title,
        author: candidate.author,
        summary: candidate.summary,
        published_at: candidate.publishedAt,
        directory_name: candidate.directoryName,
        similarity_score: Number(score.toFixed(4)),
        matched_post_id: matchedPost.id,
        matched_post_title: matchedPost.title,
        matched_source_name: matchedPost.sourceName,
        status: 'pending',
        discovered_at: nowIso,
      }));

      const { error: upsertErr } = await supabase
        .from('dispatch_wildcards')
        .upsert(upsertRows, { onConflict: 'url' });

      if (upsertErr) {
        return jsonResponse(
          {
            ok: false,
            error: `Failed saving semantic wildcards: ${upsertErr.message}`,
          },
          500
        );
      }

      wildcardsUpserted = upsertRows.length;
    }

    return jsonResponse({
      ok: true,
      postsEmbedded,
      tasteProfileSize: tastePosts.length,
      tasteSourceMode,
      directoriesScanned,
      candidatesScored: scored.length,
      wildcardsUpserted,
      durationMs: Date.now() - startedAt,
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Unexpected error inside dispatch-semantic.';
    return jsonResponse({ ok: false, error: message }, 500);
  }
});
