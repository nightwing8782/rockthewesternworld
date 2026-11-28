'use client';

import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import type {
  DispatchRadarCandidateItem,
  DispatchSource,
  DispatchWildcardItem,
  SemanticDiscoverySummary,
} from '@/types/dispatch';
import type { DispatchActionResult } from '../hooks/useDispatchData';
import { formatRadarSampleLink } from '../utils/linkFormatting';

interface DiscoveryRadarProps {
  candidates: DispatchRadarCandidateItem[];
  wildcards: DispatchWildcardItem[];
  syncing?: boolean;
  discoveringWildcards?: boolean;
  onScanBlogrolls?: () => Promise<
    DispatchActionResult<{
      sourcesProcessed: number;
      newPostsInserted: number;
      candidatesTouched: number;
      blogrollCandidatesAdded: number;
    }>
  >;
  onRunSemanticDiscovery?: () => Promise<
    DispatchActionResult<SemanticDiscoverySummary>
  >;
  onPromote: (
    candidate: DispatchRadarCandidateItem,
    manualFeedUrl?: string
  ) => Promise<
    DispatchActionResult<{ source: DispatchSource }> & {
      needsManualFeed?: boolean;
    }
  >;
  onDismiss: (
    candidateId: string
  ) => Promise<DispatchActionResult<{ id: string }>>;
  onPromoteWildcard?: (
    wildcard: DispatchWildcardItem,
    manualFeedUrl?: string
  ) => Promise<
    DispatchActionResult<{ source: DispatchSource }> & {
      needsManualFeed?: boolean;
    }
  >;
  onDismissWildcard?: (
    wildcardId: string
  ) => Promise<DispatchActionResult<{ id: string }>>;
  onOpenPostById?: (postId: string) => void;
}

function formatShortDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

function formatMatchPercent(score: number): string {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(score) ? score : 0));
  return `${Math.round(clamped * 100)}% match`;
}

