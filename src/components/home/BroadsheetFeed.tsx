'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { Entry } from '@/types/database';
import DispatchSignup from '@/components/home/DispatchSignup';
import TypographicOrnamentView from '@/features/studio/components/media/TypographicOrnaments';
import { Star, Filter, ArrowLeft } from 'lucide-react';

interface BroadsheetFeedProps {
  initialEntries: Entry[];
}

function getCoverUrl(post?: Entry | null): string | undefined {
  if (!post) return undefined;
  const url = post.metadata?.cover_image_url || post.metadata?.coverUrl || (post as any).cover_image_url || undefined;
  if (!url) return undefined;
  // Discard extinct legacy WordPress host URLs that return HTML instead of images
  if (url.includes('rockthewesternworld.com/wp-content/uploads/')) {
    return undefined;
  }
  return url;
}

function BroadsheetThumbnail({
  src,
  alt = '',
}: {
  src?: string;
  alt?: string;
}) {
  const [hasError, setHasError] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);

  if (!src || hasError) return null;

  return (
    <img
      src={src}
      alt={alt}
      width={64}
      height={80}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      onLoad={() => setIsLoaded(true)}
      className={`w-16 h-20 aspect-[4/5] object-cover border border-[#DDD5C7] shrink-0 bg-[#F2ECE1] transition-opacity duration-200 ${
        !isLoaded ? 'opacity-0' : 'opacity-100'
      }`}
    />
  );
}

function BroadsheetCardImage({
  src,
  alt = '',
}: {
  src?: string;
  alt?: string;
}) {
  const [hasError, setHasError] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);

  if (!src || hasError) return null;

  return (
    <div
      className={`mb-3.5 overflow-hidden border border-[#DDD5C7] bg-[#F2ECE1] w-full aspect-[16/9] transition-opacity duration-200 ${
        !isLoaded ? 'opacity-60' : 'opacity-100'
      }`}
    >
      <img
        src={src}
        alt={alt}
        width={400}
        height={225}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setHasError(true)}
        onLoad={() => setIsLoaded(true)}
        className="w-full h-full object-cover group-hover:scale-102 transition-transform duration-300"
      />
    </div>
  );
}

