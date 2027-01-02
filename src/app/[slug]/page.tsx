export async function generateStaticParams() {
  const slugs = new Set<string>();

  // 1. Fetch only published entries from Supabase
  try {
    const supabase = createStaticClient();
    const { data } = await supabase
      .from('entries')
      .select('slug')
      .eq('status', 'published');
    if (data) {
      data.forEach((item) => {
        if (item.slug) slugs.add(item.slug);
      });
    }
  } catch (e) {}

  // 2. Load from WordPress imported JSON archive
  const archivePath = path.join(process.cwd(), 'public', 'archive', 'imported-entries.json');
  if (fs.existsSync(archivePath)) {
    try {
      const entries: Entry[] = JSON.parse(fs.readFileSync(archivePath, 'utf8'));
      entries.forEach((e) => {
        const isPublished = e.status ? e.status === 'published' : true;
        if (e.slug && isPublished) {
          slugs.add(e.slug);
        }
      });
    } catch (e) {}
  }

  return Array.from(slugs).map((slug) => ({ slug }));
}

import { notFound } from 'next/navigation';
import { createStaticClient } from '@/lib/supabase/server';
import { Entry } from '@/types/database';
import Masthead from '@/components/navigation/Masthead';
import LiveArticleContent from '@/components/article/LiveArticleContent';
import IssuePagination, { AdjacentIssueLink } from '@/components/article/IssuePagination';
import CommentsSection from '@/components/article/CommentsSection';
import DispatchSignup from '@/components/home/DispatchSignup';
import { getPublishedEntries } from '@/lib/entries';
import Link from 'next/link';
import { ArrowLeft, Star, Book, BookOpen, Music, Radio, ChevronRight, GitFork, Compass, Award, Tag } from 'lucide-react';
import type { Metadata } from 'next';
import fs from 'fs';
import path from 'path';

interface PageProps {
  params: Promise<{ slug: string }>;
}

async function getPost(slug: string): Promise<Entry | null> {
  // 1. Check Supabase strictly for published status
  try {
    const supabase = createStaticClient();
    const { data, error } = await supabase
      .from('entries')
      .select('*')
      .eq('slug', slug)
      .eq('status', 'published')
      .single();

    if (!error && data) return data as Entry;
  } catch (err) {}

  // 2. Check local WordPress imported archive
  try {
    const archivePath = path.join(process.cwd(), 'public', 'archive', 'imported-entries.json');
    if (fs.existsSync(archivePath)) {
      const entries: Entry[] = JSON.parse(fs.readFileSync(archivePath, 'utf8'));
      const match = entries.find((e) => e.slug === slug);
      if (match) {
        const isPublished = match.status ? match.status === 'published' : true;
        if (isPublished) return match;
      }
    }
  } catch (e) {}

  return null;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const post = await getPost(slug);

  if (!post) {
    return { title: 'Dispatch Not Found | Rock The Western World' };
  }

  const fullTitle = `${post.title || 'Untitled Entry'} | Rock The Western World`;
  const description =
    post.metadata?.deck ||
    post.metadata?.excerpt ||
    'An essay from Rock The Western World by Dan Billings.';

  return {
    title: fullTitle,
    description,
    alternates: {
      canonical: `/${slug}/`,
    },
    openGraph: {
      type: 'article',
      title: fullTitle,
      description,
      url: `/${slug}/`,
      publishedTime: post.published_at || post.created_at || undefined,
      modifiedTime: post.updated_at || undefined,
      authors: ['Dan Billings'],
    },
  };
}

