'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { Entry } from '@/types/database';
import { Search, X } from 'lucide-react';

interface ArchiveIndexProps {
  initialEntries: Entry[];
}

type ArchiveFilter =
  | 'all'
  | 'issues'
  | 'education'
  | 'commonwealth'
  | 'gallery'
  | 'logbook';

const FILTER_OPTIONS: { id: ArchiveFilter; label: string }[] = [
  { id: 'all', label: 'All Dispatches' },
  { id: 'issues', label: 'Numbered Issues' },
  { id: 'education', label: 'The Room Where It Happens' },
  { id: 'commonwealth', label: 'The Commonwealth' },
  { id: 'gallery', label: 'The Gallery' },
  { id: 'logbook', label: 'The Logbook' },
];

export default function ArchiveIndex({ initialEntries }: ArchiveIndexProps) {
  const [entries, setEntries] = useState<Entry[]>(initialEntries);
  const [activeFilter, setActiveFilter] = useState<ArchiveFilter>('all');
  const [query, setQuery] = useState('');

  // Live-hydrate newly published entries from Supabase even before static rebuild
  useEffect(() => {
    try {
      const supabase = createClient();
      supabase
        .from('entries')
        .select(
          'id, user_id, entry_type, status, title, slug, metadata, published_at, created_at, updated_at, body_html'
        )
        .eq('status', 'published')
        .order('published_at', { ascending: false })
        .then(({ data, error }) => {
          if (!error && data && data.length > 0) {
            const map = new Map<string, Entry>();
            (data as Entry[]).forEach((item) => {
              const s = item.slug || item.id;
              if (s) {
                const cleanText = item.body_html
                  ? item.body_html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
                  : '';
                const words = cleanText ? cleanText.split(/\s+/).length : 0;
                const readingTime =
                  item.metadata?.readingTime ||
                  (words > 0 ? `${Math.max(1, Math.ceil(words / 220))} min read` : undefined);
                const excerpt =
                  item.metadata?.excerpt ||
                  item.metadata?.deck ||
                  (cleanText ? `${cleanText.slice(0, 180).trim()}${cleanText.length > 180 ? '…' : ''}` : '');
                map.set(s, {
                  ...item,
                  body_html: null,
                  metadata: {
                    ...(item.metadata || {}),
                    excerpt,
                    ...(readingTime ? { readingTime } : {}),
                  },
                });
              }
            });

            initialEntries.forEach((e) => {
              const s = e.slug || e.id;
              if (s && !map.has(s)) map.set(s, e);
            });

            const merged = Array.from(map.values()).sort((a, b) => {
              const timeA = new Date(a.published_at || a.created_at || '').getTime() || 0;
              const timeB = new Date(b.published_at || b.created_at || '').getTime() || 0;
              return timeB - timeA;
            });

            setEntries(merged);
          }
        });
    } catch {
      // Keep static entries
    }
  }, [initialEntries]);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();

    return entries.filter((e) => {
      const cat = (e.metadata?.category || '').toLowerCase().trim();
      const desk = (e.metadata?.desk || '').toLowerCase().trim();

      if (activeFilter === 'issues' && !e.metadata?.issue_number && !e.metadata?.is_newsletter_issue) {
        return false;
      }
      if (
        activeFilter === 'education' &&
        cat !== 'the room where it happens' &&
        cat !== 'field notes in education'
      ) {
        return false;
      }
      if (
        activeFilter === 'commonwealth' &&
        desk !== 'commonwealth' &&
        !['dan reads the news', 'wading into the potomac'].includes(cat)
      ) {
        return false;
      }
      if (
        activeFilter === 'gallery' &&
        desk !== 'gallery' &&
        e.entry_type !== 'comic_review' &&
        !['off the comic rack', 'broadway baby', 'the multiplex', 'the happy medium'].includes(cat)
      ) {
        return false;
      }
      if (
        activeFilter === 'logbook' &&
        desk !== 'logbook' &&
        !['book_review', 'music_review', 'podcast_review'].includes(e.entry_type) &&
        ![
          'the room where it happens',
          'field notes in education',
          'a literal corner',
          'a foray into fiction',
          'listen, my friends',
          'either sadness or euphoria',
        ].includes(cat)
      ) {
        return false;
      }

      if (q) {
        const haystack = [
          e.title || '',
          e.metadata?.deck || '',
          e.metadata?.excerpt || '',
          e.metadata?.category || '',
          e.metadata?.kicker || '',
          ...(e.metadata?.themes || []),
          e.metadata?.issue_number ? `issue ${e.metadata.issue_number}` : '',
        ]
          .join(' ')
          .toLowerCase();

        return haystack.includes(q);
      }

      return true;
    });
  }, [entries, activeFilter, query]);

  const groupedByYear = useMemo(() => {
    const groups = new Map<string, Entry[]>();
    filteredEntries.forEach((entry) => {
      const d = entry.published_at || entry.created_at;
      const year = d && !Number.isNaN(new Date(d).getTime())
        ? String(new Date(d).getFullYear())
        : 'Undated';
      const list = groups.get(year) || [];
      list.push(entry);
      groups.set(year, list);
    });
    return Array.from(groups.entries());
  }, [filteredEntries]);

  return (
    <div className="space-y-8">
      {/* Search & Filter Controls */}
      <div className="p-4 sm:p-5 bg-[#F2ECE1] border border-[#DDD5C7] space-y-4">
        <div className="relative">
          <Search className="w-4 h-4 text-[#78716C] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search issues, essays, books, or themes..."
            aria-label="Search the issue archive"
            className="w-full bg-[#FAF8F5] border border-[#DDD5C7] pl-10 pr-9 py-2.5 text-sm font-serif text-[#1C1917] placeholder:text-[#78716C] focus:outline-none focus:border-[#1E40AF]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#78716C] hover:text-[#1C1917] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {FILTER_OPTIONS.map((opt) => {
            const isActive = activeFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setActiveFilter(opt.id)}
                className={`px-3 py-1.5 text-[11px] font-display font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#1C1917] text-[#FAF8F5] border-[#1C1917]'
                    : 'bg-[#FAF8F5] text-[#44403C] border-[#DDD5C7] hover:border-[#1E40AF] hover:text-[#1E40AF]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="text-xs font-serif text-[#66615C]">
          Showing <strong className="text-[#1C1917]">{filteredEntries.length}</strong> of{' '}
          {entries.length} published {entries.length === 1 ? 'dispatch' : 'dispatches'}
        </div>
      </div>

      {/* Grouped Chronological List */}
      {groupedByYear.length === 0 ? (
        <div className="py-16 px-6 text-center bg-[#FAF8F5] border border-[#DDD5C7]">
          <h3 className="font-display font-bold text-lg text-[#1C1917] mb-2">
            No Matching Dispatches
          </h3>
          <p className="text-sm font-serif text-[#66615C] mb-4">
            {activeFilter === 'issues'
              ? 'No numbered issues have been published yet — once Issue #1 is published, numbered issues will appear here.'
              : activeFilter === 'education'
                ? 'The first dispatch in The Room Where It Happens is on the way. Subscribe below to receive it in your inbox.'
                : 'Try clearing your search term or selecting a different beat.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setActiveFilter('all');
              setQuery('');
            }}
            className="px-4 py-2 bg-[#1C1917] text-[#FAF8F5] text-xs font-display font-bold uppercase tracking-wider cursor-pointer"
          >
            Show All Dispatches
          </button>
        </div>
      ) : (
        <div className="space-y-10">
          {groupedByYear.map(([year, yearEntries]) => (
            <section key={year}>
              <div className="flex items-center justify-between border-b-2 border-[#1C1917] pb-2 mb-5">
                <h2 className="font-display font-black text-2xl text-[#1C1917] tracking-wider">
                  {year}
                </h2>
                <span className="text-xs font-display font-bold uppercase tracking-widest text-[#B45309]">
                  {yearEntries.length} {yearEntries.length === 1 ? 'Entry' : 'Entries'}
                </span>
              </div>

              <div className="divide-y divide-[#DDD5C7]">
                {yearEntries.map((post, idx) => (
                  <article
                    key={post.id || post.slug || `${year}-${idx}`}
                    className="py-4 group flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 sm:gap-6"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        {post.metadata?.issue_number && (
                          <span className="px-2 py-0.5 bg-[#1C1917] text-[#D4AF37] text-[10px] font-display font-bold uppercase tracking-wider">
                            ISSUE #{post.metadata.issue_number}
                          </span>
                        )}
                        <span className="text-[11px] font-display font-bold uppercase tracking-wider text-[#B45309]">
                          {post.metadata?.category || post.entry_type.replace('_', ' ')}
                        </span>
                        {post.metadata?.readingTime && (
                          <span className="text-[11px] font-serif italic text-[#78716C]">
                            · {post.metadata.readingTime}
                          </span>
                        )}
                      </div>

                      <Link href={`/${post.slug}`} className="block">
                        <h3 className="font-display font-bold text-lg text-[#1C1917] group-hover:text-[#1E40AF] transition-colors leading-snug">
                          {post.title}
                        </h3>
                      </Link>

                      {post.metadata?.excerpt && (
                        <p className="text-sm font-serif text-[#44403C] leading-relaxed line-clamp-2 mt-1">
                          {post.metadata.excerpt}
                        </p>
                      )}
                    </div>

                    <div className="text-xs font-serif text-[#66615C] shrink-0 sm:text-right">
                      {post.published_at
                        ? new Date(post.published_at).toLocaleDateString('en-US', {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          })
                        : 'Archived'}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
