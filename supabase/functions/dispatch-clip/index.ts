import * as cheerio from 'npm:cheerio@1.2.0';
import {
  createAdminSupabaseClient,
  verifyDispatchAccess,
} from '../_shared/auth.ts';
import { handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';
import {
  extractOutboundLinks,
  extractPlainTextSummary,
  isSameSiteDomain,
  normalizeDomain,
} from '../_shared/feed-parser.ts';

interface ClipPayload {
  url: string;
  title?: string | null;
  author?: string | null;
  siteName?: string | null;
  publishedAt?: string | null;
  summary?: string | null;
  contentHtml?: string | null;
  autoStar?: boolean;
}

const KNOWN_PUBLICATION_NAMES: Record<string, string> = {
  'nytimes.com': 'The New York Times',
  'theatlantic.com': 'The Atlantic',
  'vanityfair.com': 'Vanity Fair',
  'newyorker.com': 'The New Yorker',
  'wired.com': 'WIRED',
  'harpers.org': "Harper's Magazine",
  'theparisreview.org': 'The Paris Review',
  'nybooks.com': 'The New York Review of Books',
  'nationalgeographic.com': 'National Geographic',
  'foreignpolicy.com': 'Foreign Policy',
  'puck.news': 'Puck',
  'writersdigest.com': "Writer's Digest",
  'kentucky.com': 'Lexington Herald-Leader',
  '177milkstreet.com': "Christopher Kimball's Milk Street",
  'americastestkitchen.com': "Cook's Illustrated",
  'medium.com': 'Medium',
};

interface RelatedStoryItem {
  label: string;
  href: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeForCompare(value: string): string {
  return value
    .toLowerCase()
    .replace(/[‘’'“”"]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function countEditorialParagraphs(
  $: cheerio.CheerioAPI,
  $container: ReturnType<typeof $>
): number {
  let count = 0;
  $container.find('p').each((_, p) => {
    const $p = $(p);
    const txt = $p.text().replace(/\s+/g, ' ').trim();
    if (
      txt.length >= 140 &&
      !/to revisit this article,\s*visit my profile/i.test(txt) &&
      $p.find('a[href*="#intcid="]').length === 0
    ) {
      count += 1;
    }
  });
  return count;
}

function findEnclosingWidgetContainer(
  $: cheerio.CheerioAPI,
  $start: ReturnType<typeof $>,
  maxProseParagraphs = 1
): ReturnType<typeof $> {
  let target = $start;
  let cursor = $start.parent();
  let steps = 0;

  while (cursor.length > 0 && steps < 6) {
    const tag = (cursor.prop('tagName') || '').toLowerCase();
    if (!tag || tag === 'body' || tag === 'html' || tag === 'article' || tag === 'main') {
      break;
    }
    const proseCount = countEditorialParagraphs($, cursor);
    if (proseCount > maxProseParagraphs) {
      break;
    }
    target = cursor;
    cursor = cursor.parent();
    steps += 1;
  }

  return target;
}

const RELATED_HEADING_RE =
  /^(?:you might also like|related stories|related articles|also read|more on this)$/i;

const NOISE_HEADING_RE =
  /^(?:most popular|featured video|comments(?:\s*\(\d+\))?|read more|topics|trending|recommended|more from .+|more great .+ stories|popular in .+)$/i;

const PROMO_LINK_TEXT_RE =
  /(?:sign up|newsletter|in your inbox|preferred source in google|view saved stories|subscribe now|back to top|show more replies)/i;

const STANDALONE_NOISE_TEXT_RE =
  /^(?:to revisit this article,\s*visit my profile[\s\S]*|back to top|show more replies|replying to|want better search results\?.*preferred source.*|in your inbox:.*newsletter.*|\d+\s+(?:seconds?|minutes?|hours?|days?|weeks?|months?)\s+ago)$/i;

function safeRemoveBySelectors(
  $: cheerio.CheerioAPI,
  selectors: string[],
  maxProseParagraphs = 1
): void {
  $(selectors.join(', ')).each((_, el) => {
    const $el = $(el);
    if (countEditorialParagraphs($, $el) <= maxProseParagraphs) {
      $el.remove();
    }
  });
}

function cleanClippedHtml(
  rawHtml: string | null | undefined,
  baseUrl: string,
  articleTitle?: string | null
): { bodyHtml: string | null; fullHtml: string | null } {
  if (!rawHtml?.trim()) return { bodyHtml: null, fullHtml: null };

  const $ = cheerio.load(rawHtml, null, false);

  // 1. Remove executable / non-content tags right away (never strip container if it holds the article)
  $(
    'script, style, noscript, iframe, form, input, button, select, textarea, svg, nav, aside'
  ).remove();
  safeRemoveBySelectors($, ['header', 'footer'], 0);

  // 2. Resolve relative links & images before scanning sections
  $('a[href]').each((_, el) => {
    const raw = $(el).attr('href')?.trim();
    if (!raw) return;
    try {
      const resolved = new URL(raw, baseUrl);
      if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
        $(el).attr('href', resolved.toString());
        $(el).attr('target', '_blank');
        $(el).attr('rel', 'noopener noreferrer');
      } else {
        $(el).removeAttr('href');
      }
    } catch {
      $(el).removeAttr('href');
    }
  });

  $('img[src]').each((_, el) => {
    const raw = $(el).attr('src')?.trim();
    if (!raw) {
      $(el).remove();
      return;
    }
    try {
      const resolved = new URL(raw, baseUrl);
      if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
        $(el).attr('src', resolved.toString());
        $(el).removeAttr('srcset');
      } else {
        $(el).remove();
      }
    } catch {
      $(el).remove();
    }
  });

  // 3. Extract "You Might Also Like" / related links cleanly before stripping recirculation
  const relatedStories: RelatedStoryItem[] = [];
  const seenRelatedUrls = new Set<string>();

  $('h2, h3, h4, h5, p, div, span, strong').each((_, el) => {
    const $el = $(el);
    if ($el.children('div, section, ul, ol, table').length > 0) return;
    const text = $el.text().replace(/\s+/g, ' ').trim();
    if (!RELATED_HEADING_RE.test(text)) return;

    const $box = findEnclosingWidgetContainer($, $el, 1);

    // Prefer list items / paragraphs so plain lead-in text before <a> is preserved
    const itemNodes = $box.find('li, p');
    if (itemNodes.length > 0) {
      itemNodes.each((__, item) => {
        const $item = $(item);
        const $link = $item.find('a[href^="http"]').first();
        if ($link.length === 0) return;
        const href = ($link.attr('href') ?? '').split('#intcid=')[0].trim();
        const label = $item.text().replace(/\s+/g, ' ').trim();
        if (
          !href ||
          !label ||
          label.length < 8 ||
          PROMO_LINK_TEXT_RE.test(label) ||
          seenRelatedUrls.has(href)
        ) {
          return;
        }
        seenRelatedUrls.add(href);
        relatedStories.push({ label: label.slice(0, 180), href });
      });
    } else {
      $box.find('a[href^="http"]').each((__, a) => {
        const $a = $(a);
        const href = ($a.attr('href') ?? '').split('#intcid=')[0].trim();
        const label = $a.text().replace(/\s+/g, ' ').trim();
        if (
          !href ||
          !label ||
          label.length < 8 ||
          PROMO_LINK_TEXT_RE.test(label) ||
          seenRelatedUrls.has(href)
        ) {
          return;
        }
        seenRelatedUrls.add(href);
        relatedStories.push({ label: label.slice(0, 180), href });
      });
    }

    if (countEditorialParagraphs($, $box) <= 1) {
      $box.remove();
    }
  });

  // 4. Identify the opening editorial paragraph so comment/widget pruning NEVER deletes the article body
  const firstProseP = $('p')
    .filter((_, p) => {
      const $p = $(p);
      const txt = $p.text().replace(/\s+/g, ' ').trim();
      return (
        txt.length >= 140 &&
        !/to revisit this article,\s*visit my profile/i.test(txt) &&
        $p.find('a[href*="#intcid="]').length === 0
      );
    })
    .first()
    .get(0);

  // 4b. Strip known magazine chrome, recirculation rails, video widgets, bios, and topic clouds
  // NOTE: Intentionally do NOT match `[class*="paywall"]` because Condé Nast (WIRED, New Yorker,
  // Vanity Fair) wraps unlocked subscriber article paragraphs inside `<div class="paywall">`!
  safeRemoveBySelectors(
    $,
    [
      '[data-testid*="MostPopular" i]',
      '[class*="MostPopular" i]',
      '[data-testid*="Recirc" i]',
      '[class*="Recirc" i]',
      '[data-testid*="FeaturedVideo" i]',
      '[class*="FeaturedVideo" i]',
      '[data-testid*="VideoPlayer" i]',
      '[class*="VideoWrapper" i]',
      '[data-testid*="ContentHeader" i]',
      '[class*="ContentHeader" i]',
      '[data-testid*="TagCloud" i]',
      '[class*="TagCloud" i]',
      '[data-testid*="ContributorBio" i]',
      '[class*="ContributorBio" i]',
      '[class*="AuthorBio" i]',
      '[class*="BioWrapper" i]',
      '[class*="SummaryCollection" i]',
      '[class*="SummaryList" i]',
      '[class*="InlineRecirc" i]',
      '[class*="Newsletter" i]',
      '[class*="ShareTools" i]',
      '[class*="SocialIcons" i]',
    ],
    1
  );

  // 4c. Strip dedicated comment widget containers (only if they do NOT contain the opening article paragraph)
  $(
    [
      '[id*="comment" i]',
      '[class*="comment" i]',
      '[data-testid*="comment" i]',
      '[aria-label*="comment" i]',
      '[id*="viafoura" i]',
      '[class*="viafoura" i]',
      '[class*="vf-" i]',
      '[id*="coral" i]',
      '[class*="coral" i]',
      '[data-testid*="Conversation" i]',
      '[class*="Conversation" i]',
    ].join(', ')
  ).each((_, el) => {
    const $el = $(el);
    if (firstProseP && ($el.is(firstProseP) || $el.find(firstProseP).length > 0)) {
      return;
    }
    $el.remove();
  });

  // 5. Remove multi-paragraph Comments sections (which may contain long reader comments)
  $('h2, h3, h4, h5, p, div, span, strong').each((_, el) => {
    const $el = $(el);
    if ($el.children('div, section, ul, ol, table').length > 0) return;
    const text = $el.text().replace(/\s+/g, ' ').trim();
    if (!/^comments(?:\s*\(\d+\))?$/i.test(text)) return;

    // Walk up to the largest container that does NOT contain the article's opening paragraph
    let target = $el;
    let cursor = $el.parent();
    let steps = 0;
    while (cursor.length > 0 && steps < 8) {
      const tag = (cursor.prop('tagName') || '').toLowerCase();
      if (!tag || tag === 'body' || tag === 'html' || tag === 'article' || tag === 'main') {
        break;
      }
      if (firstProseP && cursor.find(firstProseP).length > 0) {
        break;
      }
      target = cursor;
      cursor = cursor.parent();
      steps += 1;
    }

    // Also remove trailing sibling comment cards if they contain comment-thread markers
    let nextSib = target.next();
    while (nextSib.length > 0) {
      const sibText = nextSib.text();
      const isCommentSibling =
        /(?:to revisit this article,\s*visit my profile|show more replies|replying to|\b\d+\s+(?:hours?|days?)\s+ago\b)/i.test(
          sibText
        );
      if (!isCommentSibling) break;
      const toRemove = nextSib;
      nextSib = nextSib.next();
      toRemove.remove();
    }

    if (!firstProseP || target.find(firstProseP).length === 0) {
      target.remove();
    }
  });

  // 5b. Heading-anchored section removal (handles randomized/hashed CSS classes on Condé Nast, NYT, Atlantic)
  $('h2, h3, h4, h5, p, div, span, strong').each((_, el) => {
    const $el = $(el);
    if ($el.children('div, section, ul, ol, table').length > 0) return;
    const text = $el.text().replace(/\s+/g, ' ').trim();
    if (!NOISE_HEADING_RE.test(text)) return;

    const $widget = findEnclosingWidgetContainer($, $el, 1);
    if (
      countEditorialParagraphs($, $widget) <= 1 &&
      (!firstProseP || $widget.find(firstProseP).length === 0)
    ) {
      $widget.remove();
    }
  });

  // 6. Strip Condé Nast inline recirculation / Read More cards (`#intcid=` tracking links)
  $('a[href*="#intcid="]').each((_, a) => {
    const $a = $(a);
    const $card = findEnclosingWidgetContainer($, $a, 0);
    if (
      countEditorialParagraphs($, $card) === 0 &&
      (!firstProseP || $card.find(firstProseP).length === 0)
    ) {
      $card.remove();
    } else {
      $a.remove();
    }
  });

  // 7. Strip standalone comment / saved-story / Google preferred source housekeeping elements
  $('p, div, span, a, li').each((_, el) => {
    const $el = $(el);
    if ($el.children('p, div, section, article, ul, ol, table').length > 0) {
      return;
    }
    const text = $el.text().replace(/\s+/g, ' ').trim();
    if (text && STANDALONE_NOISE_TEXT_RE.test(text)) {
      $el.remove();
    }
  });

  // 8. Remove duplicate top headline matching the modal header title
  const normalizedTitle = articleTitle ? normalizeForCompare(articleTitle) : '';
  if (normalizedTitle) {
    $('h1, h2').each((_, el) => {
      const $el = $(el);
      const headingNorm = normalizeForCompare($el.text());
      if (
        headingNorm &&
        (headingNorm === normalizedTitle ||
          normalizedTitle.includes(headingNorm) ||
          headingNorm.includes(normalizedTitle))
      ) {
        $el.remove();
      }
    });
  }

  // 9. Remove empty wrapper divs/sections left behind after stripping widgets
  for (let pass = 0; pass < 3; pass += 1) {
    $('div, section, ul, ol, p').each((_, el) => {
      const $el = $(el);
      if (
        $el.find('img, figure, blockquote, hr').length === 0 &&
        $el.text().replace(/\s+/g, '').length === 0
      ) {
        $el.remove();
      }
    });
  }

  let bodyHtml = $.html().trim() || null;

  // 10. Safety fallback: if pruning ever stripped the entire body, fall back to raw paragraphs
  const cleanedTextLen = bodyHtml ? cheerio.load(bodyHtml).text().replace(/\s+/g, ' ').trim().length : 0;
  if (cleanedTextLen < 120) {
    const $fallback = cheerio.load(rawHtml, null, false);
    $fallback('script, style, noscript, iframe, form, button, svg, nav, aside').remove();
    const fallbackHtml = $fallback.html().trim();
    if (fallbackHtml) {
      bodyHtml = fallbackHtml;
    }
  }

  if (!bodyHtml) return { bodyHtml: null, fullHtml: null };

  const curatedRelated = relatedStories.slice(0, 6);
  if (curatedRelated.length === 0) {
    return { bodyHtml, fullHtml: bodyHtml };
  }

  const relatedItemsHtml = curatedRelated
    .map(
      (item) =>
        `<li><a href="${escapeHtml(item.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.label)}</a></li>`
    )
    .join('');

  const relatedBoxHtml = `<div class="dispatch-related-box"><h3>You Might Also Like</h3><ul>${relatedItemsHtml}</ul></div>`;
  return {
    bodyHtml,
    fullHtml: `${bodyHtml}\n${relatedBoxHtml}`,
  };
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  }

  const startedAt = Date.now();

  try {
    const supabase = createAdminSupabaseClient();
    const authError = await verifyDispatchAccess(req, supabase);
    if (authError) return authError;

    const body = (await req.json().catch(() => null)) as ClipPayload | null;
    if (!body || typeof body.url !== 'string' || !body.url.trim()) {
      return jsonResponse(
        { ok: false, error: 'Missing required `url` in clip payload.' },
        400
      );
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(body.url.trim());
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        throw new Error('Only http(s) URLs are supported.');
      }
    } catch {
      return jsonResponse(
        { ok: false, error: 'Invalid http(s) article URL.' },
        400
      );
    }

    // Strip tracking query params for clean canonical URL deduplication
    parsedUrl.hash = '';
    for (const param of [
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'utm_term',
      'utm_content',
      'fbclid',
      'gclid',
      'smid',
      'unlocked_article_code',
    ]) {
      parsedUrl.searchParams.delete(param);
    }
    const canonicalUrl = parsedUrl.toString();
    const domain = parsedUrl.hostname.toLowerCase().replace(/^www\./, '');
    const siteUrl = `${parsedUrl.origin}/`;

    // 1. Find existing matching source by domain, or auto-create a `capture_method = 'clip'` source
    const { data: allSources, error: sourcesErr } = await supabase
      .from('dispatch_sources')
      .select('id, name, site_url, feed_url, capture_method');

    if (sourcesErr) {
      throw new Error(`Failed loading dispatch_sources: ${sourcesErr.message}`);
    }

    type SourceBrief = {
      id: string;
      name: string;
      site_url: string;
      feed_url: string;
      capture_method?: string;
    };

    const sourceList = (allSources ?? []) as SourceBrief[];
    let targetSource = sourceList.find((s) =>
      isSameSiteDomain(domain, normalizeDomain(s.site_url))
    );

    if (!targetSource) {
      const displayName =
        KNOWN_PUBLICATION_NAMES[domain] ||
        body.siteName?.trim() ||
        domain;

      const { data: createdSource, error: createErr } = await supabase
        .from('dispatch_sources')
        .insert({
          name: displayName,
          site_url: siteUrl,
          feed_url: `clip://${domain}`,
          alert_mode: 'daily_digest',
          is_active: true,
          capture_method: 'clip',
        })
        .select('id, name, site_url, feed_url, capture_method')
        .single();

      if (createErr) {
        throw new Error(
          `Failed creating clipped publication source: ${createErr.message}`
        );
      }

      targetSource = createdSource as SourceBrief;
    }

    // 2. Sanitize clipped full-text HTML & extract summary / outbound links
    const title = body.title?.replace(/\s+/g, ' ').trim() || canonicalUrl;
    const author = body.author?.replace(/\s+/g, ' ').trim() || null;
    const { bodyHtml, fullHtml } = cleanClippedHtml(
      body.contentHtml,
      canonicalUrl,
      title
    );
    const cleanedHtml = fullHtml;
    const summary =
      extractPlainTextSummary(body.summary || bodyHtml, 280) || null;
    const outboundLinks = extractOutboundLinks(bodyHtml, siteUrl);
    const publishedAt =
      body.publishedAt && !Number.isNaN(Date.parse(body.publishedAt))
        ? new Date(body.publishedAt).toISOString()
        : new Date().toISOString();
    const shouldStar = body.autoStar !== false;

    // 3. Upsert by canonical URL so re-clipping an article refreshes its full text cleanly
    const { data: existingPost } = await supabase
      .from('dispatch_posts')
      .select('id')
      .eq('url', canonicalUrl)
      .maybeSingle();

    let savedPostId: string;
    let updatedExisting = false;

    if (existingPost) {
      const { error: updateErr } = await supabase
        .from('dispatch_posts')
        .update({
          title,
          author,
          summary,
          content_html: cleanedHtml,
          outbound_links: outboundLinks,
          ...(shouldStar ? { is_starred: true } : {}),
        })
        .eq('id', existingPost.id);

      if (updateErr) {
        throw new Error(
          `Failed updating clipped dispatch_post: ${updateErr.message}`
        );
      }
      savedPostId = existingPost.id;
      updatedExisting = true;
    } else {
      const { data: inserted, error: insertErr } = await supabase
        .from('dispatch_posts')
        .insert({
          source_id: targetSource.id,
          guid: `clip:${canonicalUrl}`,
          title,
          url: canonicalUrl,
          author,
          published_at: publishedAt,
          summary,
          content_html: cleanedHtml,
          outbound_links: outboundLinks,
          is_emailed: true, // Clipped manually by the reader — no need to email back in digest
          is_starred: shouldStar,
        })
        .select('id')
        .single();

      if (insertErr) {
        throw new Error(
          `Failed inserting clipped dispatch_post: ${insertErr.message}`
        );
      }
      savedPostId = inserted.id;
    }

    // 4. Touch source timestamp & record any outbound links on Discovery Radar
    await supabase
      .from('dispatch_sources')
      .update({ last_fetched_at: new Date().toISOString() })
      .eq('id', targetSource.id);

    const subscribedDomains = new Set<string>();
    for (const s of sourceList) {
      const d = normalizeDomain(s.site_url);
      if (d) subscribedDomains.add(d);
    }
    subscribedDomains.add(domain);

    const seenDomains = new Set<string>();
    const freshLinks = outboundLinks.filter((l) => {
      if (seenDomains.has(l.domain)) return false;
      for (const sub of subscribedDomains) {
        if (isSameSiteDomain(l.domain, sub)) return false;
      }
      seenDomains.add(l.domain);
      return true;
    });

    if (freshLinks.length > 0 && !updatedExisting) {
      const candidateDomains = freshLinks.slice(0, 20).map((l) => l.domain);
      const { data: existingCands } = await supabase
        .from('dispatch_candidates')
        .select('id, domain, mention_count')
        .in('domain', candidateDomains);

      const existingMap = new Map(
        (existingCands ?? []).map(
          (c: { id: string; domain: string; mention_count: number }) => [
            c.domain,
            c,
          ]
        )
      );

      const nowIso = new Date().toISOString();
      const toInsert = [];

      for (const link of freshLinks.slice(0, 20)) {
        const existing = existingMap.get(link.domain);
        if (existing) {
          await supabase
            .from('dispatch_candidates')
            .update({
              mention_count: existing.mention_count + 1,
              sample_post_url: link.url,
              sample_title: link.context || link.anchor_text || title,
              found_via_source_id: targetSource.id,
              last_seen_at: nowIso,
            })
            .eq('id', existing.id);
        } else {
          toInsert.push({
            domain: link.domain,
            sample_post_url: link.url,
            sample_title: link.context || link.anchor_text || title,
            found_via_source_id: targetSource.id,
            mention_count: 1,
            status: 'pending',
            last_seen_at: nowIso,
          });
        }
      }

      if (toInsert.length > 0) {
        await supabase.from('dispatch_candidates').insert(toInsert);
      }
    }

    return jsonResponse({
      ok: true,
      postId: savedPostId,
      updatedExisting,
      sourceId: targetSource.id,
      sourceName: targetSource.name,
      title,
      url: canonicalUrl,
      htmlLength: cleanedHtml?.length ?? 0,
      durationMs: Date.now() - startedAt,
    });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      500
    );
  }
});
