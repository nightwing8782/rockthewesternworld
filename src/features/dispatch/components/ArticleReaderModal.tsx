'use client';

import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Feather, Quote, Star, X } from 'lucide-react';
import type { DispatchReaderPost } from '@/types/dispatch';
import { readBrowserSelection } from '../utils/studioDraft';

interface ArticleReaderModalProps {
  post: DispatchReaderPost | null;
  isStarred: boolean;
  isPendingStar: boolean;
  isSendingDraft: boolean;
  onToggleStar: (postId: string, nextStarred: boolean) => void;
  onSendToStudioDraft: (
    post: DispatchReaderPost,
    selectedQuote?: string | null
  ) => void;
  onClose: () => void;
}

function formatFullDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function ArticleReaderModal({
  post,
  isStarred,
  isPendingStar,
  isSendingDraft,
  onToggleStar,
  onSendToStudioDraft,
  onClose,
}: ArticleReaderModalProps) {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [selectedPassage, setSelectedPassage] = useState<string | null>(null);

  useEffect(() => {
    if (!post) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    const handleSelectionChange = () => {
      const next = readBrowserSelection(contentRef.current);
      setSelectedPassage(next);
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('selectionchange', handleSelectionChange);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('selectionchange', handleSelectionChange);
      setSelectedPassage(null);
    };
  }, [post, onClose]);

  if (!post) return null;

  const handleSendClick = () => {
    const liveSelection =
      readBrowserSelection(contentRef.current) || selectedPassage;
    onSendToStudioDraft(post, liveSelection);
  };

  return (
    <div
      id="article-reader-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="article-reader-title"
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#1C1917]/65 px-3 py-6 sm:px-6 sm:py-10"
      onClick={onClose}
    >
      <article
        className="relative w-full max-w-3xl border-2 border-[#1C1917] bg-[#FAF8F5] shadow-[10px_10px_0px_0px_#1C1917]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky top reading bar */}
        <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#1C1917] bg-[#FAF8F5]/95 px-5 py-3.5 backdrop-blur-xs sm:px-8">
          <div className="min-w-0">
            <a
              href={post.sourceSiteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] font-display font-bold tracking-[0.18em] uppercase text-[#B45309] hover:text-[#1C1917] transition-colors"
            >
              {post.sourceName}
            </a>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              id="reader-modal-star-btn"
              type="button"
              disabled={isPendingStar}
              onClick={() => onToggleStar(post.id, !isStarred)}
              className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                isStarred
                  ? 'border-[#B45309] bg-[#F2ECE1] text-[#B45309]'
                  : 'border-[#DDD5C7] bg-white text-[#44403C] hover:border-[#1C1917] hover:text-[#1C1917]'
              }`}
            >
              <Star
                className="w-3.5 h-3.5"
                fill={isStarred ? 'currentColor' : 'none'}
              />
              <span>{isStarred ? 'Starred' : 'Star'}</span>
            </button>

            <button
              id="reader-modal-studio-draft-btn"
              type="button"
              disabled={isSendingDraft}
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleSendClick}
              title={
                selectedPassage
                  ? 'Send highlighted passage as a blockquote into Editorial Studio (auto-stars post)'
                  : 'Highlight any passage to quote it, or click to send post summary to Editorial Studio (auto-stars post)'
              }
              className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                selectedPassage
                  ? 'border-[#1E40AF] bg-[#1E40AF] text-[#FAF8F5] hover:bg-[#1D4ED8]'
                  : 'border-[#1E40AF] bg-white text-[#1E40AF] hover:bg-[#1E40AF] hover:text-[#FAF8F5]'
              }`}
            >
              {selectedPassage ? (
                <Quote className="w-3.5 h-3.5" />
              ) : (
                <Feather className="w-3.5 h-3.5" />
              )}
              <span>
                {isSendingDraft
                  ? 'Opening Studio…'
                  : selectedPassage
                    ? 'Quote to Studio Draft'
                    : 'Send to Studio Draft'}
              </span>
            </button>

            <a
              id="reader-modal-original-link"
              href={post.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 border border-[#DDD5C7] bg-white px-3 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold text-[#44403C] hover:border-[#1C1917] hover:text-[#1C1917] transition-colors"
            >
              <span>Original</span>
              <ExternalLink className="w-3 h-3" />
            </a>

            <button
              id="reader-modal-close-btn"
              type="button"
              onClick={onClose}
              aria-label="Close article reader"
              className="inline-flex items-center gap-1 border border-[#1C1917] bg-[#1C1917] px-3 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold text-[#FAF8F5] hover:bg-[#B45309] hover:border-[#B45309] transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Close</span>
            </button>
          </div>
        </div>

        {/* Reading sheet body */}
        <div ref={contentRef} className="px-6 py-8 sm:px-10 sm:py-10">
          <header className="border-b-2 border-double border-[#DDD5C7] pb-6">
            <h2
              id="article-reader-title"
              className="font-display text-2xl sm:text-3xl font-bold leading-snug tracking-wide text-[#1C1917]"
            >
              {post.title}
            </h2>

            <p className="mt-3 text-xs font-serif tracking-wide text-[#66615C]">
              {post.author ? (
                <>
                  <span className="font-semibold text-[#1C1917]">
                    {post.author}
                  </span>
                  <span className="mx-2 text-[#B45309]">◆</span>
                </>
              ) : null}
              <time dateTime={post.publishedAt}>
                {formatFullDate(post.publishedAt)}
              </time>
            </p>
          </header>

          <div className="mt-8">
            {post.sanitizedHtml ? (
              <div
                className="prose-broadsheet [&_img]:my-6 [&_img]:max-w-full [&_img]:h-auto [&_img]:border [&_img]:border-[#DDD5C7] [&_a]:text-[#1E40AF] [&_a]:underline [&_a]:underline-offset-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:mb-5 [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:mb-5"
                dangerouslySetInnerHTML={{ __html: post.sanitizedHtml }}
              />
            ) : post.summary ? (
              <div className="prose-broadsheet">
                <p>{post.summary}</p>
              </div>
            ) : (
              <p className="text-sm font-serif italic text-[#66615C]">
                Full article HTML was not included in this feed item. Open the
                original post to read it on the writer&apos;s site.
              </p>
            )}
          </div>

          {post.outboundLinks.length > 0 && (
            <section className="mt-10 border-t border-[#DDD5C7] bg-[#F2ECE1]/70 p-5">
              <h3 className="text-[11px] font-display font-bold tracking-[0.18em] uppercase text-[#B45309]">
                ◆ External Links Referenced
              </h3>
              <ul className="mt-3 space-y-2">
                {post.outboundLinks.map((link) => (
                  <li key={link.url} className="text-sm font-serif text-[#292524]">
                    <a
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#1E40AF] underline decoration-[#DDD5C7] underline-offset-4 hover:decoration-[#1E40AF] transition-colors"
                    >
                      {link.anchor_text || link.domain}
                    </a>
                    <span className="ml-2 font-mono text-xs text-[#66615C]">
                      ({link.domain})
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-[#DDD5C7] pt-5 text-xs font-serif text-[#66615C]">
            <span>
              Tip: highlight any passage above and click{' '}
              <strong className="text-[#1E40AF]">Quote to Studio Draft</strong>.
            </span>
            <a
              href={post.url}
              target="_blank"
              rel="noopener noreferrer"
              className="font-display font-bold uppercase tracking-wider text-[#1E40AF] hover:underline underline-offset-4"
            >
              View original post ↗
            </a>
          </footer>
        </div>
      </article>
    </div>
  );
}
