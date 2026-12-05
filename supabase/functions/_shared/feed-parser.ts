import * as cheerio from 'npm:cheerio@1.2.0';
import Parser from 'npm:rss-parser@3.13.0';

const USER_AGENT =
  'RockTheWesternWorldDispatch/1.0 (+https://rockthewesternworld.com)';

const FETCH_TIMEOUT_MS = 15_000;
const BLOGROLL_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 5;
const MAX_BLOGROLL_LINKS_PER_SOURCE = 50;
const MAX_LINKS_SUBPAGES = 2;

export type DispatchSourceType = 'blog' | 'newsletter' | 'social';

export interface DispatchOutboundLink {
  url: string;
  domain: string;
  anchor_text?: string | null;
  context?: string | null;
  slug_title?: string | null;
}

export interface ParsedFeedPost {
  guid: string;
  title: string;
  url: string;
  author: string | null;
  published_at: string;
  summary: string | null;
  content_html: string | null;
  outbound_links: DispatchOutboundLink[];
}

export interface ParsedFeedResult {
  feedTitle: string | null;
  posts: ParsedFeedPost[];
}

export interface BlogrollCrawlResult {
  pagesScanned: string[];
  links: DispatchOutboundLink[];
}

/**
 * Domains blocked along with all of their subdomains (social networks,
 * shopping sites, CDNs, analytics, and CMS/platform chrome).
 */
const IGNORED_DISCOVERY_DOMAINS = new Set([
  'twitter.com',
  'x.com',
  't.co',
  'facebook.com',
  'fb.com',
  'instagram.com',
  'threads.net',
  'bsky.app',
  'linkedin.com',
  'reddit.com',
  'youtube.com',
  'youtu.be',
  'vimeo.com',
  'tiktok.com',
  'pinterest.com',
  'amazon.com',
  'amzn.to',
  'bookshop.org',
  'goodreads.com',
  'google.com',
  'docs.google.com',
  'drive.google.com',
  'googleusercontent.com',
  'blogger.com',
  'bp.blogspot.com',
  'feedburner.com',
  'feeds.feedburner.com',
  'feeds2.feedburner.com',
  'wp.com',
  'wordpress.org',
  'automattic.com',
  'gravatar.com',
  'imgur.com',
  'flickr.com',
  'giphy.com',
  'wikipedia.org',
  'en.wikipedia.org',
  'bit.ly',
  'tinyurl.com',
  'ow.ly',
  'apple.com',
  'podcasts.apple.com',
  'spotify.com',
  'open.spotify.com',
  'patreon.com',
  'paypal.com',
  'ko-fi.com',
  'gumroad.com',
  'github.com',
  'creativecommons.org',
  'w3.org',
  'schema.org',
  'gmpg.org',
  'disqus.com',
  'tinyletter.com',
  'mailchimp.com',
  'list-manage.com',
  'squarespace.com',
  'wix.com',
  'cloudflare.com',
  'statcounter.com',
  'addthis.com',
  'sharethis.com',
  'feedly.com',
  'fonts.googleapis.com',
]);

/**
 * Publishing-platform apex domains blocked ONLY at the root domain so that
 * individual writer blogs hosted on subdomains (e.g. `writer.wordpress.com`,
 * `writer.substack.com`, `writer.tumblr.com`, `writer.blogspot.com`) remain eligible.
 */
const IGNORED_APEX_ONLY_DOMAINS = new Set([
  'wordpress.com',
  'substack.com',
  'blogspot.com',
  'tumblr.com',
  'medium.com',
  'ghost.io',
  'ghost.org',
  'micro.blog',
  'typepad.com',
]);

const NON_ARTICLE_EXTENSION_RE =
  /\.(?:jpg|jpeg|png|gif|webp|svg|ico|pdf|mp3|mp4|mov|wav|zip|gz|tar|css|js|json|xml|rss|atom)$/i;

const BLOGROLL_CONTAINER_SELECTORS = [
  '.BlogList',
  '[class*="BlogList"]',
  '.blogroll',
  '#blogroll',
  '[class*="blogroll"]',
  '[id*="blogroll"]',
  '.widget_links',
  '.widget_blogroll',
  '.LinkList',
  '[class*="LinkList"]',
  'aside',
  '#sidebar',
  '.sidebar',
  '#sidebar-wrapper',
  '[id*="sidebar"]',
  '[class*="sidebar"]',
];

const LINKS_PAGE_SLUG_RE =
  /\/(?:links|blogroll|reading|reading-list|recommendations|blogs|feeds|friends|sites|favorites|favourites)\/?$/i;

const LINKS_PAGE_ANCHOR_RE =
  /^(?:links|blogroll|blogs(?:\s+worth\s+reading)?|reading(?:\s+list)?|recommended|recommendations|friends|other\s+sites|feeds)$/i;

type CustomFeedItem = {
  'content:encoded'?: string;
  'dc:creator'?: string;
  id?: string;
  summary?: string;
  author?: string | { name?: string | string[] };
};

const rssParser = new Parser<Record<string, unknown>, CustomFeedItem>({
  timeout: FETCH_TIMEOUT_MS,
  headers: {
    'User-Agent': USER_AGENT,
    Accept:
      'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
  },
  customFields: {
    item: ['content:encoded', 'dc:creator', 'id', 'summary', 'author'],
  },
});

