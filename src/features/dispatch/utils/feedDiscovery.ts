/**
 * Browser-safe URL normalization and best-effort RSS/Atom feed discovery for
 * Rock The Western World's static-exported `/dispatch` client.
 * Uses the `api.allorigins.win` proxy already allowlisted in `public/.htaccess`
 * and degrades gracefully to manual feed entry when a remote site blocks proxies.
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
}

const FEED_MIME_TYPES = new Set([
  'application/rss+xml',
  'application/atom+xml',
  'application/xml',
  'text/xml',
]);

async function fetchViaProxy(targetUrl: string, timeoutMs = 9000): Promise<string | null> {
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

/**
 * Attempts to auto-detect an RSS/Atom `<link rel="alternate">` and `<title>`
 * from a website's HTML in the browser.
 */
export async function discoverFeedInBrowser(
  rawSiteUrl: string
): Promise<BrowserFeedDiscoveryResult> {
  const normalizedSiteUrl = normalizeHttpUrl(rawSiteUrl);
  if (!normalizedSiteUrl) {
    return { feedUrl: null, siteTitle: null };
  }

  const html = await fetchViaProxy(normalizedSiteUrl);
  if (!html) {
    return { feedUrl: null, siteTitle: null };
  }

  // If the user pasted a direct RSS/Atom URL into the site field
  if (/^\s*<\?xml/i.test(html) || /<(rss|feed)\b/i.test(html.slice(0, 600))) {
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const cleanedTitle = titleMatch
      ? titleMatch[1].replace(/<!\[CDATA\[|\]\]>/g, '').replace(/\s+/g, ' ').trim()
      : null;
    return {
      feedUrl: normalizedSiteUrl,
      siteTitle: cleanedTitle || null,
    };
  }

  if (typeof DOMParser === 'undefined') {
    return { feedUrl: null, siteTitle: null };
  }

  const doc = new DOMParser().parseFromString(html, 'text/html');
  const siteTitle =
    doc.querySelector('title')?.textContent?.replace(/\s+/g, ' ').trim() || null;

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
      try {
        return {
          feedUrl: new URL(hrefAttr, normalizedSiteUrl).toString(),
          siteTitle,
        };
      } catch {
        // Ignore malformed relative href
      }
    }
  }

  // Probe the most common feed endpoints
  const commonPaths = ['/feed/', '/rss.xml', '/atom.xml', '/feeds/posts/default'];
  for (const path of commonPaths) {
    try {
      const candidateUrl = new URL(path, normalizedSiteUrl).toString();
      const body = await fetchViaProxy(candidateUrl, 5000);
      if (body && /<(rss|feed)\b/i.test(body.slice(0, 600))) {
        return { feedUrl: candidateUrl, siteTitle };
      }
    } catch {
      // Ignore individual probe errors
    }
  }

  return { feedUrl: null, siteTitle };
}
