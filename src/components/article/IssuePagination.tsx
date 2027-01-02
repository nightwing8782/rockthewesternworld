'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

export interface AdjacentIssueLink {
  slug: string;
  title: string;
  issueNumber?: number | null;
}

interface IssuePaginationProps {
  currentSlug: string;
  currentIssueNumber?: number | null;
  currentCategory?: string | null;
  initialPrev?: AdjacentIssueLink | null;
  initialNext?: AdjacentIssueLink | null;
}

function normalizeCategory(cat?: string | null): string {
  const c = (cat || '').trim().toLowerCase();
  if (c === 'field notes in education') return 'the room where it happens';
  return c;
}

export default function IssuePagination({
  currentSlug,
  currentIssueNumber,
  currentCategory,
  initialPrev = null,
  initialNext = null,
}: IssuePaginationProps) {
  const [prevIssue, setPrevIssue] = useState<AdjacentIssueLink | null>(initialPrev);
  const [nextIssue, setNextIssue] = useState<AdjacentIssueLink | null>(initialNext);

  useEffect(() => {
    let active = true;
    try {
      const supabase = createClient();
      supabase
        .from('entries')
        .select('slug, title, published_at, created_at, metadata')
        .eq('status', 'published')
        .order('published_at', { ascending: true })
        .then(({ data, error }) => {
          if (!active || error || !data || data.length === 0) return;

          const items = data
            .filter((row: any) => Boolean(row.slug))
            .map((row: any) => ({
              slug: String(row.slug),
              title: String(row.title || 'Untitled Issue'),
              issueNumber:
                typeof row.metadata?.issue_number === 'number'
                  ? row.metadata.issue_number
                  : null,
              category: normalizeCategory(row.metadata?.category),
              time: new Date(row.published_at || row.created_at || 0).getTime() || 0,
            }));

          const currentItem = items.find((i) => i.slug === currentSlug);
          const effectiveIssueNum = currentIssueNumber ?? currentItem?.issueNumber ?? null;

          // 1. If this is a numbered newsletter issue, link strictly along numbered issues (1 -> 2 -> 3...)
          if (effectiveIssueNum !== null) {
            const numbered = items
              .filter((i) => i.issueNumber !== null)
              .sort((a, b) => (a.issueNumber! - b.issueNumber!) || (a.time - b.time));
            const idx = numbered.findIndex((i) => i.slug === currentSlug);
            if (idx !== -1) {
              setPrevIssue(
                idx > 0
                  ? {
                      slug: numbered[idx - 1].slug,
                      title: numbered[idx - 1].title,
                      issueNumber: numbered[idx - 1].issueNumber,
                    }
                  : null
              );
              setNextIssue(
                idx < numbered.length - 1
                  ? {
                      slug: numbered[idx + 1].slug,
                      title: numbered[idx + 1].title,
                      issueNumber: numbered[idx + 1].issueNumber,
                    }
                  : null
              );
              return;
            }
          }

          // 2. Otherwise, link chronologically within the same beat/category if available
          const targetCat = normalizeCategory(currentCategory || currentItem?.category);
          if (targetCat) {
            const sameCat = items
              .filter((i) => i.category === targetCat)
              .sort((a, b) => a.time - b.time);
            const idx = sameCat.findIndex((i) => i.slug === currentSlug);
            if (idx !== -1 && sameCat.length > 1) {
              setPrevIssue(
                idx > 0
                  ? {
                      slug: sameCat[idx - 1].slug,
                      title: sameCat[idx - 1].title,
                      issueNumber: sameCat[idx - 1].issueNumber,
                    }
                  : null
              );
              setNextIssue(
                idx < sameCat.length - 1
                  ? {
                      slug: sameCat[idx + 1].slug,
                      title: sameCat[idx + 1].title,
                      issueNumber: sameCat[idx + 1].issueNumber,
                    }
                  : null
              );
            }
          }
        });
    } catch {
      // Keep static SSR links
    }
    return () => {
      active = false;
    };
  }, [currentSlug, currentIssueNumber, currentCategory]);

  if (!prevIssue && !nextIssue) return null;

  return (
    <nav
      aria-label="Issue navigation"
      className="mt-10 pt-6 border-t border-[#DDD5C7] grid grid-cols-1 sm:grid-cols-2 gap-3"
    >
      {prevIssue ? (
        <Link
          href={`/${prevIssue.slug}/`}
          className="group p-4 bg-[#FAF8F5] hover:bg-[#F2ECE1] border border-[#DDD5C7] hover:border-[#1C1917] transition-colors flex flex-col justify-between gap-1.5"
        >
          <span className="inline-flex items-center gap-1.5 text-[10px] font-display font-bold uppercase tracking-[0.2em] text-[#78716C] group-hover:text-[#1E40AF]">
            <ArrowLeft className="w-3 h-3 transition-transform group-hover:-translate-x-0.5" />
            <span>
              {prevIssue.issueNumber ? `Previous · Issue #${prevIssue.issueNumber}` : 'Previous Essay'}
            </span>
          </span>
          <span className="font-display font-bold text-sm sm:text-base text-[#1C1917] group-hover:text-[#1E40AF] leading-snug">
            {prevIssue.title}
          </span>
        </Link>
      ) : (
        <div className="hidden sm:block" />
      )}

      {nextIssue ? (
        <Link
          href={`/${nextIssue.slug}/`}
          className="group p-4 bg-[#F2ECE1]/70 hover:bg-[#F2ECE1] border border-[#DDD5C7] hover:border-[#B45309] transition-colors flex flex-col justify-between gap-1.5 sm:text-right sm:items-end"
        >
          <span className="inline-flex items-center gap-1.5 text-[10px] font-display font-bold uppercase tracking-[0.2em] text-[#B45309]">
            <span>
              {nextIssue.issueNumber ? `Read Next · Issue #${nextIssue.issueNumber}` : 'Read Next'}
            </span>
            <ArrowRight className="w-3 h-3 transition-transform group-hover:translate-x-0.5" />
          </span>
          <span className="font-display font-bold text-sm sm:text-base text-[#1C1917] group-hover:text-[#B45309] leading-snug">
            {nextIssue.title}
          </span>
        </Link>
      ) : (
        <div className="hidden sm:block" />
      )}
    </nav>
  );
}
