import { handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';
import {
  createAdminSupabaseClient,
  verifyDispatchAccess,
} from '../_shared/auth.ts';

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
}

/**
 * Curated independent essay, culture, comics, and indie-blog RSS directories
 * scored semantically against the user's starred & VIP editorial taste profile.
 */
const WILDCARD_DIRECTORIES: WildcardDirectory[] = [
  {
    name: 'Bear Blog Discover',
    feedUrl: 'https://bearblog.dev/discover/feed/',
  },
  {
    name: 'ooh.directory',
    feedUrl: 'https://ooh.directory/feeds/recently-added.xml',
  },
  {
    name: 'Aeon Essays',
    feedUrl: 'https://aeon.co/feed.rss',
  },
  {
    name: 'Longreads',
    feedUrl: 'https://longreads.com/feed/',
  },
  {
    name: 'The Marginalian',
    feedUrl: 'https://www.themarginalian.org/feed/',
  },
  {
    name: 'The Comics Journal',
    feedUrl: 'https://www.tcj.com/feed/',
  },
  {
    name: 'The Public Domain Review',
    feedUrl: 'https://publicdomainreview.org/rss.xml',
  },
];

const USER_AGENT =
  'RockTheWesternWorldDispatch/1.0 (+https://rockthewesternworld.com)';
const DIRECTORY_FETCH_TIMEOUT_MS = 7_000;
const MAX_FEED_BYTES = 420_000;
// Concise ~55-token input keeps gte-small self-attention ~10x faster inside Edge Runtime CPU limits
const MAX_EMBED_CHARS = 280;
const MAX_ITEMS_PER_DIRECTORY = 4;
const MAX_CANDIDATES_RETURNED = 12;
const MAX_SCORE_BATCH_SIZE = 4;
const MIN_SIMILARITY_THRESHOLD = 0.52;

const IGNORED_DOMAINS = new Set([
  'twitter.com',
  'x.com',
  'facebook.com',
  'instagram.com',
  'threads.net',
  'bsky.app',
  'linkedin.com',
  'reddit.com',
  'youtube.com',
  'youtu.be',
  'vimeo.com',
  'tiktok.com',
  'amazon.com',
  'google.com',
  'wikipedia.org',
  'apple.com',
  'spotify.com',
  'github.com',
]);

type SemanticMode = 'auto' | 'embed' | 'fetch_candidates' | 'score_batch';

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

// Cache the native Supabase Edge Runtime embedding session across warm invocations
let cachedAiSession: {
  run: (
    input: string,
    options?: { mean_pool?: boolean; normalize?: boolean }
  ) => Promise<number[] | Float32Array>;
} | null = null;

function getEmbeddingSession() {
  if (cachedAiSession) return cachedAiSession;
  if (typeof Supabase === 'undefined' || !Supabase?.ai?.Session) {
    throw new Error(
      'Supabase.ai.Session is unavailable in this Edge Runtime.'
    );
  }
  cachedAiSession = new Supabase.ai.Session('gte-small');
  return cachedAiSession;
}

function normalizeDomain(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

function cleanTrackingUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const trackingParams = [
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'utm_term',
      'utm_content',
    ];
    for (const key of trackingParams) {
      parsed.searchParams.delete(key);
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

function isSameSiteDomain(domainA: string, domainB: string): boolean {
  if (domainA === domainB) return true;
  return domainA.endsWith(`.${domainB}`) || domainB.endsWith(`.${domainA}`);
}

function isIgnoredDomain(domain: string): boolean {
  for (const blocked of IGNORED_DOMAINS) {
    if (domain === blocked || domain.endsWith(`.${blocked}`)) return true;
  }
  return false;
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&rsquo;/gi, '’')
    .replace(/&lsquo;/gi, '‘')
    .replace(/&rdquo;/gi, '”')
    .replace(/&ldquo;/gi, '“');
}

function stripHtmlFast(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const decoded = decodeXmlEntities(raw);
  const text = decoded
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return null;
  return text.length > 320 ? `${text.slice(0, 317).trimEnd()}…` : text;
}

function extractTagContent(block: string, tagNames: string[]): string | null {
  for (const tag of tagNames) {
    const escaped = tag.replace(':', '\\:');
    const match = block.match(
      new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i')
    );
    if (match?.[1]?.trim()) {
      return match[1].trim();
    }
  }
  return null;
}

function extractEntryLink(block: string, isAtom: boolean): string | null {
  if (isAtom) {
    const altMatch =
      block.match(
        /<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*\/?>/i
      ) ||
      block.match(
        /<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["']alternate["'][^>]*\/?>/i
      ) ||
      block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
    if (altMatch?.[1]) {
      return decodeXmlEntities(altMatch[1].trim());
    }
  }

  const rssLink = extractTagContent(block, ['link']);
  if (rssLink) {
    return decodeXmlEntities(rssLink).trim();
  }

  const fallbackHref = block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  return fallbackHref?.[1] ? decodeXmlEntities(fallbackHref[1].trim()) : null;
}

function deriveOriginUrl(rawUrl: string, fallbackDomain: string): string {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.protocol}//${parsed.hostname}/`;
  } catch {
    return `https://${fallbackDomain}/`;
  }
}

