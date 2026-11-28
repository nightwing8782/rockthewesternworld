/**
 * Shared editorial link formatting utilities for ArticleReaderModal ("External
 * Links Referenced") and DiscoveryRadar ("Sample Post" cards).
 */

const SLUG_ACRONYMS = new Set([
  'ai',
  'us',
  'usa',
  'uk',
  'eu',
  'un',
  'ceo',
  'cfo',
  'cto',
  'gdp',
  'gop',
  'fbi',
  'cia',
  'nsa',
  'doj',
  'sec',
  'ftc',
  'fcc',
  'fda',
  'cdc',
  'irs',
  'nato',
  'nasa',
  'nyt',
  'wsj',
  'npr',
  'bbc',
  'cnn',
  'cnbc',
  'wired',
  'chips',
  'nvidia',
  'intel',
  'spacex',
  'h20',
  'h200',
]);

/**
 * Derives a clean, human-readable article headline from a descriptive URL slug
 * (e.g. `.../trump-america-capitalism-rich-politics.html` -> `Trump America Capitalism Rich Politics`),
 * skipping date segments, generic route names, and trailing opaque hash IDs.
 */
export function deriveReadableUrlTitle(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    const segments = parsed.pathname
      .split('/')
      .map((s) => decodeURIComponent(s).trim())
      .filter(Boolean);

    if (segments.length === 0) return null;

    for (let i = segments.length - 1; i >= 0; i -= 1) {
      let seg = segments[i]
        .replace(/\.(?:html?|php|aspx?|shtml)$/i, '')
        .trim();

      if (!seg || /^\d+$/.test(seg)) continue;
      if (
        /^(?:index|story|article|articles|news|post|posts|status|watch|p|s|opinion|politics|tech|business|world|us|china|topics|opa|pr)$/i.test(
          seg
        )
      ) {
        continue;
      }
      if (seg.startsWith('@')) return seg;

      seg = seg
        .replace(/-[a-f0-9]{7,}$/i, '')
        .replace(/-\d{6,}$/i, '')
        .replace(/-\d{4}-\d{2}-\d{2}$/i, '')
        .replace(/^\d{4}-\d{2}-\d{2}-/, '');

      const words = seg.split(/[-_]+/).filter(Boolean);
      if (words.length < 3) continue;

      return words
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
            /^(?:a|an|and|as|at|by|for|from|in|into|of|on|or|over|the|to|with)$/i.test(
              lower
            )
          ) {
            return lower;
          }
          return lower.charAt(0).toUpperCase() + lower.slice(1);
        })
        .join(' ')
        .slice(0, 140);
    }

    const handle = segments.find((s) => s.startsWith('@'));
    if (handle) return handle;

    return null;
  } catch {
    return null;
  }
}

/**
 * Formats a Discovery Radar candidate's sample link into a clean clickable title
 * plus an optional contextual subtitle (either full sentence context or the anchor phrase).
 */
export function formatRadarSampleLink(params: {
  samplePostUrl: string;
  sampleTitle: string | null;
  domain: string;
}): { headline: string; contextLine: string | null } {
  const slugTitle = deriveReadableUrlTitle(params.samplePostUrl);
  const rawNote = params.sampleTitle?.replace(/\s+/g, ' ').trim() || null;

  if (!rawNote) {
    return {
      headline: slugTitle || params.samplePostUrl,
      contextLine: null,
    };
  }

  // If rawNote looks like a full sentence context (long or ends with punctuation),
  // show the readable slug headline above and the full sentence underneath.
  const looksLikeSentence =
    rawNote.length > 75 || /[.!?]["”’']?$/.test(rawNote);

  if (slugTitle) {
    const sameAsSlug =
      rawNote.toLowerCase().replace(/[^a-z0-9]+/g, '') ===
      slugTitle.toLowerCase().replace(/[^a-z0-9]+/g, '');

    if (sameAsSlug) {
      return { headline: slugTitle, contextLine: null };
    }

    if (looksLikeSentence) {
      return {
        headline: slugTitle,
        contextLine: `“${rawNote}”`,
      };
    }

    return {
      headline: slugTitle,
      contextLine: `Linked as “${rawNote}”`,
    };
  }

  // No descriptive slug (e.g. homepage or opaque social post ID)
  if (looksLikeSentence) {
    return {
      headline: params.domain,
      contextLine: `“${rawNote}”`,
    };
  }

  return {
    headline: rawNote,
    contextLine: null,
  };
}
