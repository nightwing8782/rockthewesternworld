'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { sanitizeHtml } from '@/lib/security/sanitize';
import { Entry, EntryMetadata } from '@/types/database';
import ArticleHeroImage from '@/components/article/ArticleHeroImage';
import TypographicOrnamentView from '@/features/studio/components/media/TypographicOrnaments';

interface LiveArticleContentProps {
  slug: string;
  initialTitle: string;
  initialBodyHtml: string;
  initialMetadata: EntryMetadata;
  initialPublishedAt: string | null;
  initialUpdatedAt: string | null;
  isReview: boolean;
  reviewHeaderNode?: React.ReactNode;
}

export default function LiveArticleContent({
  slug,
  initialTitle,
  initialBodyHtml,
  initialMetadata,
  initialPublishedAt,
  initialUpdatedAt,
  isReview,
  reviewHeaderNode,
}: LiveArticleContentProps) {
  const [title, setTitle] = useState(initialTitle);
  const [bodyHtml, setBodyHtml] = useState(initialBodyHtml);
  const [metadata, setMetadata] = useState<EntryMetadata>(initialMetadata);
  const [publishedAt, setPublishedAt] = useState<string | null>(initialPublishedAt);

  useEffect(() => {
    let cancelled = false;

    async function hydrateLiveEntry() {
      try {
        const supabase = createClient();
        const { data, error } = await supabase
          .from('entries')
          .select('title, body_html, metadata, published_at, updated_at')
          .eq('slug', slug)
          .eq('status', 'published')
          .maybeSingle();

        if (cancelled || error || !data) return;

        const live = data as Partial<Entry>;
        const liveUpdated = live.updated_at ? new Date(live.updated_at).getTime() : 0;
        const staticUpdated = initialUpdatedAt ? new Date(initialUpdatedAt).getTime() : 0;

        if (
          liveUpdated > staticUpdated ||
          (live.body_html && live.body_html !== initialBodyHtml) ||
          (live.title && live.title !== initialTitle)
        ) {
          if (live.title) {
            setTitle(live.title);
            document.title = `${live.title} | Rock The Western World`;
          }
          if (typeof live.body_html === 'string') {
            setBodyHtml(live.body_html);
          }
          if (live.metadata) {
            setMetadata(live.metadata);
          }
          if (live.published_at) {
            setPublishedAt(live.published_at);
          }
        }
      } catch {
        // Keep static pre-rendered content if Supabase is unreachable
      }
    }

    void hydrateLiveEntry();
    return () => {
      cancelled = true;
    };
  }, [slug, initialUpdatedAt, initialBodyHtml, initialTitle]);

  const rawHeroUrl = metadata.cover_image_url || metadata.coverUrl;
  const heroUrl =
    rawHeroUrl && !rawHeroUrl.includes('rockthewesternworld.com/wp-content/uploads/')
      ? rawHeroUrl
      : undefined;

  const wordCount = bodyHtml
    ? bodyHtml.replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length
    : 200;
  const readingMinutes = Math.max(1, Math.ceil(wordCount / 220));

  return (
    <>
      {/* Section Kicker */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        {metadata.issue_number && (
          <span className="px-2 py-0.5 bg-[#1C1917] text-[#D4AF37] text-[10px] font-display font-bold uppercase tracking-[0.2em]">
            ISSUE NO. {metadata.issue_number}
          </span>
        )}
        <span className="text-xs font-display font-bold uppercase tracking-[0.22em] text-[#1E40AF]">
          {metadata.kicker || metadata.desk?.toUpperCase() || 'ESSAY & CRITIQUE'}
        </span>
        <span className="text-[#B45309] text-xs">◆</span>
        <span className="text-[13px] font-serif uppercase tracking-wider text-[#44403C] font-semibold">
          {metadata.category || 'Journal Dispatch'}
        </span>
      </div>

      {/* Article Headline */}
      <h1 className="font-display font-bold text-3xl sm:text-5xl text-[#1C1917] tracking-tight leading-[1.15] mb-4">
        {title}
      </h1>

      {/* Reading Time & Publication Note */}
      <div className="text-xs uppercase tracking-wider text-[#44403C] font-serif pb-4 mb-6 border-b border-[#DDD5C7] flex items-center justify-between">
        <span>
          {publishedAt
            ? new Date(publishedAt).toLocaleDateString('en-US', {
                month: 'long',
                day: 'numeric',
                year: 'numeric',
              })
            : 'Archived Dispatch'}
        </span>
        <span className="italic">{readingMinutes} min read</span>
      </div>

      {/* Feature Hero Image or Typographic Ornament for Essays / Thoughts */}
      {metadata.cover_type === 'typographic' ? (
        <TypographicOrnamentView ornament={metadata.typographic_ornament} className="my-8" />
      ) : (
        heroUrl &&
        !isReview && (
          <ArticleHeroImage
            src={heroUrl}
            alt={metadata.credit_title || metadata.imageCaption || title || ''}
            caption={metadata.imageCaption}
            creditTitle={metadata.credit_title}
            creditCreator={metadata.credit_creator}
            creditSource={metadata.credit_source}
            creditSourceUrl={metadata.credit_source_url}
            creditLicense={metadata.credit_license}
            imageCredit={metadata.imageCredit}
          />
        )
      )}

      {/* Structured Cultural Review Header Box (passed from Server Component) */}
      {reviewHeaderNode}

      {/* Prose Body */}
      <div
        className="prose-broadsheet"
        dangerouslySetInnerHTML={{ __html: sanitizeHtml(bodyHtml) }}
      />
    </>
  );
}