export function DiscoveryRadar({
  candidates,
  wildcards,
  syncing = false,
  discoveringWildcards = false,
  onScanBlogrolls,
  onRunSemanticDiscovery,
  onPromote,
  onDismiss,
  onPromoteWildcard,
  onDismissWildcard,
  onOpenPostById,
}: DiscoveryRadarProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'promote' | 'dismiss' | null>(
    null
  );
  const [manualFeedCandidateId, setManualFeedCandidateId] = useState<
    string | null
  >(null);
  const [manualFeedInput, setManualFeedInput] = useState('');
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [wildcardBusyId, setWildcardBusyId] = useState<string | null>(null);
  const [wildcardBusyAction, setWildcardBusyAction] = useState<
    'promote' | 'dismiss' | null
  >(null);
  const [manualFeedWildcardId, setManualFeedWildcardId] = useState<
    string | null
  >(null);
  const [manualWildcardFeedInput, setManualWildcardFeedInput] = useState('');
  const [wildcardFeedback, setWildcardFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const handleRunSemanticDiscovery = async () => {
    if (!onRunSemanticDiscovery) return;
    setWildcardFeedback(null);
    const result = await onRunSemanticDiscovery();
    if (!result.ok) {
      setWildcardFeedback({
        type: 'error',
        message: `Semantic discovery failed: ${result.error}`,
      });
      return;
    }

    const {
      postsEmbedded,
      tasteProfileSize,
      directoriesScanned,
      candidatesScored,
      wildcardsUpserted,
      note,
    } = result.data;

    if (note) {
      setWildcardFeedback({ type: 'success', message: note });
      return;
    }

    const parts: string[] = [];
    if (postsEmbedded > 0) {
      parts.push(
        `Embedded ${postsEmbedded} ${postsEmbedded === 1 ? 'post' : 'posts'}`
      );
    }
    parts.push(
      `Scored ${candidatesScored} essays across ${directoriesScanned} indie directories against ${tasteProfileSize} taste ${tasteProfileSize === 1 ? 'seed' : 'seeds'}`
    );
    parts.push(
      wildcardsUpserted > 0
        ? `${wildcardsUpserted} wildcard ${wildcardsUpserted === 1 ? 'read' : 'reads'} surfaced`
        : 'no new wildcards above threshold'
    );

    setWildcardFeedback({
      type: 'success',
      message: parts.join(' · '),
    });
  };

  const handlePromoteWildcard = async (
    wildcard: DispatchWildcardItem,
    manualFeedUrl?: string
  ) => {
    if (!onPromoteWildcard) return;
    setWildcardBusyId(wildcard.id);
    setWildcardBusyAction('promote');
    setWildcardFeedback(null);

    const result = await onPromoteWildcard(wildcard, manualFeedUrl);
    setWildcardBusyId(null);
    setWildcardBusyAction(null);

    if (!result.ok) {
      if (result.needsManualFeed) {
        setManualFeedWildcardId(wildcard.id);
        setManualWildcardFeedInput(`https://${wildcard.domain}/feed/`);
      }
      setWildcardFeedback({ type: 'error', message: result.error });
      return;
    }

    setManualFeedWildcardId(null);
    setManualWildcardFeedInput('');
    setWildcardFeedback({
      type: 'success',
      message: `Promoted "${result.data.source.name}" to VIP Sources (${result.data.source.feed_url}).`,
    });
  };

  const handleDismissWildcard = async (wildcard: DispatchWildcardItem) => {
    if (!onDismissWildcard) return;
    setWildcardBusyId(wildcard.id);
    setWildcardBusyAction('dismiss');
    setWildcardFeedback(null);

    const result = await onDismissWildcard(wildcard.id);
    setWildcardBusyId(null);
    setWildcardBusyAction(null);

    if (!result.ok) {
      setWildcardFeedback({ type: 'error', message: result.error });
      return;
    }

    setWildcardFeedback({
      type: 'success',
      message: `Dismissed "${wildcard.title}" from Semantic Wildcards.`,
    });
  };

  const handleScanBlogrolls = async () => {
    if (!onScanBlogrolls) return;
    setFeedback(null);
    const result = await onScanBlogrolls();
    if (!result.ok) {
      setFeedback({
        type: 'error',
        message: `Blogroll scan failed: ${result.error}`,
      });
      return;
    }

    const { sourcesProcessed, blogrollCandidatesAdded, candidatesTouched } =
      result.data;
    const discovered = Math.max(blogrollCandidatesAdded, candidatesTouched);
    setFeedback({
      type: 'success',
      message:
        discovered > 0
          ? `Scanned ${sourcesProcessed} VIP ${sourcesProcessed === 1 ? 'homepage' : 'homepages'} · ${discovered} ${discovered === 1 ? 'blog' : 'blogs'} surfaced on Discovery Radar.`
          : `Scanned ${sourcesProcessed} VIP ${sourcesProcessed === 1 ? 'homepage' : 'homepages'} · Discovery Radar is up to date.`,
    });
  };

  const handlePromote = async (
    candidate: DispatchRadarCandidateItem,
    manualFeedUrl?: string
  ) => {
    setBusyId(candidate.id);
    setBusyAction('promote');
    setFeedback(null);

    const result = await onPromote(candidate, manualFeedUrl);
    setBusyId(null);
    setBusyAction(null);

    if (!result.ok) {
      if (result.needsManualFeed) {
        setManualFeedCandidateId(candidate.id);
        setManualFeedInput(`https://${candidate.domain}/feed/`);
      }
      setFeedback({ type: 'error', message: result.error });
      return;
    }

    setManualFeedCandidateId(null);
    setManualFeedInput('');
    setFeedback({
      type: 'success',
      message: `Promoted "${result.data.source.name}" to VIP Sources (${result.data.source.feed_url}).`,
    });
  };

  const handleDismiss = async (candidate: DispatchRadarCandidateItem) => {
    setBusyId(candidate.id);
    setBusyAction('dismiss');
    setFeedback(null);

    const result = await onDismiss(candidate.id);
    setBusyId(null);
    setBusyAction(null);

    if (!result.ok) {
      setFeedback({ type: 'error', message: result.error });
      return;
    }

    setFeedback({
      type: 'success',
      message: `Dismissed ${candidate.domain} from Discovery Radar.`,
    });
  };

  return (
    <div className="space-y-12">
      {/* V2.0 — Semantic "More Like This" Wildcard Discovery */}
      <section aria-label="Semantic Wildcards" className="space-y-6">
        <div className="flex flex-col gap-3 border-b-2 border-[#1C1917] pb-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-display text-xl font-bold uppercase tracking-wider text-[#1C1917]">
              ◆ Semantic Wildcards
            </h2>
            <p className="mt-1 text-sm font-serif text-[#57534E]">
              Independent essays from curated RSS directories scored by vector
              similarity against your starred dispatches and VIP essays.
            </p>
          </div>

          {onRunSemanticDiscovery && (
            <button
              id="run-semantic-discovery-btn"
              type="button"
              disabled={discoveringWildcards}
              onClick={handleRunSemanticDiscovery}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 border border-[#1E40AF] bg-[#1E40AF] px-3.5 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold text-[#FAF8F5] hover:bg-[#1D4ED8] transition-colors cursor-pointer disabled:opacity-50"
            >
              <Sparkles
                className={`w-3.5 h-3.5 ${discoveringWildcards ? 'animate-pulse' : ''}`}
              />
              <span>
                {discoveringWildcards
                  ? 'Scoring Wildcards…'
                  : 'Find Wildcard Reads'}
              </span>
            </button>
          )}
        </div>

        {wildcardFeedback && (
          <p
            id="wildcard-feedback"
            role="status"
            className={`border-l-2 pl-3 text-xs font-serif leading-relaxed ${
              wildcardFeedback.type === 'error'
                ? 'border-red-700 text-red-800'
                : 'border-[#1E40AF] text-[#292524]'
            }`}
          >
            {wildcardFeedback.message}
          </p>
        )}

        {wildcards.length === 0 ? (
          <div className="border border-[#DDD5C7] bg-[#F2ECE1]/50 px-6 py-10 text-center">
            <p className="font-display text-base font-bold uppercase tracking-wider text-[#1C1917]">
              No wildcard reads queued yet
            </p>
            <p className="mx-auto mt-2 max-w-lg text-sm font-serif leading-relaxed text-[#57534E]">
              Click{' '}
              <strong className="text-[#1E40AF]">Find Wildcard Reads</strong> to
              embed your starred essays and scan Bear Blog Discover,
              ooh.directory, Aeon, Longreads, The Marginalian, The Comics
              Journal, and The Public Domain Review for matches. Runs
              automatically every Sunday.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#DDD5C7] border-b border-[#DDD5C7]">
            {wildcards.map((wildcard) => {
              const isBusy = wildcardBusyId === wildcard.id;
              const showManualBox = manualFeedWildcardId === wildcard.id;

              return (
                <li key={wildcard.id} className="py-5">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span className="border border-[#B45309] bg-[#F2ECE1] px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#B45309]">
                          {formatMatchPercent(wildcard.similarityScore)}
                        </span>
                        <span className="border border-[#DDD5C7] bg-white px-2 py-0.5 text-[10px] font-display uppercase tracking-wider font-semibold text-[#57534E]">
                          {wildcard.directoryName}
                        </span>
                        <a
                          href={wildcard.siteUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono text-xs text-[#66615C] hover:text-[#1E40AF] hover:underline underline-offset-2"
                        >
                          {wildcard.domain}
                        </a>
                      </div>

                      <h3 className="mt-2 font-display text-lg font-bold leading-snug text-[#1C1917]">
                        <a
                          href={wildcard.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:text-[#1E40AF] underline decoration-[#DDD5C7] underline-offset-4 hover:decoration-[#1E40AF] transition-colors"
                        >
                          {wildcard.title}
                        </a>
                        <span
                          aria-hidden="true"
                          className="ml-1 text-xs font-normal text-[#78716C]"
                        >
                          ↗
                        </span>
                      </h3>

                      {wildcard.summary && (
                        <p className="mt-1.5 line-clamp-2 text-sm font-reading leading-relaxed text-[#44403C]">
                          {wildcard.summary}
                        </p>
                      )}

                      <p className="mt-2 text-xs font-serif text-[#66615C]">
                        {wildcard.matchedPostTitle ? (
                          <>
                            Similar to{' '}
                            {wildcard.matchedPostId && onOpenPostById ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenPostById(wildcard.matchedPostId!)
                                }
                                className="font-semibold text-[#1C1917] hover:text-[#1E40AF] underline decoration-[#DDD5C7] underline-offset-2 cursor-pointer text-left"
                              >
                                “{wildcard.matchedPostTitle}”
                              </button>
                            ) : (
                              <span className="font-semibold text-[#1C1917]">
                                “{wildcard.matchedPostTitle}”
                              </span>
                            )}
                            {wildcard.matchedSourceName
                              ? ` (${wildcard.matchedSourceName})`
                              : ''}
                            <span className="mx-1.5 text-[#B45309]">◆</span>
                          </>
                        ) : null}
                        {wildcard.author ? (
                          <>
                            By {wildcard.author}
                            <span className="mx-1.5 text-[#B45309]">◆</span>
                          </>
                        ) : null}
                        {formatShortDate(wildcard.publishedAt)}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {onPromoteWildcard && (
                        <button
                          id={`promote-wildcard-${wildcard.id}`}
                          type="button"
                          disabled={isBusy}
                          onClick={() => handlePromoteWildcard(wildcard)}
                          className="border border-[#1C1917] bg-[#1C1917] px-3.5 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold text-[#FAF8F5] hover:bg-[#1E40AF] hover:border-[#1E40AF] transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {isBusy && wildcardBusyAction === 'promote'
                            ? 'Discovering…'
                            : 'Promote Site'}
                        </button>
                      )}

                      {onDismissWildcard && (
                        <button
                          id={`dismiss-wildcard-${wildcard.id}`}
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDismissWildcard(wildcard)}
                          className="border border-[#DDD5C7] bg-white px-3 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold text-[#57534E] hover:border-[#1C1917] hover:text-[#1C1917] transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {isBusy && wildcardBusyAction === 'dismiss'
                            ? 'Dismissing…'
                            : 'Dismiss'}
                        </button>
                      )}
                    </div>
                  </div>

                  {showManualBox && (
                    <div className="mt-4 flex flex-col gap-2 border border-[#1C1917] bg-[#F2ECE1] p-3.5 sm:flex-row sm:items-center">
                      <input
                        type="text"
                        value={manualWildcardFeedInput}
                        onChange={(e) =>
                          setManualWildcardFeedInput(e.target.value)
                        }
                        placeholder={`https://${wildcard.domain}/feed/`}
                        className="flex-1 border border-[#DDD5C7] bg-white px-3 py-1.5 font-mono text-xs text-[#1C1917] focus:border-[#1E40AF] focus:outline-none"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy || !manualWildcardFeedInput.trim()}
                          onClick={() =>
                            handlePromoteWildcard(
                              wildcard,
                              manualWildcardFeedInput
                            )
                          }
                          className="border border-[#1E40AF] bg-[#1E40AF] px-3 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold text-white hover:bg-[#1D4ED8] cursor-pointer disabled:opacity-50"
                        >
                          Save Feed &amp; Promote
                        </button>
                        <button
                          type="button"
                          onClick={() => setManualFeedWildcardId(null)}
                          className="border border-[#DDD5C7] bg-white px-2.5 py-1.5 text-[11px] font-display uppercase tracking-wider text-[#57534E] hover:text-[#1C1917] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* V1.0 / V1.1 — Outbound Link & Homepage Blogroll Radar */}
      <section aria-label="Discovery Radar" className="space-y-6">
        <div className="flex flex-col gap-3 border-b-2 border-[#1C1917] pb-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-display text-xl font-bold uppercase tracking-wider text-[#1C1917]">
              ◆ Outbound Link &amp; Blogroll Radar
            </h2>
            <p className="mt-1 text-sm font-serif text-[#57534E]">
              External blogs discovered from your VIP writers&apos; essays,
              sidebars, and homepage blogrolls.
            </p>
          </div>

          {onScanBlogrolls && (
            <button
              id="scan-blogrolls-btn"
              type="button"
              disabled={syncing}
              onClick={handleScanBlogrolls}
              className="shrink-0 border border-[#1C1917] bg-[#FAF8F5] px-3.5 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold text-[#1C1917] hover:bg-[#1C1917] hover:text-[#FAF8F5] transition-colors cursor-pointer disabled:opacity-50"
            >
              {syncing ? 'Scanning Blogrolls…' : 'Scan VIP Blogrolls'}
            </button>
          )}
        </div>

        {feedback && (
          <p
            id="radar-feedback"
            role="status"
            className={`border-l-2 pl-3 text-xs font-serif leading-relaxed ${
              feedback.type === 'error'
                ? 'border-red-700 text-red-800'
                : 'border-[#B45309] text-[#292524]'
            }`}
          >
            {feedback.message}
          </p>
        )}

        {candidates.length === 0 ? (
          <div className="border border-[#DDD5C7] bg-[#F2ECE1]/50 px-6 py-12 text-center">
            <p className="font-display text-lg font-bold uppercase tracking-wider text-[#1C1917]">
              Radar is quiet for now
            </p>
            <p className="mx-auto mt-2 max-w-md text-sm font-serif leading-relaxed text-[#57534E]">
              Whenever one of your VIP writers links out to an independent blog
              or publication you don&apos;t yet follow, it will surface here for
              one-click promotion.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#DDD5C7] border-b border-[#DDD5C7]">
            {candidates.map((candidate) => {
              const isBusy = busyId === candidate.id;
              const showManualBox = manualFeedCandidateId === candidate.id;
              const { headline, contextLine } = formatRadarSampleLink({
                samplePostUrl: candidate.samplePostUrl,
                sampleTitle: candidate.sampleTitle,
                domain: candidate.domain,
              });

              return (
                <li key={candidate.id} className="py-5">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <a
                          href={`https://${candidate.domain}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-display text-lg font-bold text-[#1C1917] hover:text-[#1E40AF] hover:underline underline-offset-4"
                        >
                          {candidate.domain}
                        </a>
                        <span className="font-mono text-xs text-[#B45309] font-semibold">
                          {candidate.mentionCount}{' '}
                          {candidate.mentionCount === 1
                            ? 'mention'
                            : 'mentions'}
                        </span>
                      </div>

                      <p className="mt-1.5 text-sm font-serif text-[#292524]">
                        <a
                          href={candidate.samplePostUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-[#1E40AF] underline decoration-[#DDD5C7] underline-offset-4 hover:decoration-[#1E40AF] transition-colors"
                        >
                          {headline}
                        </a>
                        <span
                          aria-hidden="true"
                          className="ml-1 text-xs text-[#78716C]"
                        >
                          ↗
                        </span>
                      </p>

                      {contextLine && (
                        <p className="mt-1 text-xs font-serif italic leading-relaxed text-[#57534E]">
                          {contextLine}
                        </p>
                      )}

                      <p className="mt-2 text-xs font-serif text-[#66615C]">
                        {candidate.foundViaSourceName ? (
                          <>
                            Linked by{' '}
                            {candidate.foundViaSourceUrl ? (
                              <a
                                href={candidate.foundViaSourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-semibold text-[#1C1917] hover:text-[#1E40AF] underline underline-offset-2"
                              >
                                {candidate.foundViaSourceName}
                              </a>
                            ) : (
                              <span className="font-semibold text-[#1C1917]">
                                {candidate.foundViaSourceName}
                              </span>
                            )}
                            <span className="mx-1.5 text-[#B45309]">◆</span>
                          </>
                        ) : null}
                        Last seen {formatShortDate(candidate.lastSeenAt)}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        id={`promote-candidate-${candidate.id}`}
                        type="button"
                        disabled={isBusy}
                        onClick={() => handlePromote(candidate)}
                        className="border border-[#1C1917] bg-[#1C1917] px-3.5 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold text-[#FAF8F5] hover:bg-[#1E40AF] hover:border-[#1E40AF] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isBusy && busyAction === 'promote'
                          ? 'Discovering…'
                          : 'Promote to VIP'}
                      </button>

                      <button
                        id={`dismiss-candidate-${candidate.id}`}
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDismiss(candidate)}
                        className="border border-[#DDD5C7] bg-white px-3 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold text-[#57534E] hover:border-[#1C1917] hover:text-[#1C1917] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isBusy && busyAction === 'dismiss'
                          ? 'Dismissing…'
                          : 'Dismiss'}
                      </button>
                    </div>
                  </div>

                  {showManualBox && (
                    <div className="mt-4 flex flex-col gap-2 border border-[#1C1917] bg-[#F2ECE1] p-3.5 sm:flex-row sm:items-center">
                      <input
                        type="text"
                        value={manualFeedInput}
                        onChange={(e) => setManualFeedInput(e.target.value)}
                        placeholder={`https://${candidate.domain}/feed/`}
                        className="flex-1 border border-[#DDD5C7] bg-white px-3 py-1.5 font-mono text-xs text-[#1C1917] focus:border-[#1E40AF] focus:outline-none"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy || !manualFeedInput.trim()}
                          onClick={() =>
                            handlePromote(candidate, manualFeedInput)
                          }
                          className="border border-[#1E40AF] bg-[#1E40AF] px-3 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold text-white hover:bg-[#1D4ED8] cursor-pointer disabled:opacity-50"
                        >
                          Save Feed &amp; Promote
                        </button>
                        <button
                          type="button"
                          onClick={() => setManualFeedCandidateId(null)}
                          className="border border-[#DDD5C7] bg-white px-2.5 py-1.5 text-[11px] font-display uppercase tracking-wider text-[#57534E] hover:text-[#1C1917] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
