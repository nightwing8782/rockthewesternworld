import * as cheerio from 'cheerio';
import Parser from 'rss-parser';
import type { DispatchOutboundLink } from '@/types/dispatch';

const USER_AGENT =
  'RockTheWesternWorldDispatch/1.0 (+https://rockthewesternworld.com)';

const FETCH_TIMEOUT_MS = 15_000;

/**
 * High-noise utility, social, shopping, and image-hosting domains excluded
 * from Discovery Radar outbound-link extraction.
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
  'wp.com',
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
]);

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

export function isIgnoredDiscoveryDomain(domain: string): boolean {
  const clean = domain.toLowerCase().replace(/^www\./, '');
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

  if (text.length <= maxLength) {
    return text;
  }

  const truncated = text.slice(0, maxLength);
  const lastSpace = truncated.lastIndexOf(' ');
  return `${(lastSpace > 120 ? truncated.slice(0, lastSpace) : truncated).trim()}…`;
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
    const rawHref = $(el).attr('href')?.trim();
    if (!rawHref) return;
    if (
      rawHref.startsWith('#') ||
      rawHref.startsWith('mailto:') ||
      rawHref.startsWith('tel:') ||
      rawHref.startsWith('javascript:')
    ) {
      return;
    }

    let resolvedUrl: URL;
    try {
      resolvedUrl = new URL(rawHref, sourceSiteUrl);
    } catch {
      return;
    }

    if (resolvedUrl.protocol !== 'http:' && resolvedUrl.protocol !== 'https:') {
      return;
    }

    const domain = resolvedUrl.hostname.toLowerCase().replace(/^www\./, '');

    if (
      sourceDomain &&
      (domain === sourceDomain || domain.endsWith(`.${sourceDomain}`))
    ) {
      return;
    }

    if (isIgnoredDiscoveryDomain(domain)) {
      return;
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

    const normalizedUrl = resolvedUrl.toString();
    if (seenUrls.has(normalizedUrl)) {
      return;
    }
    seenUrls.add(normalizedUrl);

    const anchorText = $(el).text().replace(/\s+/g, ' ').trim();
    links.push({
      url: normalizedUrl,
      domain,
      anchor_text: anchorText ? anchorText.slice(0, 160) : null,
    });
  });

  return links;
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

const MAX_REDIRECTS = 5;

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

export async function fetchAndParseFeed(
  feedUrl: string,
  sourceSiteUrl: string
): Promise<ParsedFeedResult> {
  const xml = await fetchFeedXml(feedUrl);
  const feed = await rssParser.parseString(xml);
  const posts: ParsedFeedPost[] = [];

  for (const item of feed.items ?? []) {
    const url = item.link?.trim();
    if (!url) continue;

    const guid = (item.guid ?? item.id ?? url).trim();
    const title = (item.title ?? 'Untitled Post').trim();
    const contentHtml =
      item['content:encoded']?.trim() ||
      item.content?.trim() ||
      item.summary?.trim() ||
      null;

    const summary =
      extractPlainTextSummary(
        item.contentSnippet ?? item.summary ?? contentHtml
      ) ?? null;

    const outboundLinks = extractOutboundLinks(contentHtml, sourceSiteUrl);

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
