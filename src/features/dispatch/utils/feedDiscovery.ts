import { createClient } from '@/lib/supabase/client';

/**
 * URL normalization and RSS/Atom feed discovery for Rock The Western World's
 * `/dispatch` client.
 * Prefers our own `dispatch-ingest` Supabase Edge Function (`{ discoverUrl }`)
 * for fast, reliable server-side discovery with zero CORS proxy flakiness, and
 * falls back gracefully to `api.allorigins.win` if the Edge Function hasn't
 * been redeployed with `discoverUrl` support yet.
 */

export function normalizeHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Derives a clean publication homepage URL from any shared article URL
 * (e.g. `https://writer.substack.com/p/essay` → `https://writer.substack.com/`),
 * preserving author-scoped paths on multi-author hosts like `medium.com/@author`.
 */
export function deriveSiteHomeUrl(raw: string): string | null {
  const normalized = normalizeHttpUrl(raw);
  if (!normalized) return null;
  try {
    const parsed = new URL(normalized);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const segments = parsed.pathname.split('/').filter(Boolean);

    if (
      (host === 'medium.com' || host === 'substack.com') &&
      segments[0]?.startsWith('@')
    ) {
      return `${parsed.origin}/${segments[0]}/`;
    }

    return `${parsed.origin}/`;
  } catch {
    return normalized;
  }
}

export function extractHostnameLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export interface BrowserFeedDiscoveryResult {
  feedUrl: string | null;
  siteTitle: string | null;
  siteUrl: string | null;
}

const FEED_MIME_TYPES = new Set([
  'application/rss+xml',
  'application/atom+xml',
  'application/xml',
  'text/xml',
]);

async function fetchViaProxy(
  targetUrl: string,
  timeoutMs = 9000
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`;
    const res = await fetch(proxyUrl, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function extractFeedAndTitleFromHtml(
  html: string,
  pageUrl: string,
  preferSiteName: boolean
): { feedUrl: string | null; siteTitle: string | null } {
  if (typeof DOMParser === 'undefined') {
    return { feedUrl: null, siteTitle: null };
  }

  const doc = new DOMParser().parseFromString(html, 'text/html');
  const ogSiteName =
    doc
      .querySelector('meta[property="og:site_name"]')
      ?.getAttribute('content')
      ?.replace(/\s+/g, ' ')
      .trim() || null;
  const pageTitle =
    doc.querySelector('title')?.textContent?.replace(/\s+/g, ' ').trim() ||
    null;
  const siteTitle = preferSiteName
    ? ogSiteName || pageTitle
    : ogSiteName || pageTitle;

  const alternateLinks = Array.from(
    doc.querySelectorAll('link[rel~="alternate"][href]')
  );

  for (const linkEl of alternateLinks) {
    const typeAttr = linkEl
      .getAttribute('type')
      ?.toLowerCase()
      .split(';')[0]
      ?.trim();
    const hrefAttr = linkEl.getAttribute('href')?.trim();
    if (typeAttr && FEED_MIME_TYPES.has(typeAttr) && hrefAttr) {
      // Skip WordPress comment feeds when looking for the main blog feed
      if (/\/comments\/feed\/?$/i.test(hrefAttr)) continue;
      try {
        return {
          feedUrl: new URL(hrefAttr, pageUrl).toString(),
          siteTitle,
        };
      } catch {
        // Ignore malformed relative href
      }
    }
  }

  return { feedUrl: null, siteTitle };
}

/**
 * Attempts to auto-detect an RSS/Atom `<link rel="alternate">` and publication
 * title from any blog homepage or shared article URL in the browser.
 */
export async function discoverFeedInBrowser(
  rawUrl: string
): Promise<BrowserFeedDiscoveryResult> {
  const normalizedInputUrl = normalizeHttpUrl(rawUrl);
  if (!normalizedInputUrl) {
    return { feedUrl: null, siteTitle: null, siteUrl: null };
  }

  const homeUrl = deriveSiteHomeUrl(normalizedInputUrl) || normalizedInputUrl;

  // 1. Primary path: reliable server-side discovery via Supabase Edge Function (no CORS proxy timeouts)
  try {
    const supabase = createClient();
    const { data, error } = await supabase.functions.invoke('dispatch-ingest', {
      body: { discoverUrl: normalizedInputUrl },
    });
    if (!error && data && data.mode === 'discover') {
      return {
        feedUrl: typeof data.feedUrl === 'string' ? data.feedUrl : null,
        siteTitle: typeof data.siteTitle === 'string' ? data.siteTitle : null,
        siteUrl: typeof data.siteUrl === 'string' ? data.siteUrl : homeUrl,
      };
    }
  } catch {
    // Fall through to client-side proxy fallback if Edge Function isn't updated yet
  }

  const isDeepPath = normalizedInputUrl !== homeUrl;

  const html = await fetchViaProxy(normalizedInputUrl);
  if (html) {
    // If the user pasted a direct RSS/Atom XML URL
    if (/^\s*<\?xml/i.test(html) || /<(rss|feed)\b/i.test(html.slice(0, 600))) {
      const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const cleanedTitle = titleMatch
        ? titleMatch[1]
            .replace(/<!\[CDATA\[|\]\]>/g, '')
            .replace(/\s+/g, ' ')
            .trim()
        : null;
      return {
        feedUrl: normalizedInputUrl,
        siteTitle: cleanedTitle || null,
        siteUrl: homeUrl,
      };
    }

    const fromInput = extractFeedAndTitleFromHtml(
      html,
      normalizedInputUrl,
      isDeepPath
    );
    if (fromInput.feedUrl) {
      return {
        feedUrl: fromInput.feedUrl,
        siteTitle: fromInput.siteTitle,
        siteUrl: homeUrl,
      };
    }

    // If shared URL was an article page without <link rel="alternate">, also check homepage
    if (isDeepPath) {
      const homeHtml = await fetchViaProxy(homeUrl, 7000);
      if (homeHtml) {
        const fromHome = extractFeedAndTitleFromHtml(homeHtml, homeUrl, false);
        if (fromHome.feedUrl) {
          return {
            feedUrl: fromHome.feedUrl,
            siteTitle: fromHome.siteTitle || fromInput.siteTitle,
            siteUrl: homeUrl,
          };
        }
      }
    }
  }

  // Probe the most common RSS/Atom endpoints against the publication root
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
      const candidateUrl = new URL(path, homeUrl).toString();
      const body = await fetchViaProxy(candidateUrl, 5000);
      if (body && /<(rss|feed)\b/i.test(body.slice(0, 600))) {
        const titleMatch = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        const feedTitle = titleMatch
          ? titleMatch[1]
              .replace(/<!\[CDATA\[|\]\]>/g, '')
              .replace(/\s+/g, ' ')
              .trim()
          : null;
        return {
          feedUrl: candidateUrl,
          siteTitle: feedTitle || null,
          siteUrl: homeUrl,
        };
      }
    } catch {
      // Ignore individual probe errors
    }
  }

  return { feedUrl: null, siteTitle: null, siteUrl: homeUrl };
}