function parseFirstFeedItemsFast(
  xml: string,
  dir: WildcardDirectory,
  limit: number
): WildcardCandidate[] {
  const results: WildcardCandidate[] = [];
  const hasItems = /<item[\s>]/i.test(xml);
  const isAtom = !hasItems && /<entry[\s>]/i.test(xml);
  const blockRegex = isAtom
    ? /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi
    : /<item\b[^>]*>([\s\S]*?)<\/item>/gi;

  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(xml)) !== null) {
    if (results.length >= limit) break;
    const block = match[1];
    const rawUrl = extractEntryLink(block, isAtom);
    if (!rawUrl) continue;

    const url = cleanTrackingUrl(rawUrl);
    const domain = normalizeDomain(url);
    if (!domain || isIgnoredDomain(domain)) continue;

    const rawTitle = extractTagContent(block, ['title']);
    const title = (rawTitle ? stripHtmlFast(rawTitle) : null) || domain;

    const rawAuthorBlock = extractTagContent(block, [
      'dc:creator',
      'author',
      'creator',
    ]);
    const rawAuthorName = rawAuthorBlock
      ? extractTagContent(rawAuthorBlock, ['name']) ?? rawAuthorBlock
      : null;
    const author = rawAuthorName ? stripHtmlFast(rawAuthorName) : null;

    const rawSummary =
      extractTagContent(block, ['description', 'summary']) ??
      extractTagContent(block, ['content:encoded', 'content'])?.slice(0, 1400);
    const summary = stripHtmlFast(rawSummary);

    const rawDate = extractTagContent(block, [
      'pubDate',
      'published',
      'updated',
      'dc:date',
    ]);
    const parsedDate = rawDate ? new Date(decodeXmlEntities(rawDate)) : null;
    const publishedAt =
      parsedDate && !Number.isNaN(parsedDate.getTime())
        ? parsedDate.toISOString()
        : new Date().toISOString();

    results.push({
      url,
      domain,
      siteUrl: deriveOriginUrl(url, domain),
      title,
      author,
      summary,
      publishedAt,
      directoryName: dir.name,
    });
  }

  return results;
}