export function normalizeDomain(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

/**
 * Checks whether two domains belong to the same site, including Blogger
 * country-TLD mirrors (e.g. `graphicontent.blogspot.ca` vs `graphicontent.blogspot.com`).
 */
export function isSameSiteDomain(
  candidateDomain: string,
  sourceDomain: string | null
): boolean {
  if (!sourceDomain) return false;
  const cand = candidateDomain.toLowerCase().replace(/^www\./, '');
  const src = sourceDomain.toLowerCase().replace(/^www\./, '');

  if (cand === src || cand.endsWith(`.${src}`) || src.endsWith(`.${cand}`)) {
    return true;
  }

  const candBlogspot = cand.match(/^([a-z0-9-]+)\.blogspot\.[a-z.]+$/);
  const srcBlogspot = src.match(/^([a-z0-9-]+)\.blogspot\.[a-z.]+$/);
  if (candBlogspot && srcBlogspot && candBlogspot[1] === srcBlogspot[1]) {
    return true;
  }

  return false;
}

export function isIgnoredDiscoveryDomain(domain: string): boolean {
  const clean = domain.toLowerCase().replace(/^www\./, '');
  if (IGNORED_APEX_ONLY_DOMAINS.has(clean)) {
    return true;
  }
  if (IGNORED_DISCOVERY_DOMAINS.has(clean)) {
    return true;
  }
  for (const ignored of IGNORED_DISCOVERY_DOMAINS) {
    if (clean.endsWith(`.${ignored}`)) {
      return true;
    }
  }
  return false;
}

export function extractPlainTextSummary(
  htmlOrText: string | null | undefined,
  maxLength = 280
): string | null {
  if (!htmlOrText) return null;

  const $ = cheerio.load(htmlOrText);
  $('script, style, noscript').remove();

  const text = $.text().replace(/\s+/g, ' ').trim();
  if (!text) return null;
  if (text.length <= maxLength) return text;

  const truncated = text.slice(0, maxLength);
  const lastSpace = truncated.lastIndexOf(' ');
  return `${(lastSpace > 120 ? truncated.slice(0, lastSpace) : truncated).trim()}…`;
}

function normalizeCandidateHref(
  rawHref: string | undefined,
  baseUrl: string,
  sourceDomain: string | null
): { url: string; domain: string } | null {
  if (!rawHref) return null;
  const trimmed = rawHref.trim();
  if (
    !trimmed ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('tel:') ||
    trimmed.startsWith('javascript:')
  ) {
    return null;
  }

  let resolvedUrl: URL;
  try {
    resolvedUrl = new URL(trimmed, baseUrl);
  } catch {
    return null;
  }

  if (resolvedUrl.protocol !== 'http:' && resolvedUrl.protocol !== 'https:') {
    return null;
  }

  if (NON_ARTICLE_EXTENSION_RE.test(resolvedUrl.pathname)) {
    return null;
  }

  const domain = resolvedUrl.hostname.toLowerCase().replace(/^www\./, '');
  if (!domain || !domain.includes('.')) return null;

  if (isSameSiteDomain(domain, sourceDomain)) {
    return null;
  }

  if (isIgnoredDiscoveryDomain(domain)) {
    return null;
  }

  resolvedUrl.hash = '';
  for (const param of [
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_term',
    'utm_content',
    'fbclid',
    'gclid',
  ]) {
    resolvedUrl.searchParams.delete(param);
  }

  return { url: resolvedUrl.toString(), domain };
}

const SLUG_ACRONYMS = new Set([
  'ai', 'us', 'usa', 'uk', 'eu', 'un', 'ceo', 'cfo', 'cto', 'gdp', 'gop',
  'fbi', 'cia', 'nsa', 'doj', 'sec', 'ftc', 'fcc', 'fda', 'cdc', 'irs',
  'nato', 'nasa', 'nyt', 'wsj', 'npr', 'bbc', 'cnn', 'cnbc', 'wired',
  'chips', 'nvidia', 'intel', 'spacex', 'h20', 'h200',
]);

function deriveReadableSlugTitle(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    const segments = parsed.pathname
      .split('/')
      .map((s) => decodeURIComponent(s).trim())
      .filter(Boolean);

    if (segments.length === 0) return null;

    // Pick the most descriptive slug segment (skipping dates, numeric IDs, and generic path prefixes)
    for (let i = segments.length - 1; i >= 0; i -= 1) {
      let seg = segments[i]
        .replace(/\.(?:html?|php|aspx?|shtml)$/i, '')
        .trim();

      if (!seg) continue;
      if (/^\d{4}$/.test(seg) || /^\d{1,2}$/.test(seg) || /^\d+$/.test(seg)) {
        continue;
      }
      if (/^(?:index|story|article|articles|news|post|posts|status|watch|p|s|opinion|politics|tech|business|world|us|china|topics|opa|pr)$/i.test(seg)) {
        continue;
      }
      if (seg.startsWith('@')) {
        return seg;
      }

      // Strip trailing opaque hash/ID suffix (e.g. "-c03f729c" or "-110528784" or "-6260d836")
      seg = seg
        .replace(/-[a-f0-9]{7,}$/i, '')
        .replace(/-\d{6,}$/i, '')
        .replace(/-\d{4}-\d{2}-\d{2}$/i, '')
        .replace(/^\d{4}-\d{2}-\d{2}-/, '');

      const words = seg.split(/[-_]+/).filter(Boolean);
      if (words.length < 3) continue;

      const titled = words
        .map((w, idx) => {
          const lower = w.toLowerCase();
          if (SLUG_ACRONYMS.has(lower)) {
            return lower === 'nvidia'
              ? 'Nvidia'
              : lower === 'intel'
                ? 'Intel'
                : lower === 'spacex'
                  ? 'SpaceX'
                  : lower === 'wired'
                    ? 'WIRED'
                    : lower.toUpperCase();
          }
          if (
            idx > 0 &&
            /^(?:a|an|and|as|at|by|for|from|in|into|of|on|or|the|to|with)$/i.test(
              lower
            )
          ) {
            return lower;
          }
          return lower.charAt(0).toUpperCase() + lower.slice(1);
        })
        .join(' ');

      return titled.slice(0, 140);
    }

    // Social post fallback: keep @handle when present (e.g. truthsocial.com/@realDonaldTrump/posts/...)
    const handleSeg = segments.find((s) => s.startsWith('@'));
    if (handleSeg) return handleSeg;

    return null;
  } catch {
    return null;
  }
}