export default async function BlogPostPage({ params }: PageProps) {
  const { slug } = await params;
  const post = await getPost(slug);

  if (!post) notFound();

  const { entry_type, title, body_html, metadata, published_at, updated_at } = post;

  // Compute static Previous / Next Issue links (SEO-crawlable in raw HTML, hydrated live on client)
  let initialPrev: AdjacentIssueLink | null = null;
  let initialNext: AdjacentIssueLink | null = null;
  try {
    const allPublished = await getPublishedEntries();
    const normalizeCat = (cat?: string | null) => {
      const c = (cat || '').trim().toLowerCase();
      return c === 'field notes in education' ? 'the room where it happens' : c;
    };
    const toLink = (e: Entry): AdjacentIssueLink => ({
      slug: e.slug || e.id,
      title: e.title || 'Untitled Issue',
      issueNumber: typeof e.metadata?.issue_number === 'number' ? e.metadata.issue_number : null,
    });

    if (typeof metadata.issue_number === 'number') {
      const numbered = allPublished
        .filter((e) => typeof e.metadata?.issue_number === 'number' && Boolean(e.slug))
        .sort((a, b) => {
          const diff = (a.metadata.issue_number as number) - (b.metadata.issue_number as number);
          if (diff !== 0) return diff;
          return (
            (new Date(a.published_at || a.created_at || 0).getTime() || 0) -
            (new Date(b.published_at || b.created_at || 0).getTime() || 0)
          );
        });
      const idx = numbered.findIndex((e) => e.slug === slug);
      if (idx > 0) initialPrev = toLink(numbered[idx - 1]);
      if (idx !== -1 && idx < numbered.length - 1) initialNext = toLink(numbered[idx + 1]);
    } else if (metadata.category) {
      const targetCat = normalizeCat(metadata.category);
      const sameCat = allPublished
        .filter((e) => Boolean(e.slug) && normalizeCat(e.metadata?.category) === targetCat)
        .sort(
          (a, b) =>
            (new Date(a.published_at || a.created_at || 0).getTime() || 0) -
            (new Date(b.published_at || b.created_at || 0).getTime() || 0)
        );
      const idx = sameCat.findIndex((e) => e.slug === slug);
      if (idx > 0) initialPrev = toLink(sameCat[idx - 1]);
      if (idx !== -1 && idx < sameCat.length - 1) initialNext = toLink(sameCat[idx + 1]);
    }
  } catch {
    // Non-blocking: IssuePagination also hydrates live from Supabase
  }

  let jsonLd: Record<string, any> = {};
  const siteUrl = 'https://rockthewesternworld.com';
  const defaultLicenseUrl = `${siteUrl}/copyright/`;
  const currentYear = new Date().getFullYear();
  const postUrl = `${siteUrl}/${slug}`;

  const TRACKING_PARAMS = [
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_term',
    'utm_content',
    'fbclid',
    'gclid',
    'ref',
    'mc_cid',
    'mc_eid',
  ];

  const toAbsoluteHttpUrl = (value?: string | null, stripTracking = false): string | undefined => {
    if (!value || typeof value !== 'string') return undefined;
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    let candidate = trimmed;
    if (candidate.startsWith('/')) {
      candidate = `${siteUrl}${candidate}`;
    }
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        if (stripTracking) {
          TRACKING_PARAMS.forEach((p) => parsed.searchParams.delete(p));
        }
        return parsed.toString();
      }
    } catch {
      return undefined;
    }
    return undefined;
  };

  const isPlaceholderCreator = (name?: string | null): boolean => {
    if (!name) return true;
    const n = name.trim().toLowerCase();
    if (!n) return true;
    return [
      'public domain / open access',
      'public domain',
      'open access',
      'unknown',
      'unknown artist',
      'community contributed',
      'classical collection',
      'wikimedia commons',
      'creative commons',
    ].includes(n);
  };

  const resolveLicenseUrl = (candidates: Array<string | null | undefined>): string => {
    for (const raw of candidates) {
      const directUrl = toAbsoluteHttpUrl(raw, true);
      if (directUrl) return directUrl;
    }
    for (const raw of candidates) {
      if (!raw || typeof raw !== 'string') continue;
      const normalized = raw.trim().toLowerCase();
      if (normalized.includes('cc0') || normalized.includes('cc zero')) {
        return 'https://creativecommons.org/publicdomain/zero/1.0/';
      }
      const ccMatch = normalized.match(/cc[\s-]+(by(?:-[a-z]{2})*)\s+(\d\.\d)/i);
      if (ccMatch) {
        return `https://creativecommons.org/licenses/${ccMatch[1].toLowerCase()}/${ccMatch[2]}/`;
      }
      if (normalized.includes('public domain')) {
        return 'https://creativecommons.org/publicdomain/mark/1.0/';
      }
    }
    return defaultLicenseUrl;
  };

  const authorObj = {
    '@type': 'Person',
    name: metadata.author || 'Dan Billings',
    url: siteUrl,
    jobTitle: 'Editor & Essayist',
  };

  const publisherObj = {
    '@type': 'Organization',
    name: 'Rock The Western World',
    url: siteUrl,
    logo: {
      '@type': 'ImageObject',
      url: `${siteUrl}/favicon.svg`,
      contentUrl: `${siteUrl}/favicon.svg`,
      license: defaultLicenseUrl,
      acquireLicensePage: defaultLicenseUrl,
      copyrightNotice: `© ${currentYear} Dan Billings. All rights reserved.`,
    },
  };

  const isPartOfObj = {
    '@type': 'Periodical',
    name: 'Rock The Western World',
    url: siteUrl,
  };

  const rawHeroUrl = metadata.cover_image_url || metadata.coverUrl;
  const heroUrl =
    rawHeroUrl && !rawHeroUrl.includes('rockthewesternworld.com/wp-content/uploads/')
      ? toAbsoluteHttpUrl(rawHeroUrl)
      : undefined;

  const rawCreator = metadata.credit_creator?.trim();
  const verifiedCreator = !isPlaceholderCreator(rawCreator) ? rawCreator : undefined;
  const creditLicenseLabel = metadata.credit_license?.trim();
  const combinedAttribution = [
    creditLicenseLabel,
    rawCreator,
    metadata.imageCaption,
    metadata.credit_title,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const resolvedHeroLicenseUrl = resolveLicenseUrl([
    creditLicenseLabel,
    rawCreator,
    metadata.imageCaption,
    metadata.credit_title,
  ]);

  let heroCopyrightNotice = `© ${currentYear} Dan Billings. All rights reserved.`;
  if (verifiedCreator) {
    const creatorHasLicense = /\bcc[\s-]|creative commons|public domain/i.test(verifiedCreator);
    heroCopyrightNotice =
      creatorHasLicense || !creditLicenseLabel || /author provided/i.test(creditLicenseLabel)
        ? `© ${verifiedCreator}`
        : `© ${verifiedCreator} (${creditLicenseLabel})`;
  } else if (
    combinedAttribution.includes('public domain') ||
    combinedAttribution.includes('cc0')
  ) {
    heroCopyrightNotice = 'Public domain.';
  } else if (
    combinedAttribution.includes('creative commons') ||
    /\bcc[\s-]+by/i.test(combinedAttribution)
  ) {
    heroCopyrightNotice = creditLicenseLabel || 'Creative Commons licensed.';
  }

  const imageObject = heroUrl
    ? {
        '@type': 'ImageObject',
        url: heroUrl,
        contentUrl: heroUrl,
        caption: metadata.credit_title || metadata.imageCaption || title,
        creator: verifiedCreator ? { '@type': 'Person', name: verifiedCreator } : undefined,
        creditText: [
          metadata.credit_title || title,
          verifiedCreator ? `by ${verifiedCreator}` : null,
          metadata.credit_source ? `via ${metadata.credit_source}` : null,
        ]
          .filter(Boolean)
          .join(' '),
        copyrightNotice: heroCopyrightNotice,
        license: resolvedHeroLicenseUrl,
        acquireLicensePage: toAbsoluteHttpUrl(metadata.credit_source_url, true) || defaultLicenseUrl,
      }
    : undefined;

  const commonProps = {
    '@context': 'https://schema.org',
    inLanguage: 'en-US',
    isAccessibleForFree: true,
    author: authorObj,
    publisher: publisherObj,
    isPartOf: isPartOfObj,
    datePublished: published_at || updated_at,
    dateModified: updated_at || published_at,
    mainEntityOfPage: { '@type': 'WebPage', '@id': postUrl },
    description: metadata.excerpt || metadata.deck || undefined,
  };

  switch (entry_type) {
    case 'comic_review':
      jsonLd = {
        ...commonProps,
        '@type': 'Review',
        itemReviewed: {
          '@type': 'Book',
          name: metadata.series || title,
          author: metadata.writer ? { '@type': 'Person', name: metadata.writer } : undefined,
          illustrator: metadata.artist ? { '@type': 'Person', name: metadata.artist } : undefined,
          publisher: metadata.publisher ? { '@type': 'Organization', name: metadata.publisher } : undefined,
          image: imageObject || metadata.coverUrl || undefined,
        },
        reviewRating: metadata.rating ? { '@type': 'Rating', ratingValue: metadata.rating, bestRating: '5' } : undefined,
        headline: title,
        url: postUrl,
      };
      break;

    case 'book_review':
      jsonLd = {
        ...commonProps,
        '@type': 'Review',
        itemReviewed: {
          '@type': 'Book',
          name: metadata.title || title,
          author: metadata.author ? { '@type': 'Person', name: metadata.author } : undefined,
          isbn: metadata.isbn || undefined,
          publisher: metadata.publisher ? { '@type': 'Organization', name: metadata.publisher } : undefined,
          image: imageObject || metadata.coverUrl || undefined,
        },
        reviewRating: metadata.rating ? { '@type': 'Rating', ratingValue: metadata.rating, bestRating: '5' } : undefined,
        headline: title,
        url: postUrl,
      };
      break;

    case 'music_review':
      jsonLd = {
        ...commonProps,
        '@type': 'Review',
        itemReviewed: {
          '@type': 'MusicAlbum',
          name: metadata.title || title,
          byArtist: metadata.artist ? { '@type': 'MusicGroup', name: metadata.artist } : undefined,
          recordLabel: metadata.label || undefined,
          image: imageObject || metadata.coverUrl || undefined,
        },
        reviewRating: metadata.rating ? { '@type': 'Rating', ratingValue: metadata.rating, bestRating: '5' } : undefined,
        headline: title,
        url: postUrl,
      };
      break;

    case 'podcast_review':
      jsonLd = {
        ...commonProps,
        '@type': 'Review',
        itemReviewed: {
          '@type': 'PodcastSeries',
          name: metadata.podcastName || metadata.title || title,
          author: metadata.creator ? { '@type': 'Person', name: metadata.creator } : undefined,
          image: imageObject || metadata.artworkUrl || metadata.coverUrl || undefined,
        },
        reviewRating: metadata.rating ? { '@type': 'Rating', ratingValue: metadata.rating, bestRating: '5' } : undefined,
        headline: title,
        url: postUrl,
      };
      break;

    default:
      jsonLd = {
        ...commonProps,
        '@type': 'BlogPosting',
        headline: title,
        image: imageObject || undefined,
      };
      break;
  }

  const isReview = ['book_review', 'comic_review', 'music_review', 'podcast_review'].includes(entry_type);

  return (
    <article className="min-h-screen bg-[#FAF8F5] text-[#242120] flex flex-col selection:bg-[#1E40AF] selection:text-white">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <Masthead currentCategory={metadata.category} activeDesk={metadata.desk} />

      {/* Reading Canvas Hard-Capped to max-w-[680px] */}
      <div className="w-full max-w-[680px] mx-auto px-4 sm:px-8 py-10 sm:py-14 flex-1">
        {/* Back Link */}
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-display font-bold uppercase tracking-[0.2em] text-[#44403C] hover:text-[#1E40AF] transition-colors mb-8 group"
        >
          <ArrowLeft className="w-3.5 h-3.5 group-hover:-translate-x-0.5 transition-transform" />
          <span>Return to Front Page</span>
        </Link>

        <LiveArticleContent
          slug={slug}
          initialTitle={title || 'Untitled Entry'}
          initialBodyHtml={body_html || ''}
          initialMetadata={metadata}
          initialPublishedAt={published_at}
          initialUpdatedAt={updated_at}
          isReview={isReview}
          reviewHeaderNode={
            isReview && (metadata.title || metadata.series || metadata.podcastName || metadata.coverUrl) ? (
              <div className="my-8 p-5 bg-[#F2ECE1] border border-[#DDD5C7] rounded shadow-xs space-y-4 font-serif">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-4 min-w-0">
                    {(() => {
                      const rawReviewCover = metadata.coverUrl || metadata.artworkUrl;
                      const validReviewCover =
                        rawReviewCover && !rawReviewCover.includes('rockthewesternworld.com/wp-content/uploads/')
                          ? rawReviewCover
                          : undefined;
                      return validReviewCover ? (
                        <img
                          src={validReviewCover}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-16 h-22 object-cover border border-[#DDD5C7] shrink-0 shadow-2xs"
                        />
                      ) : (
                        <div className="w-16 h-16 bg-[#FAF8F5] border border-[#DDD5C7] flex items-center justify-center text-[#44403C] shrink-0">
                          {entry_type === 'book_review' && <Book className="w-6 h-6" />}
                          {entry_type === 'comic_review' && <BookOpen className="w-6 h-6" />}
                          {entry_type === 'music_review' && <Music className="w-6 h-6" />}
                          {entry_type === 'podcast_review' && <Radio className="w-6 h-6" />}
                        </div>
                      );
                    })()}
                    <div className="min-w-0">
                      <div className="text-xs font-display font-bold uppercase tracking-wider text-[#B45309] mb-0.5">
                        {metadata.category || entry_type.replace('_', ' ')}
                      </div>
                      <h3 className="font-display font-bold text-[#1C1917] text-base leading-snug">
                        {metadata.title || metadata.series || metadata.podcastName}
                        {metadata.issueNumber ? ` (${metadata.issueNumber})` : ''}
                      </h3>
                      <p className="text-[13px] text-[#44403C] mt-0.5">
                        {metadata.author || metadata.artist || metadata.creator || (metadata.writer ? `Written by ${metadata.writer}` : '')}
                        {metadata.artist && metadata.writer ? ` • Art by ${metadata.artist}` : ''}
                        {metadata.year ? ` (${metadata.year})` : ''}
                      </p>
                      {metadata.publisher && (
                        <p className="text-xs text-[#66615C] italic mt-0.5">
                          Published by {metadata.publisher}
                        </p>
                      )}
                      {metadata.accessibility && (
                        <span className="inline-block mt-1 px-2 py-0.5 bg-[#FAF8F5] border border-[#DDD5C7] rounded text-[10px] font-display uppercase tracking-wider font-semibold text-[#44403C]">
                          {metadata.accessibility}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Overall Critical Verdict */}
                  {metadata.rating && (
                    <div className="flex flex-col sm:items-end gap-1 shrink-0">
                      <span className="text-[11px] font-display uppercase tracking-wider font-bold text-[#44403C]">
                        CRITICAL VERDICT
                      </span>
                      <div className="flex items-center gap-1">
                        {[...Array(5)].map((_, idx) => (
                          <Star
                            key={idx}
                            className={`w-4 h-4 ${
                              (metadata.rating ?? 0) > idx ? 'fill-[#B45309] text-[#B45309]' : 'text-stone-300'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Craft Sub-Ratings Breakdown */}
                {(metadata.storyRating || metadata.artRating || metadata.proseRating || metadata.narrativeRating || metadata.songwritingRating || metadata.productionRating || metadata.researchRating || metadata.audioCraftRating) && (
                  <div className="pt-3 border-t border-[#DDD5C7] grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                    {metadata.storyRating ? (
                      <div>
                        <span className="font-display uppercase text-[10px] text-[#66615C] tracking-wider block">Story &amp; Script</span>
                        <span className="font-bold text-[#B45309]">{metadata.storyRating} / 5 Stars</span>
                      </div>
                    ) : null}
                    {metadata.artRating ? (
                      <div>
                        <span className="font-display uppercase text-[10px] text-[#66615C] tracking-wider block">Art &amp; Paneling</span>
                        <span className="font-bold text-[#B45309]">{metadata.artRating} / 5 Stars</span>
                      </div>
                    ) : null}
                    {metadata.proseRating ? (
                      <div>
                        <span className="font-display uppercase text-[10px] text-[#66615C] tracking-wider block">Prose &amp; Voice</span>
                        <span className="font-bold text-[#B45309]">{metadata.proseRating} / 5 Stars</span>
                      </div>
                    ) : null}
                    {metadata.narrativeRating ? (
                      <div>
                        <span className="font-display uppercase text-[10px] text-[#66615C] tracking-wider block">Narrative &amp; Pacing</span>
                        <span className="font-bold text-[#B45309]">{metadata.narrativeRating} / 5 Stars</span>
                      </div>
                    ) : null}
                    {metadata.songwritingRating ? (
                      <div>
                        <span className="font-display uppercase text-[10px] text-[#66615C] tracking-wider block">Songwriting</span>
                        <span className="font-bold text-[#B45309]">{metadata.songwritingRating} / 5 Stars</span>
                      </div>
                    ) : null}
                    {metadata.productionRating ? (
                      <div>
                        <span className="font-display uppercase text-[10px] text-[#66615C] tracking-wider block">Production &amp; Sound</span>
                        <span className="font-bold text-[#B45309]">{metadata.productionRating} / 5 Stars</span>
                      </div>
                    ) : null}
                    {metadata.researchRating ? (
                      <div>
                        <span className="font-display uppercase text-[10px] text-[#66615C] tracking-wider block">Research &amp; Content</span>
                        <span className="font-bold text-[#B45309]">{metadata.researchRating} / 5 Stars</span>
                      </div>
                    ) : null}
                    {metadata.audioCraftRating ? (
                      <div>
                        <span className="font-display uppercase text-[10px] text-[#66615C] tracking-wider block">Audio Craft &amp; Pacing</span>
                        <span className="font-bold text-[#B45309]">{metadata.audioCraftRating} / 5 Stars</span>
                      </div>
                    ) : null}
                  </div>
                )}

                {/* Standout Pull-Quote (if present) */}
                {metadata.pullQuote && (
                  <div className="p-3 bg-[#FAF8F5] border-l-2 border-[#B45309] text-xs italic text-[#3A352F]">
                    &ldquo;{metadata.pullQuote}&rdquo;
                  </div>
                )}

                {/* Previous Review Link */}
                {metadata.prevReviewLink && (
                  <div className="pt-2">
                    <Link
                      href={metadata.prevReviewLink}
                      className="inline-flex items-center gap-1 text-[11px] font-display font-bold uppercase tracking-wider text-[#1E40AF] hover:underline"
                    >
                      <span>Previous Issue Review</span>
                      <ChevronRight className="w-3 h-3" />
                    </Link>
                  </div>
                )}
              </div>
            ) : null
          }
        />

        {/* Intellectual Archive & Cross-References */}
        {Boolean(
          (metadata.themes && metadata.themes.length > 0) ||
          (metadata.related_works && metadata.related_works.length > 0) ||
          metadata.idea_lineage ||
          metadata.trophy_room_item_title
        ) && (
          <aside className="my-10 p-6 bg-[#F5EFE6] border border-[#DDD5C7] rounded-sm font-serif shadow-2xs">
            <div className="flex items-center gap-2 pb-3 border-b border-[#DDD5C7] text-xs font-display font-bold uppercase tracking-[0.2em] text-[#1E40AF]">
              <Compass className="w-4 h-4 text-[#B45309]" />
              <span>Intellectual Lineage & Archival Cross-References</span>
            </div>

            {/* Themes */}
            {metadata.themes && metadata.themes.length > 0 && (
              <div className="mt-4">
                <span className="text-[11px] font-display font-bold uppercase tracking-wider text-[#66615C] block mb-2">
                  Perennial Themes
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {metadata.themes.map((theme: string) => (
                    <span
                      key={theme}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-[#FAF8F5] border border-[#DDD5C7] rounded-full text-xs font-serif text-[#242120]"
                    >
                      <Tag className="w-3 h-3 text-[#B45309]" />
                      <span>{theme}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Idea Lineage */}
            {metadata.idea_lineage && (
              <div className="mt-4 pt-3 border-t border-[#E8DFD1] text-xs text-[#44403C] space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-display font-bold uppercase tracking-wider text-[#66615C]">
                    Lineage Stage:
                  </span>
                  <span className="px-2 py-0.5 bg-[#FAF8F5] border border-[#DDD5C7] rounded text-[11px] font-display font-semibold uppercase tracking-wider text-[#1E40AF]">
                    {metadata.idea_lineage.stage === 'editorial'
                      ? 'Published Editorial'
                      : metadata.idea_lineage.stage === 'draft'
                      ? 'Essay Draft'
                      : metadata.idea_lineage.stage === 'reading_note'
                      ? 'Reading / Cultural Log'
                      : 'Personal Reflection'}
                  </span>
                </div>
                {metadata.idea_lineage.parent_title && (
                  <p className="text-xs italic text-[#44403C]">
                    Evolved from:{' '}
                    <span className="font-medium text-[#1C1917]">{metadata.idea_lineage.parent_title}</span>
                    {metadata.idea_lineage.evolution_note && (
                      <span className="block mt-0.5 not-italic text-[#66615C]">
                        {metadata.idea_lineage.evolution_note}
                      </span>
                    )}
                  </p>
                )}
              </div>
            )}

            {/* Related Works / Citation Graph */}
            {metadata.related_works && metadata.related_works.length > 0 && (
              <div className="mt-4 pt-3 border-t border-[#E8DFD1]">
                <span className="text-[11px] font-display font-bold uppercase tracking-wider text-[#66615C] block mb-2">
                  Archival Citations & Companion Inquiries
                </span>
                <div className="space-y-2">
                  {metadata.related_works.map((link) => {
                    const labelMap: Record<string, string> = {
                      builds_upon: 'Builds upon',
                      referenced_by: 'Referenced by',
                      contradicts: 'Contradicts / Evolves beyond',
                      continues_from: 'Continues discussion from',
                      companion: 'Companion piece to',
                    };
                    const relLabel = labelMap[link.relationship] || link.relationship.replace('_', ' ');
                    return (
                      <div
                        key={link.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 p-2 bg-[#FAF8F5] border border-[#DDD5C7] rounded text-xs"
                      >
                        <div className="flex items-center gap-1.5 flex-1 min-w-0">
                          <GitFork className="w-3.5 h-3.5 text-[#B45309] shrink-0" />
                          <span className="font-display font-semibold text-[#66615C] uppercase text-[10px] tracking-wider shrink-0">
                            {relLabel}:
                          </span>
                          {link.slug ? (
                            <Link
                              href={`/${link.slug}`}
                              className="font-medium text-[#1E40AF] hover:underline truncate"
                            >
                              {link.title}
                            </Link>
                          ) : (
                            <span className="font-medium text-[#1C1917] truncate">{link.title}</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Trophy Room Item */}
            {metadata.trophy_room_item_title && (
              <div className="mt-4 pt-3 border-t border-[#E8DFD1] flex items-center gap-2 text-xs">
                <Award className="w-3.5 h-3.5 text-[#B45309]" />
                <span className="font-display uppercase text-[10px] tracking-wider text-[#66615C]">
                  Connected Archive Artifact:
                </span>
                <span className="font-medium text-[#1C1917]">{metadata.trophy_room_item_title}</span>
              </div>
            )}
          </aside>
        )}

        {/* Concluding Flourish */}
        <div className="mt-12 pt-6 border-t border-[#DDD5C7] text-center">
          <div className="inline-block text-[#B45309] font-display text-sm tracking-[0.3em] uppercase">
            ◆ ◆ ◆
          </div>
        </div>

        {/* Previous / Next Issue Navigation */}
        <IssuePagination
          currentSlug={slug}
          currentIssueNumber={metadata.issue_number ?? null}
          currentCategory={metadata.category ?? null}
          initialPrev={initialPrev}
          initialNext={initialNext}
        />

        {/* End-of-Issue Newsletter Signup CTA */}
        <DispatchSignup variant="inline" source="article" />

        {/* Reader Discussion & Comments */}
        <CommentsSection slug={slug} title={title || ''} />
      </div>
    </article>
  );
}