async function readResponsePrefix(
  res: Response,
  maxBytes: number
): Promise<string> {
  if (!res.body) {
    const full = await res.text();
    return full.slice(0, maxBytes);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let totalBytes = 0;
  let output = '';

  try {
    while (totalBytes < maxBytes) {
      const { value, done } = await reader.read();
      if (done || !value) break;
      totalBytes += value.byteLength;
      output += decoder.decode(value, { stream: true });
      if (totalBytes >= maxBytes) {
        await reader.cancel().catch(() => {});
        break;
      }
    }
    output += decoder.decode();
  } finally {
    reader.releaseLock();
  }

  return output;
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

  return segments.join('. ').slice(0, MAX_EMBED_CHARS);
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

async function fetchDirectoryItemsLightweight(
  dir: WildcardDirectory
): Promise<WildcardCandidate[]> {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    DIRECTORY_FETCH_TIMEOUT_MS
  );

  try {
    const res = await fetch(dir.feedUrl, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept:
          'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
      redirect: 'follow',
      signal: controller.signal,
    });

    if (!res.ok) return [];
    const xmlPrefix = await readResponsePrefix(res, MAX_FEED_BYTES);
    return parseFirstFeedItemsFast(xmlPrefix, dir, MAX_ITEMS_PER_DIRECTORY);
  } finally {
    clearTimeout(timeout);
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

    let mode: SemanticMode = 'auto';
    let requestedLimit = 4;
    let incomingCandidates: WildcardCandidate[] = [];

    if (req.method === 'POST') {
      try {
        const body = (await req.json()) as {
          mode?: string;
          embedOnly?: boolean;
          limit?: number;
          candidates?: WildcardCandidate[];
        };
        if (body?.embedOnly || body?.mode === 'embed') {
          mode = 'embed';
        } else if (body?.mode === 'fetch_candidates') {
          mode = 'fetch_candidates';
        } else if (body?.mode === 'score_batch') {
          mode = 'score_batch';
        }
        if (typeof body?.limit === 'number' && Number.isFinite(body.limit)) {
          requestedLimit = Math.max(1, Math.min(6, Math.floor(body.limit)));
        }
        if (Array.isArray(body?.candidates)) {
          incomingCandidates = body.candidates.slice(0, MAX_SCORE_BATCH_SIZE);
        }
      } catch {
        // Empty or non-JSON body defaults to 'auto'
      }
    }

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

    // Helper: fetch & filter indie directory candidates (zero AI calls)
    const fetchFilteredCandidates = async (maxCount: number) => {
      const [{ data: existingWildcardRows }, { data: existingPostUrlRows }] =
        await Promise.all([
          supabase.from('dispatch_wildcards').select('url, status'),
          supabase
            .from('dispatch_posts')
            .select('url')
            .order('published_at', { ascending: false })
            .limit(200),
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
        ((existingPostUrlRows ?? []) as Array<{ url: string }>).map(
          (r) => r.url
        )
      );

      const directoryResults = await Promise.allSettled(
        WILDCARD_DIRECTORIES.map((dir) => fetchDirectoryItemsLightweight(dir))
      );

      const bucketsByDirectory: WildcardCandidate[][] = [];
      const seenCandidateUrls = new Set<string>();
      let directoriesScanned = 0;

      for (const result of directoryResults) {
        if (result.status !== 'fulfilled') continue;
        if (result.value.length > 0) {
          directoriesScanned += 1;
        }

        const bucket: WildcardCandidate[] = [];
        for (const candidate of result.value) {
          if (
            seenCandidateUrls.has(candidate.url) ||
            blockedWildcardUrls.has(candidate.url) ||
            existingPostUrls.has(candidate.url)
          ) {
            continue;
          }

          let alreadySubscribed = false;
          for (const subDomain of subscribedDomains) {
            if (isSameSiteDomain(candidate.domain, subDomain)) {
              alreadySubscribed = true;
              break;
            }
          }
          if (alreadySubscribed) continue;

          seenCandidateUrls.add(candidate.url);
          bucket.push(candidate);
        }

        if (bucket.length > 0) {
          bucketsByDirectory.push(bucket);
        }
      }

      const selected: WildcardCandidate[] = [];
      let round = 0;
      while (selected.length < maxCount) {
        let addedInRound = false;
        for (const bucket of bucketsByDirectory) {
          if (round < bucket.length) {
            selected.push(bucket[round]);
            addedInRound = true;
            if (selected.length >= maxCount) break;
          }
        }
        if (!addedInRound) break;
        round += 1;
      }

      return { directoriesScanned, candidates: selected };
    };

    // ------------------------------------------------------------------------
    // Mode 1: fetch_candidates (ZERO AI inference, pure lightweight RSS fetch)
    // ------------------------------------------------------------------------
    if (mode === 'fetch_candidates') {
      const { directoriesScanned, candidates } = await fetchFilteredCandidates(
        MAX_CANDIDATES_RETURNED
      );
      return jsonResponse({
        ok: true,
        directoriesScanned,
        candidates,
        durationMs: Date.now() - startedAt,
      });
    }

    const session = getEmbeddingSession();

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

    // Helper: embed up to `limit` un-embedded posts
    const embedUnembeddedPosts = async (limit: number) => {
      const { data: unembeddedStarred, error: starredErr } = await supabase
        .from('dispatch_posts')
        .select(
          'id, source_id, title, url, author, summary, is_starred, published_at'
        )
        .eq('is_starred', true)
        .is('embedding', null)
        .order('published_at', { ascending: false })
        .limit(limit);

      if (starredErr) {
        throw new Error(
          `Failed querying dispatch_posts.embedding (run 20261128_dispatch_semantic_discovery.sql in Supabase SQL Editor): ${starredErr.message}`
        );
      }

      const toEmbed: Array<Omit<PostEmbeddingRow, 'embedding'>> = [
        ...((unembeddedStarred ?? []) as Array<
          Omit<PostEmbeddingRow, 'embedding'>
        >),
      ];

      const remainingSlots = limit - toEmbed.length;
      if (remainingSlots > 0) {
        const { data: unembeddedRecent } = await supabase
          .from('dispatch_posts')
          .select(
            'id, source_id, title, url, author, summary, is_starred, published_at'
          )
          .is('embedding', null)
          .order('published_at', { ascending: false })
          .limit(remainingSlots + 4);

        const alreadyQueued = new Set(toEmbed.map((p) => p.id));
        for (const row of (unembeddedRecent ?? []) as Array<
          Omit<PostEmbeddingRow, 'embedding'>
        >) {
          if (alreadyQueued.has(row.id)) continue;
          toEmbed.push(row);
          alreadyQueued.add(row.id);
          if (toEmbed.length >= limit) break;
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

        const vector = await embedText(text);
        if (!vector) continue;

        const { error: updateErr } = await supabase
          .from('dispatch_posts')
          .update({ embedding: JSON.stringify(vector) })
          .eq('id', post.id);

        if (!updateErr) {
          postsEmbedded += 1;
        }
      }

      return postsEmbedded;
    };

    // ------------------------------------------------------------------------
    // Mode 2: embed (<= 4 tiny embeddings per worker call)
    // ------------------------------------------------------------------------
    if (mode === 'embed') {
      const postsEmbedded = await embedUnembeddedPosts(requestedLimit);
      return jsonResponse({
        ok: true,
        postsEmbedded,
        durationMs: Date.now() - startedAt,
      });
    }

    // ------------------------------------------------------------------------
    // Load Taste Profile from embedded dispatch_posts
    // ------------------------------------------------------------------------
    const loadTasteProfile = async () => {
      const { data: embeddedStarredRows } = await supabase
        .from('dispatch_posts')
        .select(
          'id, source_id, title, url, author, summary, is_starred, published_at, embedding'
        )
        .eq('is_starred', true)
        .not('embedding', 'is', null)
        .order('published_at', { ascending: false })
        .limit(20);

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
          .select(
            'id, source_id, title, url, author, summary, is_starred, published_at, embedding'
          )
          .not('embedding', 'is', null)
          .order('published_at', { ascending: false })
          .limit(24);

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

      return { tastePosts, tasteSourceMode };
    };

    const scoreAndSaveBatch = async (
      candidates: WildcardCandidate[],
      tastePosts: TastePost[]
    ) => {
      const tasteCentroid = computeCentroid(tastePosts.map((p) => p.vector));
      const nowIso = new Date().toISOString();
      const upsertRows: Array<Record<string, unknown>> = [];
      let candidatesScored = 0;

      for (const candidate of candidates) {
        if (!candidate?.url || !candidate?.title) continue;
        const text = buildEmbeddingInput({
          title: candidate.title,
          sourceName: candidate.directoryName,
          author: candidate.author,
          summary: candidate.summary,
        });
        if (!text) continue;

        const vector = await embedText(text);
        if (!vector) continue;
        candidatesScored += 1;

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

        const blendedScore = Math.max(
          0,
          Math.min(1, centroidSim * 0.55 + Math.max(0, bestPostSim) * 0.45)
        );

        if (blendedScore >= MIN_SIMILARITY_THRESHOLD) {
          upsertRows.push({
            url: candidate.url,
            domain: candidate.domain,
            site_url: candidate.siteUrl,
            title: candidate.title,
            author: candidate.author,
            summary: candidate.summary,
            published_at: candidate.publishedAt || nowIso,
            directory_name: candidate.directoryName || 'Indie Directory',
            similarity_score: Number(blendedScore.toFixed(4)),
            matched_post_id: bestPost.id,
            matched_post_title: bestPost.title,
            matched_source_name: bestPost.sourceName,
            status: 'pending',
            discovered_at: nowIso,
          });
        }
      }

      if (upsertRows.length > 0) {
        const { error: upsertErr } = await supabase
          .from('dispatch_wildcards')
          .upsert(upsertRows, { onConflict: 'url' });

        if (upsertErr) {
          throw new Error(
            `Failed saving semantic wildcards: ${upsertErr.message}`
          );
        }
      }

      return { candidatesScored, wildcardsUpserted: upsertRows.length };
    };

    // ------------------------------------------------------------------------
    // Mode 3: score_batch (<= 4 tiny candidate embeddings per worker call)
    // ------------------------------------------------------------------------
    if (mode === 'score_batch') {
      const { tastePosts, tasteSourceMode } = await loadTasteProfile();
      if (tastePosts.length === 0) {
        return jsonResponse({
          ok: true,
          tasteProfileSize: 0,
          tasteSourceMode: 'empty',
          candidatesScored: 0,
          wildcardsUpserted: 0,
          note: 'No embedded posts available yet. Sync feeds or star a few essays and run again.',
          durationMs: Date.now() - startedAt,
        });
      }

      const { candidatesScored, wildcardsUpserted } = await scoreAndSaveBatch(
        incomingCandidates,
        tastePosts
      );

      return jsonResponse({
        ok: true,
        tasteProfileSize: tastePosts.length,
        tasteSourceMode,
        candidatesScored,
        wildcardsUpserted,
        durationMs: Date.now() - startedAt,
      });
    }

    // ------------------------------------------------------------------------
    // Mode 4: auto (weekly pg_cron single-call mode — strictly <= 6 tiny embeddings)
    // ------------------------------------------------------------------------
    const postsEmbedded = await embedUnembeddedPosts(2);
    const { tastePosts, tasteSourceMode } = await loadTasteProfile();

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

    const { directoriesScanned, candidates } = await fetchFilteredCandidates(4);
    const { candidatesScored, wildcardsUpserted } = await scoreAndSaveBatch(
      candidates,
      tastePosts
    );

    return jsonResponse({
      ok: true,
      postsEmbedded,
      tasteProfileSize: tastePosts.length,
      tasteSourceMode,
      directoriesScanned,
      candidatesScored,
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