function extractLinkContextSentence(
  blockText: string,
  anchorText: string
): string | null {
  const cleanBlock = blockText.replace(/\s+/g, ' ').trim();
  if (!cleanBlock || cleanBlock.length < 20) return null;

  // Split into sentence-like chunks while avoiding splits inside common abbreviations
  const sentences = cleanBlock
    .split(/(?<=[.!?]["”’']?)\s+(?=[A-Z“"'(])/)
    .map((s) => s.trim())
    .filter(Boolean);

  let chosen =
    (anchorText
      ? sentences.find((s) =>
          s.toLowerCase().includes(anchorText.toLowerCase())
        )
      : undefined) || sentences[0] || cleanBlock;

  if (chosen.length > 240) {
    const idx = anchorText
      ? chosen.toLowerCase().indexOf(anchorText.toLowerCase())
      : -1;
    if (idx >= 0) {
      const start = Math.max(0, idx - 90);
      const end = Math.min(chosen.length, idx + anchorText.length + 120);
      const prefix = start > 0 ? '…' : '';
      const suffix = end < chosen.length ? '…' : '';
      chosen = `${prefix}${chosen.slice(start, end).trim()}${suffix}`;
    } else {
      chosen = `${chosen.slice(0, 235).trim()}…`;
    }
  }

  return chosen;
}

export function extractOutboundLinks(
  html: string | null | undefined,
  sourceSiteUrl: string
): DispatchOutboundLink[] {
  if (!html) return [];

  const sourceDomain = normalizeDomain(sourceSiteUrl);
  const $ = cheerio.load(html);
  const seenUrls = new Set<string>();
  const links: DispatchOutboundLink[] = [];

  $('a[href]').each((_, el) => {
    const normalized = normalizeCandidateHref(
      $(el).attr('href'),
      sourceSiteUrl,
      sourceDomain
    );
    if (!normalized) return;
    if (seenUrls.has(normalized.url)) return;
    seenUrls.add(normalized.url);

    const anchorText = $(el).text().replace(/\s+/g, ' ').trim();
    const blockEl = $(el).closest('p, li, blockquote, figcaption, td');
    const blockText = blockEl.length > 0 ? blockEl.text() : '';
    const context = extractLinkContextSentence(blockText, anchorText);
    const slugTitle = deriveReadableSlugTitle(normalized.url);

    links.push({
      url: normalized.url,
      domain: normalized.domain,
      anchor_text: anchorText ? anchorText.slice(0, 160) : null,
      context,
      slug_title: slugTitle,
    });
  });

  return links;
}

/**
 * Extracts curated blogroll / sidebar / XFN links from a VIP site's homepage HTML.
 */
export function extractBlogrollLinksFromHtml(
  html: string,
  pageUrl: string,
  sourceSiteUrl: string,
  mode: 'homepage' | 'links_page'
): DispatchOutboundLink[] {
  const sourceDomain = normalizeDomain(sourceSiteUrl);
  const $ = cheerio.load(html);

  // Remove script/style/comment boilerplate
  $('script, style, noscript, iframe, #comments, .comments').remove();

  const byDomain = new Map<string, DispatchOutboundLink>();

  const collectFromAnchor = ($el: ReturnType<typeof $>) => {
    const normalized = normalizeCandidateHref(
      $el.attr('href'),
      pageUrl,
      sourceDomain
    );
    if (!normalized) return;

    const rawText =
      $el.text().replace(/\s+/g, ' ').trim() ||
      $el.attr('title')?.replace(/\s+/g, ' ').trim() ||
      $el.find('img[alt]').first().attr('alt')?.replace(/\s+/g, ' ').trim() ||
      '';

    // Skip generic boilerplate anchor text
    if (
      /^(?:privacy|terms|cookie|login|sign in|subscribe|powered by|theme|wordpress|blogger|rss|atom|feed)$/i.test(
        rawText
      )
    ) {
      return;
    }

    const cleanTitle = rawText ? rawText.slice(0, 160) : null;
    const existing = byDomain.get(normalized.domain);

    if (!existing) {
      byDomain.set(normalized.domain, {
        url: normalized.url,
        domain: normalized.domain,
        anchor_text: cleanTitle,
      });
    } else if (!existing.anchor_text && cleanTitle) {
      existing.anchor_text = cleanTitle;
    }
  };

  if (mode === 'homepage') {
    // 1. Dedicated blogrolls, LinkLists, sidebars, and asides
    const selector = BLOGROLL_CONTAINER_SELECTORS.join(', ');
    $(selector).each((_, container) => {
      // Avoid crawling the primary post stream if an outer wrapper matched
      const $container = $(container);
      if ($container.hasClass('Blog') || $container.attr('id') === 'Blog1') {
        return;
      }
      $container.find('a[href]').each((__, anchor) => {
        const $anchor = $(anchor);
        // Skip anchors inside main article/post body elements nested inside wrappers
        if (
          $anchor.closest('article, .post-body, .entry-content, footer')
            .length > 0
        ) {
          return;
        }
        collectFromAnchor($anchor);
      });
    });

    // 2. XFN blogroll links anywhere on the homepage (rel="friend" / "colleague" / "met")
    $('a[href][rel]').each((_, anchor) => {
      const $anchor = $(anchor);
      const rel = ($anchor.attr('rel') ?? '').toLowerCase();
      if (/\b(?:friend|colleague|met|acquaintance|co-worker|neighbor)\b/.test(rel)) {
        collectFromAnchor($anchor);
      }
    });
  } else {
    // Dedicated `/links` or `/blogroll` subpage: scan main content area (excluding footer/nav)
    const $main = $('main, article, .entry-content, .post-body, .post-content')
      .first();
    const $scope = $main.length > 0 ? $main : $('body');
    $scope.find('a[href]').each((_, anchor) => {
      const $anchor = $(anchor);
      if ($anchor.closest('footer, nav').length > 0) return;
      collectFromAnchor($anchor);
    });
  }

  return Array.from(byDomain.values()).slice(0, MAX_BLOGROLL_LINKS_PER_SOURCE);
}

/**
 * Discovers up to `MAX_LINKS_SUBPAGES` internal `/links` or `/blogroll` pages
 * referenced from a VIP writer's homepage.
 */
function findInternalLinksPages(
  homepageHtml: string,
  homepageUrl: string,
  sourceDomain: string | null
): string[] {
  if (!sourceDomain) return [];
  const $ = cheerio.load(homepageHtml);
  const discovered = new Set<string>();

  $('a[href]').each((_, el) => {
    if (discovered.size >= MAX_LINKS_SUBPAGES) return;
    const rawHref = $(el).attr('href')?.trim();
    if (!rawHref || rawHref.startsWith('#')) return;

    let resolved: URL;
    try {
      resolved = new URL(rawHref, homepageUrl);
    } catch {
      return;
    }

    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return;
    const domain = resolved.hostname.toLowerCase().replace(/^www\./, '');
    if (!isSameSiteDomain(domain, sourceDomain)) return;

    // Ignore homepage itself, query strings, or dated blog archives
    if (resolved.pathname === '/' || resolved.search) return;
    if (/^\/\d{4}\//.test(resolved.pathname)) return;

    const anchorText = $(el).text().replace(/\s+/g, ' ').trim();
    if (
      LINKS_PAGE_SLUG_RE.test(resolved.pathname) ||
      LINKS_PAGE_ANCHOR_RE.test(anchorText)
    ) {
      resolved.hash = '';
      discovered.add(resolved.toString());
    }
  });

  return Array.from(discovered);
}

async function fetchPageHtml(pageUrl: string): Promise<{
  finalUrl: string;
  html: string;
} | null> {
  try {
    const response = await fetch(pageUrl, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(BLOGROLL_TIMEOUT_MS),
    });

    if (!response.ok) return null;
    const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
    if (contentType && !contentType.includes('html')) return null;

    const html = await response.text();
    return { finalUrl: response.url || pageUrl, html };
  } catch {
    return null;
  }
}

/**
 * Crawls a VIP writer's homepage sidebar/blogroll and up to two dedicated
 * internal links/blogroll pages to discover recommended indie blogs.
 */
export async function crawlSourceBlogroll(
  sourceSiteUrl: string
): Promise<BlogrollCrawlResult> {
  const sourceDomain = normalizeDomain(sourceSiteUrl);
  const homepage = await fetchPageHtml(sourceSiteUrl);
  if (!homepage) {
    return { pagesScanned: [], links: [] };
  }

  const pagesScanned = [homepage.finalUrl];
  const mergedByDomain = new Map<string, DispatchOutboundLink>();

  const addLinks = (list: DispatchOutboundLink[]) => {
    for (const item of list) {
      if (mergedByDomain.size >= MAX_BLOGROLL_LINKS_PER_SOURCE) break;
      const existing = mergedByDomain.get(item.domain);
      if (!existing) {
        mergedByDomain.set(item.domain, item);
      } else if (!existing.anchor_text && item.anchor_text) {
        existing.anchor_text = item.anchor_text;
      }
    }
  };

  addLinks(
    extractBlogrollLinksFromHtml(
      homepage.html,
      homepage.finalUrl,
      sourceSiteUrl,
      'homepage'
    )
  );

  // Follow up to 2 dedicated internal /links or /blogroll pages if present
  const subpages = findInternalLinksPages(
    homepage.html,
    homepage.finalUrl,
    sourceDomain
  );

  for (const subpageUrl of subpages) {
    if (mergedByDomain.size >= MAX_BLOGROLL_LINKS_PER_SOURCE) break;
    const subpage = await fetchPageHtml(subpageUrl);
    if (!subpage) continue;
    pagesScanned.push(subpage.finalUrl);
    addLinks(
      extractBlogrollLinksFromHtml(
        subpage.html,
        subpage.finalUrl,
        sourceSiteUrl,
        'links_page'
      )
    );
  }

  return {
    pagesScanned,
    links: Array.from(mergedByDomain.values()),
  };
}

function normalizeAuthor(item: Parser.Item & CustomFeedItem): string | null {
  const raw = item.creator ?? item['dc:creator'] ?? item.author;
  if (!raw) return null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed || null;
  }
  if (typeof raw === 'object' && 'name' in raw && raw.name) {
    const name = Array.isArray(raw.name) ? raw.name[0] : raw.name;
    return typeof name === 'string' && name.trim() ? name.trim() : null;
  }
  return null;
}

function normalizePublishedAt(item: Parser.Item): string {
  const rawDate = item.isoDate ?? item.pubDate;
  if (rawDate) {
    const parsed = new Date(rawDate);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }
  return new Date().toISOString();
}

async function fetchFeedXml(feedUrl: string): Promise<string> {
  let currentUrl = feedUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const response = await fetch(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': USER_AGENT,
        Accept:
          'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    if (
      response.status >= 300 &&
      response.status < 400 &&
      response.headers.has('location')
    ) {
      const rawLocation = response.headers.get('location')!.trim();
      const sanitizedLocation = rawLocation.replace(/\s+/g, '');
      currentUrl = new URL(sanitizedLocation, currentUrl).toString();
      continue;
    }

    if (!response.ok) {
      throw new Error(`Feed fetch failed with HTTP ${response.status}`);
    }

    return await response.text();
  }

  throw new Error(`Too many redirects while fetching feed (${MAX_REDIRECTS})`);
}

export function detectSourceTypeFromUrl(
  siteUrl: string,
  feedUrl?: string | null
): DispatchSourceType {
  const combined = `${siteUrl} ${feedUrl ?? ''}`.toLowerCase();

  if (
    /(?:^|\/\/|\.)(?:bsky\.app|threads\.net|threads\.com|x\.com|twitter\.com|nitter\.|xcancel\.com|mastodon\.|mas\.to|hachyderm\.io|mstdn\.social|infosec\.exchange|journa\.host|fosstodon\.org)/.test(
      combined
    ) ||
    /rsshub\.app\/(?:twitter|x|threads|bsky|bluesky|mastodon)/i.test(combined) ||
    /\/profile\/[^/]+\/rss\b/i.test(combined)
  ) {
    return 'social';
  }

  if (
    combined.includes('email://') ||
    /(?:substack\.com|patreon\.com|beehiiv\.com|buttondown\.email|puck\.news)/.test(
      combined
    )
  ) {
    return 'newsletter';
  }

  return 'blog';
}

function isSocialReplyPost(
  rawTitle: string,
  plainBody: string
): boolean {
  const titleTrim = rawTitle.replace(/\s+/g, ' ').trim();
  const bodyTrim = plainBody.replace(/\s+/g, ' ').trim();

  // Strip optional "Name (@handle):" or "@handle:" bridge prefix before checking for reply
  const stripAuthorPrefix = (value: string) =>
    value
      .replace(/^[^:]{1,60}\(@[a-z0-9._-]+\)\s*:\s*/i, '')
      .replace(/^@[a-z0-9._-]+\s*:\s*/i, '')
      .trim();

  const normalizedTitle = stripAuthorPrefix(titleTrim);
  const normalizedBody = stripAuthorPrefix(bodyTrim);

  // Nitter / XCancel / RSSHub / Threads reply markers
  if (
    /^(?:r\s+to\s+@|re:\s*@|replying\s+to\s+@|in\s+reply\s+to\s+@)/i.test(
      titleTrim
    ) ||
    /^(?:r\s+to\s+@|re:\s*@|replying\s+to\s+@|in\s+reply\s+to\s+@)/i.test(
      bodyTrim
    )
  ) {
    return true;
  }

  // Direct @-reply at the start of a Bluesky / Threads / X post
  if (
    /^@[a-z0-9][a-z0-9._-]{1,}/i.test(normalizedBody) ||
    (!normalizedBody && /^@[a-z0-9][a-z0-9._-]{1,}/i.test(normalizedTitle))
  ) {
    return true;
  }

  return false;
}

function generateCleanSocialTitle(
  rawTitle: string,
  plainBody: string,
  outboundLinks: DispatchOutboundLink[]
): string {
  const cleanCandidate = (raw: string) =>
    raw
      .replace(/^[^:]{1,60}\(@[a-z0-9._-]+\)\s*:\s*/i, '')
      .replace(/^@[a-z0-9._-]+\s*:\s*/i, '')
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

  const titleText =
    rawTitle && rawTitle !== 'Untitled Post' ? cleanCandidate(rawTitle) : '';
  const bodyText = cleanCandidate(plainBody);
  const base = bodyText || titleText;

  if (!base) {
    const firstLink = outboundLinks[0];
    if (firstLink?.slug_title) {
      return `Shared: ${firstLink.slug_title}`.slice(0, 92);
    }
    if (firstLink?.domain) {
      return `Shared link on ${firstLink.domain}`;
    }
    return 'Media / photo update';
  }

  // Prefer the opening sentence or line if it's a crisp editorial lead
  const firstSentenceMatch = base.match(/^(.{18,92}?[.!?])(?:\s|$)/);
  if (firstSentenceMatch?.[1]) {
    return firstSentenceMatch[1].trim();
  }

  const maxLen = 86;
  if (base.length <= maxLen) {
    return base;
  }

  const truncated = base.slice(0, maxLen);
  const lastSpace = truncated.lastIndexOf(' ');
  return `${(lastSpace > 45 ? truncated.slice(0, lastSpace) : truncated).trim()}…`;
}

function escapeHtmlInline(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function extractBlueskyActor(
  feedUrl: string,
  sourceSiteUrl: string
): string | null {
  for (const candidate of [feedUrl, sourceSiteUrl]) {
    try {
      const parsed = new URL(candidate);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      const segments = parsed.pathname.split('/').filter(Boolean);
      if (host === 'bsky.app' && segments[0] === 'profile' && segments[1]) {
        return segments[1];
      }
    } catch {
      // Ignore invalid URL
    }
  }
  return null;
}

function atUriToBskyWebUrl(uri: string | undefined, handle: string | undefined): string | null {
  if (!uri || !handle) return null;
  const parts = uri.split('/');
  const rkey = parts[parts.length - 1];
  if (!rkey) return null;
  return `https://bsky.app/profile/${encodeURIComponent(handle)}/post/${encodeURIComponent(rkey)}`;
}

interface BskyFacet {
  index?: { byteStart?: number; byteEnd?: number };
  features?: Array<{ $type?: string; uri?: string; did?: string; tag?: string }>;
}

function renderBlueskyRichTextHtml(
  text: string,
  facets?: BskyFacet[]
): string {
  if (!text) return '';
  if (!Array.isArray(facets) || facets.length === 0) {
    return escapeHtmlInline(text).replace(/\r?\n/g, '<br />');
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const bytes = encoder.encode(text);

  const validFacets = facets
    .filter(
      (f) =>
        typeof f.index?.byteStart === 'number' &&
        typeof f.index?.byteEnd === 'number' &&
        f.index.byteStart >= 0 &&
        f.index.byteEnd > f.index.byteStart &&
        f.index.byteEnd <= bytes.length
    )
    .sort((a, b) => (a.index!.byteStart ?? 0) - (b.index!.byteStart ?? 0));

  let cursor = 0;
  let html = '';

  for (const facet of validFacets) {
    const start = facet.index!.byteStart!;
    const end = facet.index!.byteEnd!;
    if (start < cursor) continue;

    if (start > cursor) {
      html += escapeHtmlInline(decoder.decode(bytes.slice(cursor, start)));
    }

    const segmentText = decoder.decode(bytes.slice(start, end));
    const linkFeature = facet.features?.find(
      (feat) =>
        feat.$type === 'app.bsky.richtext.facet#link' &&
        typeof feat.uri === 'string'
    );
    const mentionFeature = facet.features?.find(
      (feat) => feat.$type === 'app.bsky.richtext.facet#mention'
    );

    if (linkFeature?.uri && /^https?:\/\//i.test(linkFeature.uri)) {
      html += `<a href="${escapeHtmlInline(linkFeature.uri)}" target="_blank" rel="noopener noreferrer">${escapeHtmlInline(segmentText)}</a>`;
    } else if (mentionFeature && segmentText.startsWith('@')) {
      const handle = segmentText.slice(1);
      html += `<a href="https://bsky.app/profile/${escapeHtmlInline(handle)}" target="_blank" rel="noopener noreferrer">${escapeHtmlInline(segmentText)}</a>`;
    } else {
      html += escapeHtmlInline(segmentText);
    }

    cursor = end;
  }

  if (cursor < bytes.length) {
    html += escapeHtmlInline(decoder.decode(bytes.slice(cursor)));
  }

  return html.replace(/\r?\n/g, '<br />');
}

interface BskyEmbedView {
  $type?: string;
  images?: Array<{ fullsize?: string; thumb?: string; alt?: string }>;
  external?: { uri?: string; title?: string; description?: string; thumb?: string };
  thumbnail?: string;
  alt?: string;
  media?: BskyEmbedView;
  record?: {
    $type?: string;
    uri?: string;
    author?: { displayName?: string; handle?: string };
    value?: { text?: string; facets?: BskyFacet[] };
    embeds?: BskyEmbedView[];
    record?: {
      $type?: string;
      uri?: string;
      author?: { displayName?: string; handle?: string };
      value?: { text?: string; facets?: BskyFacet[] };
      embeds?: BskyEmbedView[];
    };
  };
}

function renderBlueskyEmbedHtml(
  embed: BskyEmbedView | undefined,
  postWebUrl: string,
  depth = 0
): { html: string; summarySuffix: string } {
  if (!embed || !embed.$type || depth > 1) {
    return { html: '', summarySuffix: '' };
  }

  const parts: string[] = [];
  const summaryBits: string[] = [];

  // 1. Images
  if (
    embed.$type === 'app.bsky.embed.images#view' &&
    Array.isArray(embed.images)
  ) {
    for (const img of embed.images.slice(0, 4)) {
      const src = img.fullsize || img.thumb;
      if (!src || !/^https?:\/\//i.test(src)) continue;
      const alt = img.alt?.trim() || 'Bluesky image attachment';
      parts.push(
        `<p><img src="${escapeHtmlInline(src)}" alt="${escapeHtmlInline(alt)}" loading="lazy" /></p>`
      );
    }
  }

  // 2. External link card
  if (
    embed.$type === 'app.bsky.embed.external#view' &&
    embed.external?.uri &&
    /^https?:\/\//i.test(embed.external.uri)
  ) {
    const ext = embed.external;
    const extDomain = normalizeDomain(ext.uri!) || '';
    const cardTitle = ext.title?.trim() || ext.uri!;
    const cardDesc = ext.description?.trim() || '';
    parts.push(
      `<blockquote><p><strong><a href="${escapeHtmlInline(ext.uri!)}" target="_blank" rel="noopener noreferrer">${escapeHtmlInline(cardTitle)}</a></strong>${extDomain ? ` <small>(${escapeHtmlInline(extDomain)})</small>` : ''}</p>${cardDesc ? `<p>${escapeHtmlInline(cardDesc.slice(0, 220))}</p>` : ''}</blockquote>`
    );
    summaryBits.push(`${cardTitle}${extDomain ? ` (${extDomain})` : ''}`);
  }

  // 3. Video preview
  if (embed.$type === 'app.bsky.embed.video#view') {
    const thumbHtml =
      embed.thumbnail && /^https?:\/\//i.test(embed.thumbnail)
        ? `<img src="${escapeHtmlInline(embed.thumbnail)}" alt="${escapeHtmlInline(embed.alt?.trim() || 'Bluesky video preview')}" loading="lazy" /><br />`
        : '';
    parts.push(
      `<p>${thumbHtml}<a href="${escapeHtmlInline(postWebUrl)}" target="_blank" rel="noopener noreferrer">Watch video on Bluesky →</a></p>`
    );
  }

  // 4. Quote post (standalone or paired with media)
  if (
    embed.$type === 'app.bsky.embed.record#view' ||
    embed.$type === 'app.bsky.embed.recordWithMedia#view'
  ) {
    if (embed.media) {
      const mediaRendered = renderBlueskyEmbedHtml(
        embed.media,
        postWebUrl,
        depth + 1
      );
      if (mediaRendered.html) parts.push(mediaRendered.html);
      if (mediaRendered.summarySuffix) {
        summaryBits.push(mediaRendered.summarySuffix);
      }
    }

    const quoted =
      embed.$type === 'app.bsky.embed.recordWithMedia#view'
        ? embed.record?.record
        : embed.record;

    if (quoted?.$type === 'app.bsky.embed.record#viewRecord') {
      const qHandle = quoted.author?.handle?.trim() || '';
      const qName = quoted.author?.displayName?.trim() || (qHandle ? `@${qHandle}` : 'Quoted post');
      const qUrl = atUriToBskyWebUrl(quoted.uri, qHandle);
      const qText = quoted.value?.text?.trim() || '';
      const qRichHtml = qText
        ? renderBlueskyRichTextHtml(qText, quoted.value?.facets)
        : '';
      const headerHtml = qUrl
        ? `<strong><a href="${escapeHtmlInline(qUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtmlInline(qName)}</a></strong>${qHandle && qName !== `@${qHandle}` ? ` (@${escapeHtmlInline(qHandle)})` : ''}`
        : `<strong>${escapeHtmlInline(qName)}</strong>`;

      let nestedHtml = '';
      if (Array.isArray(quoted.embeds) && quoted.embeds[0]) {
        const nested = renderBlueskyEmbedHtml(
          quoted.embeds[0],
          qUrl || postWebUrl,
          depth + 1
        );
        nestedHtml = nested.html;
      }

      parts.push(
        `<blockquote><p>${headerHtml}</p>${qRichHtml ? `<p>${qRichHtml}</p>` : ''}${nestedHtml}</blockquote>`
      );
      if (qText) {
        summaryBits.push(`Quoting ${qName}: “${qText.slice(0, 140)}”`);
      }
    }
  }

  return {
    html: parts.join('\n'),
    summarySuffix: summaryBits.join(' — '),
  };
}

async function fetchBlueskyAuthorFeed(
  actor: string,
  sourceSiteUrl: string
): Promise<ParsedFeedResult | null> {
  const apiUrl = `https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(actor)}&filter=posts_no_replies&limit=25`;

  const response = await fetch(apiUrl, {
    method: 'GET',
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    return null;
  }

  type BskyFeedItem = {
    reason?: { $type?: string };
    post?: {
      uri?: string;
      indexedAt?: string;
      author?: { displayName?: string; handle?: string };
      record?: {
        text?: string;
        createdAt?: string;
        facets?: BskyFacet[];
        reply?: unknown;
      };
      embed?: BskyEmbedView;
    };
  };

  const json = (await response.json()) as { feed?: BskyFeedItem[] };
  if (!Array.isArray(json.feed)) {
    return null;
  }

  const posts: ParsedFeedPost[] = [];
  let feedTitle: string | null = null;

  for (const entry of json.feed) {
    // Skip reposts and replies so only the VIP writer's own posts & quote-posts appear
    if (entry.reason?.$type === 'app.bsky.feed.defs#reasonRepost') continue;
    const p = entry.post;
    if (!p?.uri || !p.record) continue;
    if (p.record.reply) continue;

    const handle = p.author?.handle?.trim() || actor;
    const displayName = p.author?.displayName?.trim() || `@${handle}`;
    if (!feedTitle) {
      feedTitle = `${displayName} (@${handle})`;
    }

    const postUrl =
      atUriToBskyWebUrl(p.uri, handle) ||
      `https://bsky.app/profile/${encodeURIComponent(handle)}`;
    const rawText = p.record.text?.trim() || '';

    // Secondary guard against manual @-replies
    if (isSocialReplyPost('', rawText)) continue;

    const bodyParagraphHtml = rawText
      ? `<p>${renderBlueskyRichTextHtml(rawText, p.record.facets)}</p>`
      : '';
    const embedRendered = renderBlueskyEmbedHtml(p.embed, postUrl, 0);
    const contentHtml = [bodyParagraphHtml, embedRendered.html]
      .filter(Boolean)
      .join('\n');

    const outboundLinks = extractOutboundLinks(contentHtml, sourceSiteUrl);
    const title = generateCleanSocialTitle('', rawText, outboundLinks);
    const summaryText = rawText
      ? embedRendered.summarySuffix
        ? `${rawText} — ${embedRendered.summarySuffix}`
        : rawText
      : embedRendered.summarySuffix || title;
    const summary = extractPlainTextSummary(summaryText, 340);

    const rawDate = p.record.createdAt || p.indexedAt;
    const publishedAt =
      rawDate && !Number.isNaN(Date.parse(rawDate))
        ? new Date(rawDate).toISOString()
        : new Date().toISOString();

    posts.push({
      guid: p.uri,
      title,
      url: postUrl,
      author: displayName,
      published_at: publishedAt,
      summary,
      content_html: contentHtml || null,
      outbound_links: outboundLinks,
    });
  }

  return { feedTitle, posts };
}

const SITEMAP_MAX_POSTS = 12;
const SITEMAP_FETCH_CONCURRENCY = 4;
const SITEMAP_UTILITY_PATH_RE =
  /^\/(?:$|archive|archives|authors?|subscribe|signup|login|about|contact|privacy|terms|tags?|categor(?:y|ies)|search|feed|rss|sitemap|wp-admin|wp-content)(?:\/|$)/i;

function isSitemapXml(xml: string, feedUrl?: string): boolean {
  const head = xml.slice(0, 1200);
  if (/<(?:urlset|sitemapindex)\b/i.test(head)) {
    return true;
  }
  return Boolean(feedUrl && /\/sitemap\.xml(?:\?|$)/i.test(feedUrl) && /<loc>/i.test(head));
}

interface SitemapEntry {
  loc: string;
  lastmod: string | null;
  pubDate: string | null;
  newsTitle: string | null;
}

function extractSitemapEntries(xml: string): SitemapEntry[] {
  const $ = cheerio.load(xml, { xmlMode: true });
  const entries: SitemapEntry[] = [];

  $('url').each((_, el) => {
    const $el = $(el);
    const loc = $el.find('loc').first().text().trim();
    if (!loc || !/^https?:\/\//i.test(loc)) return;

    let pathname = '/';
    try {
      pathname = new URL(loc).pathname;
    } catch {
      return;
    }

    if (SITEMAP_UTILITY_PATH_RE.test(pathname)) {
      return;
    }

    const lastmod = $el.find('lastmod').first().text().trim() || null;
    const pubDate =
      $el.find('news\\:publication_date, publication_date').first().text().trim() ||
      null;
    const newsTitle =
      $el.find('news\\:title, title').first().text().trim() || null;

    entries.push({ loc, lastmod, pubDate, newsTitle });
  });

  // Prefer explicit article paths (`/p/`, `/posts/`, `/blog/`, `/\d{4}/`) when present
  const articleEntries = entries.filter(
    (e) =>
      Boolean(e.pubDate) ||
      /\/(?:p|posts?|blog|articles?|essays?)\//i.test(e.loc) ||
      /\/\d{4}\/\d{2}\//.test(e.loc)
  );
  const pool = articleEntries.length > 0 ? articleEntries : entries;

  pool.sort((a, b) => {
    const ta = Date.parse(a.pubDate || a.lastmod || '') || 0;
    const tb = Date.parse(b.pubDate || b.lastmod || '') || 0;
    return tb - ta;
  });

  return pool.slice(0, SITEMAP_MAX_POSTS);
}

function extractArticleFromHtml(
  html: string,
  entry: SitemapEntry,
  sourceSiteUrl: string
): ParsedFeedPost | null {
  const $ = cheerio.load(html);

  const ogTitle =
    $('meta[property="og:title"]').attr('content')?.replace(/\s+/g, ' ').trim() ||
    null;
  const h1Title = $('h1').first().text().replace(/\s+/g, ' ').trim() || null;
  const docTitle = $('title').first().text().replace(/\s+/g, ' ').trim() || null;
  const title = entry.newsTitle || ogTitle || h1Title || docTitle || 'Untitled Post';

  const author =
    $('meta[name="author"]').attr('content')?.trim() ||
    $('meta[property="article:author"]').attr('content')?.trim() ||
    null;

  const rawDate =
    entry.pubDate ||
    $('meta[property="article:published_time"]').attr('content')?.trim() ||
    $('time[datetime]').first().attr('datetime')?.trim() ||
    entry.lastmod ||
    null;
  const parsedDate = rawDate ? new Date(rawDate) : null;
  const publishedAt =
    parsedDate && !Number.isNaN(parsedDate.getTime())
      ? parsedDate.toISOString()
      : new Date().toISOString();

  const metaDescription =
    $('meta[property="og:description"]').attr('content')?.trim() ||
    $('meta[name="description"]').attr('content')?.trim() ||
    null;

  const bodySelectors = [
    '#content-blocks',
    '.rendered-post',
    '[data-testid="post-content"]',
    'article',
    '.post-content',
    '.entry-content',
    'main',
  ];

  let contentHtml: string | null = null;
  for (const selector of bodySelectors) {
    const $container = $(selector).first();
    if ($container.length === 0) continue;
    const clone = $container.clone();
    clone
      .find(
        'script, style, noscript, iframe, form, button, nav, footer, [role="complementary"]'
      )
      .remove();
    const inner = clone.html()?.trim();
    if (inner && clone.text().replace(/\s+/g, ' ').trim().length >= 80) {
      contentHtml = inner;
      break;
    }
  }

  const summary =
    extractPlainTextSummary(metaDescription || contentHtml, 280) ?? null;
  const outboundLinks = extractOutboundLinks(contentHtml, sourceSiteUrl);

  return {
    guid: entry.loc,
    title,
    url: entry.loc,
    author,
    published_at: publishedAt,
    summary,
    content_html: contentHtml,
    outbound_links: outboundLinks,
  };
}

async function parseSitemapFeed(
  xml: string,
  sitemapUrl: string,
  sourceSiteUrl: string
): Promise<ParsedFeedResult> {
  const entries = extractSitemapEntries(xml);
  const posts: ParsedFeedPost[] = [];

  for (let i = 0; i < entries.length; i += SITEMAP_FETCH_CONCURRENCY) {
    const batch = entries.slice(i, i + SITEMAP_FETCH_CONCURRENCY);
    const settled = await Promise.all(
      batch.map(async (entry) => {
        try {
          const page = await fetchPageHtml(entry.loc);
          if (!page) return null;
          return extractArticleFromHtml(page.html, entry, sourceSiteUrl);
        } catch {
          return null;
        }
      })
    );
    for (const post of settled) {
      if (post) posts.push(post);
    }
  }

  let feedTitle: string | null = null;
  try {
    const home = await fetchPageHtml(sourceSiteUrl || sitemapUrl);
    if (home) {
      const $ = cheerio.load(home.html);
      feedTitle =
        $('meta[property="og:site_name"]').attr('content')?.trim() ||
        $('title').first().text().replace(/\s+/g, ' ').trim() ||
        null;
    }
  } catch {
    // Optional title lookup
  }

  return { feedTitle, posts };
}

export async function fetchAndParseFeed(
  feedUrl: string,
  sourceSiteUrl: string,
  options?: { sourceType?: DispatchSourceType }
): Promise<ParsedFeedResult> {
  // V1.5+: Upgrade Bluesky feeds to the public AppView API so quote posts, link cards,
  // and images render in full instead of "[contains quote post or other embedded content]"
  const bskyActor = extractBlueskyActor(feedUrl, sourceSiteUrl);
  if (bskyActor) {
    try {
      const apiResult = await fetchBlueskyAuthorFeed(bskyActor, sourceSiteUrl);
      if (apiResult) {
        return apiResult;
      }
    } catch {
      // Fall through cleanly to Bluesky's RSS XML endpoint if AppView API is unreachable
    }
  }

  const xml = await fetchFeedXml(feedUrl);
  if (isSitemapXml(xml, feedUrl)) {
    return await parseSitemapFeed(xml, feedUrl, sourceSiteUrl);
  }

  const feed = await rssParser.parseString(xml);
  const posts: ParsedFeedPost[] = [];

  const effectiveSourceType =
    options?.sourceType ?? detectSourceTypeFromUrl(sourceSiteUrl, feedUrl);
  const isSocial = effectiveSourceType === 'social';

  for (const item of feed.items ?? []) {
    const url = item.link?.trim();
    if (!url) continue;

    const guid = (item.guid ?? item.id ?? url).trim();
    const rawTitle = (item.title ?? '').replace(/\s+/g, ' ').trim();
    const contentHtml =
      item['content:encoded']?.trim() ||
      item.content?.trim() ||
      item.summary?.trim() ||
      null;

    const plainBody =
      extractPlainTextSummary(
        item.contentSnippet ?? item.summary ?? contentHtml,
        600
      ) ?? '';

    // V1.5: Filter out @-replies on Bluesky / Threads / X feeds
    if (isSocial && isSocialReplyPost(rawTitle, plainBody)) {
      continue;
    }

    const summary =
      extractPlainTextSummary(
        item.contentSnippet ?? item.summary ?? contentHtml,
        isSocial ? 320 : 280
      ) ?? null;

    const outboundLinks = extractOutboundLinks(contentHtml, sourceSiteUrl);

    const title = isSocial
      ? generateCleanSocialTitle(rawTitle, plainBody, outboundLinks)
      : rawTitle || 'Untitled Post';

    posts.push({
      guid,
      title,
      url,
      author: normalizeAuthor(item),
      published_at: normalizePublishedAt(item),
      summary,
      content_html: contentHtml,
      outbound_links: outboundLinks,
    });
  }

  return {
    feedTitle: feed.title?.trim() ?? null,
    posts,
  };
}

export interface DiscoveredFeedInfo {
  feedUrl: string | null;
  siteTitle: string | null;
  siteUrl: string | null;
  sourceType?: DispatchSourceType;
}

function deriveHomeUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const segments = parsed.pathname.split('/').filter(Boolean);

    // Bluesky: preserve per-handle profile URL (so multiple Bluesky VIPs don't collide on site_url)
    if (host === 'bsky.app' && segments[0] === 'profile' && segments[1]) {
      return `https://bsky.app/profile/${segments[1]}`;
    }

    // Threads / Medium / Substack / Mastodon @handle profiles
    if (
      (host === 'threads.net' ||
        host === 'threads.com' ||
        host === 'medium.com' ||
        host === 'substack.com') &&
      segments[0]?.startsWith('@')
    ) {
      return `${parsed.origin}/${segments[0]}`;
    }

    // X / Twitter / Nitter / XCancel handle profiles
    if (
      (host === 'x.com' ||
        host === 'twitter.com' ||
        host === 'xcancel.com' ||
        host.startsWith('nitter.')) &&
      segments[0] &&
      !/^(?:home|explore|search|i|intent|notifications|messages|settings)$/i.test(
        segments[0]
      )
    ) {
      return `${parsed.origin}/${segments[0]}`;
    }

    // Generic Mastodon / Fediverse profile (`/@handle`)
    if (segments[0]?.startsWith('@')) {
      return `${parsed.origin}/${segments[0].replace(/\.rss$/i, '')}`;
    }

    return `${parsed.origin}/`;
  } catch {
    return rawUrl;
  }
}

/**
 * Server-side RSS/Atom auto-discovery (zero CORS proxy dependency).
 * Supports native Bluesky (`/profile/<handle>/rss`), Mastodon (`/@handle.rss`),
 * `<link rel="alternate">`, `og:site_name`, `<title>`, and common feed paths.
 */
export async function discoverFeedFromUrl(
  rawUrl: string
): Promise<DiscoveredFeedInfo> {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { feedUrl: null, siteTitle: null, siteUrl: null };
  const normalizedInput = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let parsedInput: URL;
  try {
    parsedInput = new URL(normalizedInput);
    if (parsedInput.protocol !== 'http:' && parsedInput.protocol !== 'https:') {
      return { feedUrl: null, siteTitle: null, siteUrl: null };
    }
  } catch {
    return { feedUrl: null, siteTitle: null, siteUrl: null };
  }

  const host = parsedInput.hostname.toLowerCase().replace(/^www\./, '');
  const segments = parsedInput.pathname.split('/').filter(Boolean);
  const homeUrl = deriveHomeUrl(parsedInput.toString());

  // Fast-path 1: Native Bluesky profile/post URL -> `https://bsky.app/profile/<handle>/rss`
  if (host === 'bsky.app' && segments[0] === 'profile' && segments[1]) {
    const handle = segments[1];
    const profileUrl = `https://bsky.app/profile/${handle}`;
    const bskyFeedUrl = `${profileUrl}/rss`;
    let bskyTitle = `@${handle}`;

    try {
      const xml = await fetchFeedXml(bskyFeedUrl);
      const titleMatch = xml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      if (titleMatch?.[1]) {
        const cleaned = titleMatch[1]
          .replace(/<!\[CDATA\[|\]\]>/g, '')
          .replace(/\s+/g, ' ')
          .trim();
        if (cleaned) bskyTitle = cleaned;
      }
    } catch {
      // Still return the canonical Bluesky RSS endpoint even if preview timed out
    }

    return {
      feedUrl: bskyFeedUrl,
      siteTitle: bskyTitle,
      siteUrl: profileUrl,
      sourceType: 'social',
    };
  }

  // Fast-path 2: Mastodon / Fediverse profile (`/@handle`) -> `/@handle.rss`
  if (
    segments.length >= 1 &&
    segments[0].startsWith('@') &&
    host !== 'medium.com' &&
    host !== 'substack.com' &&
    host !== 'threads.net' &&
    host !== 'threads.com'
  ) {
    const cleanHandle = segments[0].replace(/\.rss$/i, '');
    const profileUrl = `${parsedInput.origin}/${cleanHandle}`;
    const rssCandidate = `${profileUrl}.rss`;
    try {
      const probe = await fetch(rssCandidate, {
        method: 'GET',
        redirect: 'follow',
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(6_000),
      });
      if (probe.ok) {
        const preview = (await probe.text()).slice(0, 800);
        if (/<(rss|feed)\b/i.test(preview)) {
          const titleMatch = preview.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
          const feedTitle = titleMatch
            ? titleMatch[1]
                .replace(/<!\[CDATA\[|\]\]>/g, '')
                .replace(/\s+/g, ' ')
                .trim()
            : cleanHandle;
          return {
            feedUrl: probe.url || rssCandidate,
            siteTitle: feedTitle || cleanHandle,
            siteUrl: profileUrl,
            sourceType: 'social',
          };
        }
      }
    } catch {
      // Fall through to standard discovery
    }
  }

  const feedTypes = new Set([
    'application/rss+xml',
    'application/atom+xml',
    'application/xml',
    'text/xml',
  ]);

  const extractFromHtml = (html: string, baseUrl: string) => {
    const $ = cheerio.load(html);
    const ogSiteName =
      $('meta[property="og:site_name"]')
        .attr('content')
        ?.replace(/\s+/g, ' ')
        .trim() || null;
    const pageTitle =
      $('title').first().text().replace(/\s+/g, ' ').trim() || null;
    const siteTitle = ogSiteName || pageTitle;

    let foundFeed: string | null = null;
    $('link[rel~="alternate"][href]').each((_, el) => {
      if (foundFeed) return;
      const type = $(el).attr('type')?.toLowerCase().split(';')[0]?.trim();
      const href = $(el).attr('href')?.trim();
      if (type && feedTypes.has(type) && href && !/\/comments\/feed\/?$/i.test(href)) {
        try {
          foundFeed = new URL(href, baseUrl).toString();
        } catch {
          // Ignore malformed relative href
        }
      }
    });

    return { feedUrl: foundFeed, siteTitle };
  };

  let bestTitle: string | null = null;
  let resolvedHome = homeUrl;

  try {
    const res = await fetch(parsedInput.toString(), {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(BLOGROLL_TIMEOUT_MS),
    });

    if (res.ok) {
      const finalUrl = res.url || parsedInput.toString();
      resolvedHome = deriveHomeUrl(finalUrl);
      const body = await res.text();

      if (/^\s*<\?xml/i.test(body) || /<(rss|feed)\b/i.test(body.slice(0, 600))) {
        const titleMatch = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        const feedTitle = titleMatch
          ? titleMatch[1]
              .replace(/<!\[CDATA\[|\]\]>/g, '')
              .replace(/\s+/g, ' ')
              .trim()
          : null;
        return {
          feedUrl: finalUrl,
          siteTitle: feedTitle || null,
          siteUrl: resolvedHome,
          sourceType: detectSourceTypeFromUrl(resolvedHome, finalUrl),
        };
      }

      const fromInput = extractFromHtml(body, finalUrl);
      bestTitle = fromInput.siteTitle;
      if (fromInput.feedUrl) {
        return {
          feedUrl: fromInput.feedUrl,
          siteTitle: bestTitle,
          siteUrl: resolvedHome,
          sourceType: detectSourceTypeFromUrl(resolvedHome, fromInput.feedUrl),
        };
      }

      // If input was a deep article URL, also inspect the publication homepage
      if (finalUrl !== resolvedHome) {
        const homePage = await fetchPageHtml(resolvedHome);
        if (homePage) {
          const fromHome = extractFromHtml(homePage.html, homePage.finalUrl);
          bestTitle = fromHome.siteTitle || bestTitle;
          if (fromHome.feedUrl) {
            const finalHome = deriveHomeUrl(homePage.finalUrl);
            return {
              feedUrl: fromHome.feedUrl,
              siteTitle: bestTitle,
              siteUrl: finalHome,
              sourceType: detectSourceTypeFromUrl(finalHome, fromHome.feedUrl),
            };
          }
        }
      }
    }
  } catch {
    // Fall through to common feed endpoint probes
  }

  const commonPaths = [
    '/feed/',
    '/feed',
    '/rss.xml',
    '/atom.xml',
    '/index.xml',
    '/feeds/posts/default',
  ];

  for (const path of commonPaths) {
    try {
      const candidate = new URL(path, resolvedHome).toString();
      const probe = await fetch(candidate, {
        method: 'GET',
        redirect: 'follow',
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(6_000),
      });
      if (!probe.ok) continue;
      const contentType = probe.headers.get('content-type')?.toLowerCase() ?? '';
      const preview = (await probe.text()).slice(0, 800);
      if (
        contentType.includes('xml') ||
        contentType.includes('rss') ||
        contentType.includes('atom') ||
        /<(rss|feed)\b/i.test(preview)
      ) {
        const titleMatch = preview.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        const feedTitle = titleMatch
          ? titleMatch[1]
              .replace(/<!\[CDATA\[|\]\]>/g, '')
              .replace(/\s+/g, ' ')
              .trim()
          : null;
        const foundUrl = probe.url || candidate;
        return {
          feedUrl: foundUrl,
          siteTitle: bestTitle || feedTitle || null,
          siteUrl: resolvedHome,
          sourceType: detectSourceTypeFromUrl(resolvedHome, foundUrl),
        };
      }
    } catch {
      // Ignore probe timeout/errors
    }
  }

  // Fallback: probe `/sitemap.xml` for public non-RSS publications (e.g. Beehiiv without RSS enabled)
  try {
    const sitemapCandidate = new URL('/sitemap.xml', resolvedHome).toString();
    const probe = await fetch(sitemapCandidate, {
      method: 'GET',
      redirect: 'follow',
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(6_000),
    });
    if (probe.ok) {
      const xml = await probe.text();
      if (isSitemapXml(xml, sitemapCandidate) && extractSitemapEntries(xml).length > 0) {
        const foundUrl = probe.url || sitemapCandidate;
        return {
          feedUrl: foundUrl,
          siteTitle: bestTitle,
          siteUrl: resolvedHome,
          sourceType: detectSourceTypeFromUrl(resolvedHome, foundUrl),
        };
      }
    }
  } catch {
    // Ignore sitemap probe timeout/errors
  }

  return {
    feedUrl: null,
    siteTitle: bestTitle,
    siteUrl: resolvedHome,
    sourceType: detectSourceTypeFromUrl(resolvedHome, parsedInput.toString()),
  };
}