export default function BroadsheetFeed({ initialEntries }: BroadsheetFeedProps) {
  const [entries, setEntries] = useState<Entry[]>(initialEntries);
  const [leadImageError, setLeadImageError] = useState(false);
  const [leadImageIsPortrait, setLeadImageIsPortrait] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedDesk, setSelectedDesk] = useState<string | null>(null);

  const syncFromWindowLocation = useCallback(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    setSelectedCategory(params.get('category'));
    setSelectedDesk(params.get('desk'));
  }, []);

  useEffect(() => {
    syncFromWindowLocation();
    const handlePopState = () => syncFromWindowLocation();
    const handleClick = () => {
      window.setTimeout(syncFromWindowLocation, 0);
    };
    window.addEventListener('popstate', handlePopState);
    document.addEventListener('click', handleClick);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      document.removeEventListener('click', handleClick);
    };
  }, [syncFromWindowLocation]);

  useEffect(() => {
    try {
      const supabase = createClient();
      supabase
        .from('entries')
        .select('id, user_id, entry_type, status, title, slug, metadata, published_at, created_at, updated_at, body_html')
        .eq('status', 'published')
        .order('published_at', { ascending: false })
        .then(({ data, error }) => {
          if (!error && data && data.length > 0) {
            const map = new Map<string, Entry>();
            const seenIds = new Set<string>();
            data.forEach((item: any) => {
              const s = item.slug || item.id;
              if (item.id) seenIds.add(item.id);
              if (s) {
                let excerpt = item.metadata?.excerpt || item.metadata?.deck || '';
                if (item.body_html) {
                  const cleanText = item.body_html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
                  if (!excerpt || excerpt.length < 120 || excerpt === item.metadata?.deck) {
                    excerpt = cleanText.slice(0, 280).trim();
                    if (cleanText.length > 280) excerpt += '…';
                  }
                }
                const { body_html, ...entryWithoutBody } = item;
                map.set(s, {
                  ...entryWithoutBody,
                  metadata: {
                    ...(item.metadata || {}),
                    excerpt,
                  },
                } as Entry);
              }
            });
            initialEntries.forEach((item) => {
              const s = item.slug || item.id;
              if (item.id && seenIds.has(item.id)) return;
              if (s && !map.has(s)) map.set(s, item);
            });

            const merged = Array.from(map.values()).sort((a, b) => {
              const timeA = new Date(a.published_at || a.created_at || '').getTime() || 0;
              const timeB = new Date(b.published_at || b.created_at || '').getTime() || 0;
              return timeB - timeA;
            });

            setEntries(merged);
          }
        });
    } catch (e) {}
  }, [initialEntries]);

  // Filtered entries when category or desk query is present
  const filteredList = useMemo(() => {
    if (!selectedCategory && !selectedDesk) return [];

    return entries.filter((e) => {
      if (selectedCategory) {
        const cat = (e.metadata?.category || '').toLowerCase().trim();
        const target = selectedCategory.toLowerCase().trim();
        if (cat === target) return true;
        // Fallback for comic/book reviews
        if (target === 'off the comic rack' && e.entry_type === 'comic_review') return true;
        if (target === 'a literal corner' && e.entry_type === 'book_review') return true;
        if (target === 'listen, my friends' && e.entry_type === 'music_review') return true;
      }
      if (selectedDesk) {
        const desk = (e.metadata?.desk || '').toLowerCase().trim();
        const targetDesk = selectedDesk.toLowerCase().trim();
        if (desk === targetDesk) return true;
      }
      return false;
    });
  }, [entries, selectedCategory, selectedDesk]);

  const leadFeature = entries[0];

  const commonwealthEntries = entries.filter(
    (e) =>
      e.metadata?.desk === 'commonwealth' ||
      e.metadata?.category === 'Dan Reads the News' ||
      e.metadata?.category === 'Wading into the Potomac'
  );

  const galleryEntries = entries.filter(
    (e) =>
      e.metadata?.desk === 'gallery' ||
      e.entry_type === 'comic_review' ||
      ['Off the Comic Rack', 'Broadway Baby', 'The Multiplex', 'The Happy Medium'].includes(
        e.metadata?.category as string
      )
  );

  const educationEntries = entries.filter((e) => {
    const cat = (e.metadata?.category || '').toLowerCase().trim();
    return cat === 'the room where it happens' || cat === 'field notes in education';
  });

  const logbookEntries = entries.filter(
    (e) =>
      e.metadata?.desk === 'logbook' ||
      e.entry_type === 'book_review' ||
      e.entry_type === 'music_review' ||
      e.entry_type === 'podcast_review' ||
      [
        'The Room Where It Happens',
        'Field Notes in Education',
        'A Literal Corner',
        'A Foray into Fiction',
        'Listen, My Friends',
        'Either Sadness or Euphoria',
      ].includes(e.metadata?.category as string)
  );

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-8 lg:px-12 py-8 w-full flex-1">
      {/* FILTER ACTIVE VIEW */}
      {(selectedCategory || selectedDesk) ? (
        <section className="space-y-8">
          {/* Filter Status Bar */}
          <div className="p-4 sm:p-5 bg-[#F2ECE1] border border-[#DDD5C7] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 font-serif">
            <div className="flex items-center gap-2.5">
              <Filter className="w-4 h-4 text-[#1E40AF] shrink-0" />
              <div>
                <span className="font-display font-bold uppercase tracking-widest text-[#B45309] text-xs mr-2">
                  ARCHIVAL FILTER:
                </span>
                <span className="font-display font-bold text-base text-[#1C1917]">
                  {selectedCategory || selectedDesk}
                </span>
                <span className="text-xs text-[#66615C] ml-2 font-serif">
                  ({filteredList.length} {filteredList.length === 1 ? 'entry' : 'entries'})
                </span>
              </div>
            </div>

            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF8F5] hover:bg-[#1C1917] hover:text-[#FAF8F5] text-[#1C1917] border border-[#DDD5C7] rounded-none text-xs font-display font-bold uppercase tracking-wider transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Clear Filter • Show All</span>
            </Link>
          </div>

          {/* Filtered Results Grid */}
          {filteredList.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredList.map((post, idx) => (
                <article
                  key={post.id || post.slug || `filter-${idx}`}
                  className="bg-[#FAF8F5] border border-[#DDD5C7] p-5 flex flex-col justify-between group hover:border-[#1E40AF] transition-colors shadow-xs"
                >
                  <div>
                    {getCoverUrl(post) && (
                      <BroadsheetCardImage
                        src={getCoverUrl(post)}
                        alt={post.title || ''}
                      />
                    )}

                    <div className="flex items-center justify-between gap-1 mb-1.5">
                      <span className="text-[11px] font-display font-bold tracking-wider text-[#B45309] uppercase">
                        {post.metadata?.category || post.entry_type.replace('_', ' ')}
                      </span>
                      {post.metadata?.rating && (
                        <div className="flex items-center">
                          {[...Array(post.metadata.rating)].map((_, i) => (
                            <Star key={i} className="w-3 h-3 fill-[#B45309] text-[#B45309]" />
                          ))}
                        </div>
                      )}
                    </div>

                    <Link href={`/${post.slug}`}>
                      <h3 className="font-display font-bold text-base sm:text-lg text-[#1C1917] group-hover:text-[#1E40AF] transition-colors leading-snug mb-2">
                        {post.title}
                      </h3>
                    </Link>

                    <p className="text-[13px] font-serif leading-relaxed text-[#44403C] line-clamp-3 mb-4">
                      {post.metadata?.excerpt ||
                        post.body_html?.replace(/<[^>]+>/g, ' ').substring(0, 160) ||
                        'Read full archival piece and commentary.'}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-[#DDD5C7]/60 flex items-center justify-between text-xs font-serif text-[#66615C]">
                    <span>
                      {post.published_at
                        ? new Date(post.published_at).toLocaleDateString('en-US', {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          })
                        : 'Archived'}
                    </span>
                    <Link
                      href={`/${post.slug}`}
                      className="font-display font-bold uppercase tracking-wider text-[#1E40AF] hover:text-[#1C1917] transition-colors"
                    >
                      Read &rarr;
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="py-16 text-center bg-[#FAF8F5] border border-[#DDD5C7]">
              <h3 className="font-display font-bold text-lg text-[#1C1917] mb-2">
                No entries found in this category
              </h3>
              <p className="text-xs font-serif text-[#66615C] mb-4">
                No published articles currently match &ldquo;{selectedCategory || selectedDesk}&rdquo;.
              </p>
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#1C1917] text-[#FAF8F5] text-xs font-display font-bold uppercase tracking-wider"
              >
                Return to Full Broadsheet
              </Link>
            </div>
          )}
        </section>
      ) : (
        /* STANDARD UNFILTERED FULL BROADSHEET VIEW */
        <>
          {/* NEWSLETTER HERO BANNER */}
          <DispatchSignup variant="hero" source="hero" />

          {/* TOP SECTION: ASYMMETRIC 2/3 LEAD ISSUE + 1/3 EDUCATION SPOTLIGHT & RECENT ISSUES */}
          {leadFeature ? (
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 pb-10 border-b border-[#DDD5C7]">
              {/* Lead 2/3 Column */}
              <article className="lg:col-span-8 flex flex-col justify-start pr-0 lg:pr-6 lg:border-r border-[#DDD5C7]">
                <div>
                  {/* Section Kicker & Issue Badge */}
                  <div className="flex flex-wrap items-center gap-2 mb-3">
                    {leadFeature.metadata?.issue_number && (
                      <span className="px-2 py-0.5 bg-[#1C1917] text-[#D4AF37] text-[10px] font-display font-bold uppercase tracking-[0.2em]">
                        ISSUE NO. {leadFeature.metadata.issue_number}
                      </span>
                    )}
                    <span className="text-xs font-display font-bold uppercase tracking-[0.2em] text-[#1E40AF]">
                      {leadFeature.metadata?.kicker || 'LATEST DISPATCH'}
                    </span>
                    <span className="text-[#B45309] text-xs">◆</span>
                    <span className="text-[13px] uppercase tracking-wider text-[#44403C] font-serif font-semibold">
                      {leadFeature.metadata?.category || 'ESSAY'}
                    </span>
                  </div>

                  {/* Headline */}
                  <Link
                    href={`/${leadFeature.slug}`}
                    data-umami-event="Story Click: Lead Feature"
                    data-umami-event-slug={leadFeature.slug}
                    className="group block mb-4"
                  >
                    <h1 className="font-display font-bold text-2xl sm:text-4xl lg:text-[42px] text-[#1C1917] leading-[1.15] tracking-tight group-hover:text-[#1E40AF] transition-colors">
                      {leadFeature.title}
                    </h1>
                    {leadFeature.metadata?.deck && leadFeature.metadata.deck !== leadFeature.metadata.excerpt && (
                      <p className="font-serif italic text-base sm:text-lg text-[#44403C] mt-2.5 leading-snug">
                        {leadFeature.metadata.deck}
                      </p>
                    )}
                  </Link>

                  {/* Lead Hero Image or Typographic Ornament */}
                  {leadFeature.metadata?.cover_type === 'typographic' ? (
                    <div className="mb-5">
                      <TypographicOrnamentView
                        ornament={leadFeature.metadata?.typographic_ornament}
                      />
                    </div>
                  ) : (
                    getCoverUrl(leadFeature) && !leadImageError && (
                      <Link
                        href={`/${leadFeature.slug}`}
                        data-umami-event="Story Click: Lead Feature"
                        data-umami-event-slug={leadFeature.slug}
                        className={
                          leadImageIsPortrait
                            ? 'flex items-center justify-center mb-5 p-4 sm:p-6 overflow-hidden border border-[#DDD5C7] bg-[#F2ECE1] group w-full'
                            : 'block mb-5 overflow-hidden border border-[#DDD5C7] bg-[#F2ECE1] group w-full aspect-[16/9] max-h-[380px]'
                        }
                      >
                        <img
                          src={getCoverUrl(leadFeature)}
                          alt={leadFeature.metadata?.credit_title || leadFeature.title || ''}
                          fetchPriority="high"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onLoad={(e) => {
                            const img = e.currentTarget;
                            if (img.naturalWidth > 0 && img.naturalHeight >= img.naturalWidth * 0.95) {
                              setLeadImageIsPortrait(true);
                            } else {
                              setLeadImageIsPortrait(false);
                            }
                          }}
                          onError={() => setLeadImageError(true)}
                          className={
                            leadImageIsPortrait
                              ? 'max-h-[440px] w-auto max-w-full object-contain border border-[#1C1917]/20 shadow-md group-hover:scale-[1.01] transition-transform duration-300'
                              : 'w-full h-full object-cover group-hover:scale-[1.01] transition-transform duration-300'
                          }
                          style={
                            !leadImageIsPortrait && leadFeature.metadata?.focal_point
                              ? {
                                  objectPosition: `${leadFeature.metadata.focal_point.x}% ${leadFeature.metadata.focal_point.y}%`,
                                }
                              : undefined
                          }
                        />
                      </Link>
                    )
                  )}

                  {/* Excerpt with Sturdy Broadsheet Dropcap */}
                  <div className="text-[#242120] font-reading text-lg sm:text-[19px] leading-[1.75] mb-4">
                    <p className="deco-dropcap mb-2">
                      {leadFeature.metadata?.excerpt ||
                        'Deliberate commentary and structured reflection from the archive.'}
                    </p>
                  </div>
                </div>

                {/* Read Entry CTA Bar */}
                <div className="mt-2 pt-3.5 border-t border-[#DDD5C7]/60 flex items-center justify-between text-xs font-serif text-[#66615C]">
                  <span>
                    {leadFeature.published_at
                      ? new Date(leadFeature.published_at).toLocaleDateString('en-US', {
                          month: 'long',
                          day: 'numeric',
                          year: 'numeric',
                        })
                      : 'Recent Entry'}
                    {leadFeature.metadata?.readingTime ? ` · ${leadFeature.metadata.readingTime}` : ''}
                  </span>

                  <Link
                    href={`/${leadFeature.slug}`}
                    className="font-display font-bold uppercase tracking-wider text-[#1E40AF] hover:text-[#1C1917] transition-colors flex items-center gap-1 group"
                  >
                    <span>Read Full Issue</span>
                    <span className="group-hover:translate-x-0.5 transition-transform">→</span>
                  </Link>
                </div>
              </article>

              {/* Right 1/3 Column: The Room Where It Happens Spotlight & Recent Issues */}
              <aside className="lg:col-span-4 flex flex-col justify-start gap-6">
                {/* Education & Career Change Spotlight */}
                <div className="bg-[#F2ECE1] p-4 sm:p-5 border border-[#DDD5C7]">
                  <div className="flex items-center justify-between text-[11px] font-display font-bold uppercase tracking-[0.2em] text-[#B45309] border-b border-[#DDD5C7] pb-2 mb-3">
                    <span>THE ROOM WHERE IT HAPPENS</span>
                    <span>◆</span>
                  </div>

                  {educationEntries.length > 0 ? (
                    <div className="space-y-3 font-serif">
                      {educationEntries.slice(0, 3).map((item, idx) => (
                        <Link
                          key={item.id || item.slug || `edu-${idx}`}
                          href={`/${item.slug}`}
                          className="block group border-b border-[#DDD5C7]/70 pb-2.5 last:border-0 last:pb-0"
                        >
                          <div className="flex items-center justify-between text-[10px] font-display font-bold uppercase tracking-wider text-[#1E40AF] mb-0.5">
                            <span>
                              {item.metadata?.issue_number ? `ISSUE #${item.metadata.issue_number}` : 'SECOND ACT'}
                            </span>
                            <span className="font-serif font-normal text-[#78716C] normal-case">
                              {item.published_at
                                ? new Date(item.published_at).toLocaleDateString('en-US', {
                                    month: 'short',
                                    day: 'numeric',
                                  })
                                : ''}
                            </span>
                          </div>
                          <h4 className="font-display font-bold text-sm text-[#1C1917] group-hover:text-[#1E40AF] transition-colors leading-snug">
                            {item.title}
                          </h4>
                        </Link>
                      ))}
                      <Link
                        href="/?category=The%20Room%20Where%20It%20Happens"
                        className="inline-block pt-1 text-[11px] font-display font-bold uppercase tracking-wider text-[#1E40AF] hover:text-[#1C1917]"
                      >
                        All Dispatches in This Column →
                      </Link>
                    </div>
                  ) : (
                    <div className="space-y-2.5 font-serif">
                      <h4 className="font-display font-bold text-base text-[#1C1917] leading-snug">
                        From Corporate Life to the Classroom
                      </h4>
                      <p className="text-[13px] leading-relaxed text-[#44403C]">
                        Follow the transition in real time — honest notes on leaving corporate work, preparing to teach, and learning how schools actually work.
                      </p>
                      <Link
                        href="/about"
                        className="inline-block text-xs font-display font-bold uppercase tracking-wider text-[#1E40AF] hover:text-[#1C1917]"
                      >
                        Read About the Pivot →
                      </Link>
                    </div>
                  )}
                </div>

                {/* Recent Issues / In This Edition List */}
                {entries.length > 1 && (
                  <div className="bg-[#FAF8F5] p-4 sm:p-5 border border-[#DDD5C7]">
                    <div className="flex items-center justify-between text-xs font-display font-bold uppercase tracking-[0.2em] text-[#1C1917] border-b border-[#DDD5C7] pb-2 mb-3">
                      <span>RECENT ISSUES</span>
                      <span className="text-[#B45309]">◆</span>
                    </div>

                    <div className="space-y-3.5 font-serif">
                      {entries.slice(1, 6).map((item, idx) => (
                        <Link
                          key={item.id || item.slug || `item-${idx}`}
                          href={`/${item.slug}`}
                          className="block group border-b border-[#DDD5C7]/70 pb-3 last:border-0 last:pb-0"
                        >
                          <div className="flex items-center justify-between gap-2 mb-0.5">
                            <span className="text-[11px] font-display font-bold uppercase tracking-wider text-[#1E40AF]">
                              {item.metadata?.issue_number
                                ? `ISSUE #${item.metadata.issue_number} · `
                                : ''}
                              {item.metadata?.category || item.entry_type.replace('_', ' ')}
                            </span>
                            {item.published_at && (
                              <span className="text-[11px] text-[#78716C] shrink-0">
                                {new Date(item.published_at).toLocaleDateString('en-US', {
                                  month: 'short',
                                  day: 'numeric',
                                })}
                              </span>
                            )}
                          </div>
                          <h4 className="font-display font-bold text-sm text-[#1C1917] group-hover:text-[#1E40AF] transition-colors leading-snug">
                            {item.title}
                          </h4>
                        </Link>
                      ))}
                    </div>

                    <div className="mt-4 pt-3 border-t border-[#DDD5C7]">
                      <Link
                        href="/archive"
                        className="text-xs font-display font-bold uppercase tracking-wider text-[#1E40AF] hover:text-[#1C1917] transition-colors"
                      >
                        Browse Complete Archive ({entries.length}) →
                      </Link>
                    </div>
                  </div>
                )}
              </aside>
            </section>
          ) : (
            <div className="py-16 text-center border-b border-[#DDD5C7]">
              <h2 className="font-display font-bold text-2xl text-[#1C1917] mb-2">No Published Entries Yet</h2>
              <p className="text-sm font-serif text-[#44403C] max-w-md mx-auto mb-6">
                Use the Private Studio to draft your first entry.
              </p>
              <Link
                href="/journal"
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-stone-900 text-stone-100 rounded text-xs font-display font-bold uppercase tracking-wider hover:bg-stone-800 transition-colors"
              >
                Open Drafting Studio
              </Link>
            </div>
          )}

          {/* BOTTOM SECTION: THE THREE-DESK LEDGER */}
          <section className="pt-10">
            <div className="deco-double-border py-2.5 mb-8 flex items-center justify-between">
              <span className="text-xs sm:text-sm font-display font-bold tracking-[0.22em] uppercase text-[#1C1917]">
                THE THREE-DESK LEDGER
              </span>
              <div className="flex items-center gap-2 text-xs text-[#B45309] font-medium">
                <span>◆</span>
                <span className="tracking-wider">CATEGORIZED ESSAYS & REVIEWS</span>
                <span>◆</span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8 divide-y md:divide-y-0 md:divide-x divide-[#DDD5C7]">
              {/* COLUMN 1: THE COMMONWEALTH */}
              <div className="pr-0 md:pr-6">
                <div className="pb-3 border-b-2 border-[#1C1917] mb-5">
                  <span className="text-xs font-display tracking-[0.22em] text-[#1E40AF] uppercase font-bold block mb-0.5">
                    DESK I
                  </span>
                  <h3 className="font-display font-bold text-xl text-[#1C1917] uppercase tracking-wider">
                    The Commonwealth
                  </h3>
                  <p className="text-xs italic text-[#44403C] mt-0.5 font-serif font-medium">
                    Dan Reads the News • Wading into the Potomac
                  </p>
                </div>

                {commonwealthEntries.length > 0 ? (
                  <div className="space-y-4">
                    {commonwealthEntries.slice(0, 6).map((post, idx) => (
                      <article
                        key={post.id || post.slug || `cw-${idx}`}
                        className="group flex gap-3.5 border-b border-[#DDD5C7]/60 pb-4 last:border-b-0 min-h-[96px]"
                      >
                        {getCoverUrl(post) && (
                          <BroadsheetThumbnail
                            src={getCoverUrl(post)}
                            alt=""
                          />
                        )}
                        <div className="flex-1 flex flex-col justify-between">
                          <div>
                            <div className="text-[11px] font-display font-bold tracking-wider text-[#B45309] uppercase mb-1">
                              {post.metadata?.category || 'ANALYSIS'}
                            </div>
                            <Link href={`/${post.slug}`}>
                              <h4 className="font-display font-bold text-sm text-[#1C1917] group-hover:text-[#1E40AF] transition-colors leading-snug mb-1">
                                {post.title}
                              </h4>
                            </Link>
                          </div>
                          <p className="text-[12.5px] font-serif leading-snug text-[#44403C] line-clamp-2">
                            {post.metadata?.excerpt ||
                              post.body_html?.replace(/<[^>]+>/g, ' ').substring(0, 130) ||
                              'Constitutional and statutory analysis examining current institutions and civic friction.'}
                          </p>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs italic text-[#78716C] font-serif py-4">
                    No dispatches archived under The Commonwealth yet.
                  </div>
                )}
              </div>

              {/* COLUMN 2: THE GALLERY */}
              <div className="pt-6 md:pt-0 px-0 md:px-6">
                <div className="pb-3 border-b-2 border-[#1C1917] mb-5">
                  <span className="text-xs font-display tracking-[0.22em] text-[#1E40AF] uppercase font-bold block mb-0.5">
                    DESK II
                  </span>
                  <h3 className="font-display font-bold text-xl text-[#1C1917] uppercase tracking-wider">
                    The Gallery
                  </h3>
                  <p className="text-xs italic text-[#44403C] mt-0.5 font-serif font-medium">
                    Comics • Broadway • Multiplex • Happy Medium
                  </p>
                </div>

                {galleryEntries.length > 0 ? (
                  <div className="space-y-4">
                    {galleryEntries.slice(0, 6).map((post, idx) => (
                      <article
                        key={post.id || post.slug || `gal-${idx}`}
                        className="group flex gap-3.5 border-b border-[#DDD5C7]/60 pb-4 last:border-b-0 min-h-[96px]"
                      >
                        {getCoverUrl(post) && (
                          <BroadsheetThumbnail
                            src={getCoverUrl(post)}
                            alt=""
                          />
                        )}
                        <div className="flex-1 flex flex-col justify-between">
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <span className="text-[11px] font-display font-bold tracking-wider text-[#1E40AF] uppercase">
                                {post.metadata?.category || 'THE ARTS'}
                              </span>
                              {post.metadata?.rating && (
                                <div className="flex items-center">
                                  {[...Array(post.metadata.rating)].map((_, i) => (
                                    <Star key={i} className="w-3 h-3 fill-[#B45309] text-[#B45309]" />
                                  ))}
                                </div>
                              )}
                            </div>

                            <Link href={`/${post.slug}`}>
                              <h4 className="font-display font-bold text-sm text-[#1C1917] group-hover:text-[#1E40AF] transition-colors leading-snug mb-1">
                                {post.title}
                              </h4>
                            </Link>
                          </div>

                          <p className="text-[12.5px] font-serif leading-snug text-[#44403C] line-clamp-2">
                            {post.metadata?.series
                              ? `${post.metadata.series} ${post.metadata.issueNumber || ''}`
                              : post.metadata?.excerpt || post.body_html?.replace(/<[^>]+>/g, ' ').substring(0, 130)}
                          </p>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs italic text-[#78716C] font-serif py-4">
                    No dispatches archived under The Gallery yet.
                  </div>
                )}
              </div>

              {/* COLUMN 3: THE LOGBOOK */}
              <div className="pt-6 md:pt-0 pl-0 md:pl-6">
                <div className="pb-3 border-b-2 border-[#1C1917] mb-5">
                  <span className="text-xs font-display tracking-[0.22em] text-[#1E40AF] uppercase font-bold block mb-0.5">
                    DESK III
                  </span>
                  <h3 className="font-display font-bold text-xl text-[#1C1917] uppercase tracking-wider">
                    The Logbook
                  </h3>
                  <p className="text-xs italic text-[#44403C] mt-0.5 font-serif font-medium">
                    Education • Literal Corner • Fiction • Music
                  </p>
                </div>

                {logbookEntries.length > 0 ? (
                  <div className="space-y-4">
                    {logbookEntries.slice(0, 6).map((post, idx) => (
                      <article
                        key={post.id || post.slug || `log-${idx}`}
                        className="group flex gap-3.5 border-b border-[#DDD5C7]/60 pb-4 last:border-b-0 min-h-[96px]"
                      >
                        {getCoverUrl(post) && (
                          <BroadsheetThumbnail
                            src={getCoverUrl(post)}
                            alt=""
                          />
                        )}
                        <div className="flex-1 flex flex-col justify-between">
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <span className="text-[11px] font-display font-bold tracking-wider text-[#B45309] uppercase">
                                {post.metadata?.category || 'RECORDS & BOOKS'}
                              </span>
                              {post.metadata?.rating && (
                                <div className="flex items-center">
                                  {[...Array(post.metadata.rating)].map((_, i) => (
                                    <Star key={i} className="w-3 h-3 fill-[#B45309] text-[#B45309]" />
                                  ))}
                                </div>
                              )}
                            </div>

                            <Link href={`/${post.slug}`}>
                              <h4 className="font-display font-bold text-sm text-[#1C1917] group-hover:text-[#1E40AF] transition-colors leading-snug mb-1">
                                {post.title}
                              </h4>
                            </Link>
                          </div>

                          <p className="text-[12.5px] font-serif leading-snug text-[#44403C] line-clamp-2">
                            {post.metadata?.author || post.metadata?.artist
                              ? `By ${post.metadata.author || post.metadata.artist}`
                              : post.metadata?.excerpt || post.body_html?.replace(/<[^>]+>/g, ' ').substring(0, 130)}
                          </p>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs italic text-[#78716C] font-serif py-4">
                    No dispatches archived under The Logbook yet.
                  </div>
                )}
              </div>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
