'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  ExternalLink,
  Feather,
  Lock,
  Mail,
  RefreshCw,
  Scissors,
  Star,
  X,
} from 'lucide-react';
import type {
  DispatchAlertMode,
  DispatchRadarCandidateItem,
  DispatchReaderPost,
  DispatchSimilarPostItem,
  DispatchSource,
  DispatchSourceType,
  DispatchWildcardItem,
  SemanticDiscoverySummary,
} from '@/types/dispatch';
import type { DispatchActionResult } from '../hooks/useDispatchData';
import {
  CLIP_ACK_MESSAGE,
  CLIP_READY_MESSAGE,
  extractClipPayloadFromMessage,
  type ClipArticlePayload,
  type ClipArticleResult,
} from '../utils/clipper';
import { readBrowserSelection } from '../utils/studioDraft';
import { ArticleReaderModal } from './ArticleReaderModal';
import { DiscoveryRadar } from './DiscoveryRadar';
import { SourcesManager } from './SourcesManager';

type TabKey = 'feed' | 'starred' | 'sources' | 'radar';

interface DispatchShellProps {
  posts: DispatchReaderPost[];
  sources: DispatchSource[];
  candidates: DispatchRadarCandidateItem[];
  wildcards: DispatchWildcardItem[];
  loading: boolean;
  refreshing: boolean;
  syncing: boolean;
  clipping: boolean;
  discoveringWildcards: boolean;
  loadError: string | null;
  onRefresh: () => void;
  onSyncFeedsNow: (options?: { scanBlogrolls?: boolean }) => Promise<
    DispatchActionResult<{
      sourcesProcessed: number;
      newPostsInserted: number;
      candidatesTouched: number;
      blogrollCandidatesAdded: number;
    }>
  >;
  onClipArticle: (
    payload: ClipArticlePayload
  ) => Promise<DispatchActionResult<ClipArticleResult>>;
  onRunSemanticDiscovery: () => Promise<
    DispatchActionResult<SemanticDiscoverySummary>
  >;
  onSignOut: () => Promise<void>;
  onToggleStar: (
    postId: string,
    nextStarred: boolean
  ) => Promise<DispatchActionResult<{ id: string; isStarred: boolean }>>;
  onToggleRead: (
    postId: string,
    nextRead: boolean
  ) => Promise<DispatchActionResult<{ id: string; isRead: boolean }>>;
  onMarkManyRead: (
    postIds: string[]
  ) => Promise<DispatchActionResult<{ count: number }>>;
  onAddSource: (input: {
    siteUrl: string;
    alertMode: DispatchAlertMode;
    sourceType?: DispatchSourceType;
    captureMethod?: 'rss' | 'email';
    inboundSenderPattern?: string;
    manualFeedUrl?: string;
    manualName?: string;
  }) => Promise<DispatchActionResult<DispatchSource>>;
  onUpdateAlertMode: (
    sourceId: string,
    alertMode: DispatchAlertMode
  ) => Promise<DispatchActionResult<DispatchSource>>;
  onUpdateSourceType: (
    sourceId: string,
    sourceType: DispatchSourceType
  ) => Promise<DispatchActionResult<DispatchSource>>;
  onToggleSourceActive: (
    sourceId: string,
    isActive: boolean
  ) => Promise<DispatchActionResult<DispatchSource>>;
  onRemoveSource: (
    sourceId: string
  ) => Promise<DispatchActionResult<{ id: string; name: string }>>;
  onPromoteCandidate: (
    candidate: DispatchRadarCandidateItem,
    manualFeedUrl?: string
  ) => Promise<
    DispatchActionResult<{ source: DispatchSource }> & {
      needsManualFeed?: boolean;
    }
  >;
  onDismissCandidate: (
    candidateId: string
  ) => Promise<DispatchActionResult<{ id: string }>>;
  onPromoteWildcard: (
    wildcard: DispatchWildcardItem,
    manualFeedUrl?: string
  ) => Promise<
    DispatchActionResult<{ source: DispatchSource }> & {
      needsManualFeed?: boolean;
    }
  >;
  onDismissWildcard: (
    wildcardId: string
  ) => Promise<DispatchActionResult<{ id: string }>>;
  onFindSimilarPosts: (postId: string) => Promise<DispatchSimilarPostItem[]>;
  onSendToStudioDraft: (
    post: DispatchReaderPost,
    options?: { selectedQuote?: string | null }
  ) => Promise<
    DispatchActionResult<{ draftId: string; usedSelection: boolean }>
  >;
}

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'feed', label: 'Dispatch Feed' },
  { key: 'starred', label: 'Starred' },
  { key: 'sources', label: 'VIP Sources' },
  { key: 'radar', label: 'Discovery Radar' },
];

function formatEditorialDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

function formatWireTimestamp(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function DispatchShell({
  posts,
  sources,
  candidates,
  wildcards,
  loading,
  refreshing,
  syncing,
  clipping,
  discoveringWildcards,
  loadError,
  onRefresh,
  onSyncFeedsNow,
  onClipArticle,
  onRunSemanticDiscovery,
  onSignOut,
  onToggleStar,
  onToggleRead,
  onMarkManyRead,
  onAddSource,
  onUpdateAlertMode,
  onUpdateSourceType,
  onToggleSourceActive,
  onRemoveSource,
  onPromoteCandidate,
  onDismissCandidate,
  onPromoteWildcard,
  onDismissWildcard,
  onFindSimilarPosts,
  onSendToStudioDraft,
}: DispatchShellProps) {
  const router = useRouter();
  const [quickAddUrl, setQuickAddUrl] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const raw = new URLSearchParams(window.location.search).get('addUrl');
    return raw?.trim() || null;
  });
  const [clipSessionState, setClipSessionState] = useState<
    'idle' | 'waiting' | 'saving'
  >(() => {
    if (typeof window === 'undefined') return 'idle';
    return new URLSearchParams(window.location.search).get('clip') === '1'
      ? 'waiting'
      : 'idle';
  });
  const clipHandledRef = useRef(false);
  const [activeTab, setActiveTab] = useState<TabKey>(() => {
    if (typeof window === 'undefined') return 'feed';
    const hasAddUrl = Boolean(
      new URLSearchParams(window.location.search).get('addUrl')?.trim()
    );
    return hasAddUrl ? 'sources' : 'feed';
  });
  const [readFilter, setReadFilter] = useState<'unread' | 'all'>('unread');
  const [typeFilter, setTypeFilter] = useState<'all' | 'editorial' | 'social'>(
    'all'
  );
  const [selectedSourceId, setSelectedSourceId] = useState<string>('all');
  const [activePostId, setActivePostId] = useState<string | null>(null);
  const [pendingStarIds, setPendingStarIds] = useState<Set<string>>(new Set());
  const [pendingReadIds, setPendingReadIds] = useState<Set<string>>(new Set());
  const [markingAllRead, setMarkingAllRead] = useState<boolean>(false);
  const [sendingDraftIds, setSendingDraftIds] = useState<Set<string>>(new Set());
  const [statusNotice, setStatusNotice] = useState<{
    type: 'info' | 'error';
    message: string;
  } | null>(null);

  const clearClipQueryParam = () => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (url.searchParams.has('clip')) {
        url.searchParams.delete('clip');
        window.history.replaceState({}, '', url.pathname + url.search);
      }
    }
  };

  // V1.4: Listen for authenticated Browser Clipper bookmarklet payload via postMessage
  useEffect(() => {
    if (clipSessionState !== 'waiting' || typeof window === 'undefined') return;

    let disposed = false;

    const handleMessage = async (event: MessageEvent) => {
      if (disposed || clipHandledRef.current) return;
      const payload = extractClipPayloadFromMessage(event.data);
      if (!payload) return;

      clipHandledRef.current = true;
      setClipSessionState('saving');
      setStatusNotice(null);
      clearClipQueryParam();

      // Acknowledge receipt so the bookmarklet stops retry timers
      try {
        const sourceWin = event.source as Window | null;
        sourceWin?.postMessage(CLIP_ACK_MESSAGE, event.origin || '*');
      } catch {
        // Non-fatal if opener already navigated away
      }

      const result = await onClipArticle(payload);
      if (disposed) return;

      setClipSessionState('idle');

      if (!result.ok) {
        setStatusNotice({
          type: 'error',
          message: `Clip failed: ${result.error}`,
        });
        return;
      }

      setActiveTab('feed');
      setSelectedSourceId('all');
      setActivePostId(result.data.postId);
      setStatusNotice({
        type: 'info',
        message: `${result.data.updatedExisting ? 'Updated clip' : 'Clipped'} from ${result.data.sourceName} — starred & ready for Studio Draft.`,
      });
    };

    window.addEventListener('message', handleMessage);

    const signalReady = () => {
      if (disposed || clipHandledRef.current) return;
      try {
        window.opener?.postMessage(CLIP_READY_MESSAGE, '*');
      } catch {
        // Opener may be closed or unavailable
      }
    };

    signalReady();
    const retryTimer = window.setTimeout(signalReady, 400);

    return () => {
      disposed = true;
      window.clearTimeout(retryTimer);
      window.removeEventListener('message', handleMessage);
    };
  }, [clipSessionState, onClipArticle]);

  const handleClearQuickAdd = () => {
    setQuickAddUrl(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (url.searchParams.has('addUrl')) {
        url.searchParams.delete('addUrl');
        window.history.replaceState({}, '', url.pathname + url.search);
      }
    }
  };

  const activePost = useMemo(
    () => posts.find((p) => p.id === activePostId) ?? null,
    [posts, activePostId]
  );

  const filterableSources = useMemo(() => {
    const base =
      typeFilter === 'social'
        ? sources.filter((s) => s.source_type === 'social')
        : typeFilter === 'editorial'
          ? sources.filter((s) => s.source_type !== 'social')
          : sources;
    return [...base].sort((a, b) => a.name.localeCompare(b.name));
  }, [sources, typeFilter]);

  const editorialRailSources = useMemo(
    () => filterableSources.filter((s) => s.source_type !== 'social'),
    [filterableSources]
  );

  const socialRailSources = useMemo(
    () => filterableSources.filter((s) => s.source_type === 'social'),
    [filterableSources]
  );

  const showLeftWritersRail =
    activeTab === 'feed' && !loading && sources.length > 1;

  const visiblePosts = useMemo(() => {
    let list = posts;
    if (activeTab === 'starred') {
      list = list.filter((p) => p.isStarred);
    } else if (activeTab === 'feed') {
      if (typeFilter === 'social') {
        list = list.filter((p) => p.sourceType === 'social');
      } else if (typeFilter === 'editorial') {
        list = list.filter((p) => p.sourceType !== 'social');
      }
      if (selectedSourceId !== 'all') {
        list = list.filter((p) => p.sourceId === selectedSourceId);
      }
      if (readFilter === 'unread') {
        list = list.filter((p) => !p.isRead);
      }
    }
    return list;
  }, [posts, activeTab, typeFilter, selectedSourceId, readFilter]);

  const handleSyncFeedsNow = async () => {
    setStatusNotice(null);
    const result = await onSyncFeedsNow();
    if (!result.ok) {
      setStatusNotice({
        type: 'error',
        message: `Sync failed: ${result.error}`,
      });
      return;
    }

    const { sourcesProcessed, newPostsInserted, candidatesTouched } =
      result.data;
    const parts = [
      `Synced ${sourcesProcessed} ${sourcesProcessed === 1 ? 'feed' : 'feeds'}`,
      `${newPostsInserted} new ${newPostsInserted === 1 ? 'post' : 'posts'}`,
    ];
    if (candidatesTouched > 0) {
      parts.push(`${candidatesTouched} radar updated`);
    }
    setStatusNotice({ type: 'info', message: parts.join(' · ') });
  };

  const handleToggleStar = async (postId: string, nextStarred: boolean) => {
    setPendingStarIds((prev) => new Set(prev).add(postId));
    setStatusNotice(null);

    const result = await onToggleStar(postId, nextStarred);

    setPendingStarIds((prev) => {
      const next = new Set(prev);
      next.delete(postId);
      return next;
    });

    if (!result.ok) {
      setStatusNotice({
        type: 'error',
        message: `Could not update star: ${result.error}`,
      });
    }
  };

  const handleToggleRead = async (postId: string, nextRead: boolean) => {
    setPendingReadIds((prev) => new Set(prev).add(postId));

    const result = await onToggleRead(postId, nextRead);

    setPendingReadIds((prev) => {
      const next = new Set(prev);
      next.delete(postId);
      return next;
    });

    if (!result.ok) {
      setStatusNotice({
        type: 'error',
        message: `Could not update read state: ${result.error}`,
      });
    }
  };

  const handleOpenPost = (post: DispatchReaderPost) => {
    setActivePostId(post.id);
    if (!post.isRead) {
      void handleToggleRead(post.id, true);
    }
  };

  const handleOpenPostById = (postId: string, fallbackUrl?: string) => {
    const matched = posts.find((p) => p.id === postId);
    if (matched) {
      handleOpenPost(matched);
      return;
    }
    if (fallbackUrl && typeof window !== 'undefined') {
      window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const handleMarkVisibleRead = async () => {
    const unreadIds = visiblePosts.filter((p) => !p.isRead).map((p) => p.id);
    if (unreadIds.length === 0) return;

    setMarkingAllRead(true);
    setStatusNotice(null);
    const result = await onMarkManyRead(unreadIds);
    setMarkingAllRead(false);

    if (!result.ok) {
      setStatusNotice({
        type: 'error',
        message: `Could not mark dispatches as read: ${result.error}`,
      });
    }
  };

  const handleSendToStudioDraft = async (
    post: DispatchReaderPost,
    explicitSelection?: string | null
  ) => {
    const selectedQuote =
      explicitSelection !== undefined
        ? explicitSelection
        : readBrowserSelection();

    setSendingDraftIds((prev) => new Set(prev).add(post.id));
    setStatusNotice(null);

    const result = await onSendToStudioDraft(post, { selectedQuote });

    setSendingDraftIds((prev) => {
      const next = new Set(prev);
      next.delete(post.id);
      return next;
    });

    if (!result.ok) {
      setStatusNotice({
        type: 'error',
        message: `Could not create Studio draft: ${result.error}`,
      });
      return;
    }

    setActivePostId(null);
    router.push(`/journal/?draft=${encodeURIComponent(result.data.draftId)}`);
  };

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#242120] font-reading selection:bg-[#1E40AF] selection:text-white">
      {/* Top Art Deco Utility Bar */}
      <div className="border-b border-[#DDD5C7] bg-[#FAF8F5]/95 backdrop-blur-xs sticky top-0 z-30">
        <div
          className={`mx-auto flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 sm:px-8 ${
            showLeftWritersRail ? 'max-w-5xl' : 'max-w-4xl'
          }`}
        >
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-[11px] font-display font-bold uppercase tracking-[0.2em] text-[#66615C] hover:text-[#1E40AF] transition-colors group"
            >
              <ArrowLeft className="w-3.5 h-3.5 group-hover:-translate-x-0.5 transition-transform" />
              <span>Broadsheet</span>
            </Link>
            <span className="text-[#DDD5C7] text-xs">|</span>
            <Link
              href="/journal/"
              className="inline-flex items-center gap-1.5 text-[11px] font-display font-bold uppercase tracking-[0.2em] text-[#1E40AF] hover:text-[#1C1917] transition-colors"
            >
              <Feather className="w-3.5 h-3.5" />
              <span>Editorial Studio</span>
            </Link>
          </div>

          <div className="flex items-center gap-2">
            <button
              id="sync-feeds-btn"
              type="button"
              disabled={syncing || loading}
              onClick={handleSyncFeedsNow}
              className="inline-flex items-center gap-1.5 border border-[#1C1917] bg-[#1C1917] px-3 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold text-[#FAF8F5] hover:bg-[#1E40AF] hover:border-[#1E40AF] transition-colors cursor-pointer disabled:opacity-50"
              title="Invoke Supabase dispatch-ingest Edge Function"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`}
              />
              <span>{syncing ? 'Syncing Feeds…' : 'Sync Feeds Now'}</span>
            </button>

            <button
              id="refresh-dispatch-btn"
              type="button"
              disabled={refreshing || loading}
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 border border-[#DDD5C7] bg-white px-2.5 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold text-[#44403C] hover:border-[#1C1917] hover:text-[#1C1917] transition-colors cursor-pointer disabled:opacity-50"
              title="Reload posts from Supabase"
            >
              <span className="hidden sm:inline">
                {refreshing ? 'Reloading…' : 'Reload'}
              </span>
              <span className="sm:hidden">↻</span>
            </button>

            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 border border-[#DDD5C7] bg-[#FAF8F5] px-3 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold text-[#66615C] hover:border-[#1C1917] hover:text-[#1C1917] transition-colors cursor-pointer"
              title="Lock Dispatch Reader & Studio Session"
            >
              <Lock className="w-3.5 h-3.5 text-[#B45309]" />
              <span className="hidden sm:inline">Lock</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Editorial Container (widens cleanly on desktop for sticky left Writers rail) */}
      <div
        className={`mx-auto w-full px-5 pb-24 pt-8 sm:px-8 sm:pt-12 ${
          showLeftWritersRail ? 'max-w-3xl lg:max-w-5xl' : 'max-w-3xl'
        }`}
      >
        {/* High-Contrast Art Deco Masthead */}
        <header className="deco-double-border py-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-[10px] font-display font-bold tracking-[0.25em] uppercase text-[#B45309]">
                ◆ Rock The Western World · Private Reading Room ◆
              </p>
              <h1 className="mt-1.5 font-display text-3xl sm:text-4xl font-black uppercase tracking-wider text-[#1C1917]">
                Personal Dispatch
              </h1>
              <p className="mt-1 text-xs font-serif italic text-[#66615C]">
                Chronological VIP wire, quiet archive, and outbound discovery
                radar.
              </p>
            </div>
          </div>
        </header>

        {/* Four Distraction-Free Tabs (Zero Unread-Count Badges) */}
        <nav
          aria-label="Primary views"
          className="mt-6 flex flex-wrap gap-x-6 gap-y-2 border-b border-[#DDD5C7]"
        >
          {TABS.map((tab) => {
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                id={`tab-${tab.key}`}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => setActiveTab(tab.key)}
                className={`relative -mb-px pb-3 text-xs font-display uppercase tracking-[0.16em] transition-colors cursor-pointer ${
                  isActive
                    ? 'border-b-2 border-[#1C1917] font-bold text-[#1C1917]'
                    : 'border-b-2 border-transparent font-semibold text-[#66615C] hover:text-[#1E40AF]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Status or Error Banner */}
        {loadError && (
          <div className="mt-6 border-2 border-red-800 bg-red-50 p-4 text-xs font-serif text-red-900">
            <strong className="font-display uppercase tracking-wider">
              Supabase Error:
            </strong>{' '}
            {loadError}. Make sure you have run the{' '}
            <code className="font-mono">20261126_dispatch_reader.sql</code>{' '}
            migration in Supabase.
          </div>
        )}

        {(clipSessionState !== 'idle' || clipping) && (
          <div
            id="dispatch-clip-banner"
            role="status"
            className="mt-5 flex items-center justify-between gap-3 border-2 border-[#1E40AF] bg-[#F2ECE1] px-4 py-3 text-xs font-serif text-[#1C1917]"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Scissors className="w-4 h-4 shrink-0 text-[#1E40AF]" />
              <p className="animate-pulse">
                {clipSessionState === 'saving' || clipping
                  ? 'Saving clipped full-text article to Personal Dispatch…'
                  : 'Waiting for article clip from your publication tab…'}
              </p>
            </div>
            {clipSessionState === 'waiting' && !clipping && (
              <button
                type="button"
                onClick={() => {
                  setClipSessionState('idle');
                  clearClipQueryParam();
                }}
                aria-label="Dismiss clip listener"
                className="p-1 text-[#66615C] hover:text-[#1C1917] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {statusNotice && (
          <p
            id="dispatch-status-notice"
            role="status"
            className={`mt-5 border-l-2 pl-3 text-xs font-serif ${
              statusNotice.type === 'error'
                ? 'border-red-700 text-red-800'
                : 'border-[#B45309] text-[#292524]'
            }`}
          >
            {statusNotice.message}
          </p>
        )}

        {/* Main Content Area */}
        <main className="mt-8">
          {loading ? (
            <div className="border border-[#DDD5C7] bg-[#F2ECE1]/40 px-6 py-16 text-center">
              <p className="text-xs font-display uppercase tracking-[0.22em] font-bold text-[#B45309] animate-pulse">
                Loading Personal Dispatch Wire…
              </p>
            </div>
          ) : (
            <>
              {(activeTab === 'feed' || activeTab === 'starred') && (
                <section
                  aria-label={
                    activeTab === 'starred'
                      ? 'Starred articles'
                      : 'Chronological dispatch feed'
                  }
                  className={
                    showLeftWritersRail
                      ? 'lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-10 lg:items-start'
                      : undefined
                  }
                >
                  {/* Sticky Left Writers & Voices Rail (Desktop / iPad Landscape) */}
                  {showLeftWritersRail && (
                    <aside
                      aria-label="Filter by writer or voice"
                      className="hidden lg:block lg:sticky lg:top-20 border-r border-[#DDD5C7] pr-5"
                    >
                      <div className="border-b-2 border-[#1C1917] pb-2">
                        <h2 className="text-[11px] font-display font-bold uppercase tracking-[0.18em] text-[#1C1917]">
                          ◆ {typeFilter === 'social' ? 'Social Voices' : 'Writers & Voices'}
                        </h2>
                      </div>

                      <nav className="mt-3 max-h-[calc(100vh-11rem)] overflow-y-auto space-y-4 pr-1">
                        <div>
                          <button
                            id="filter-source-all"
                            type="button"
                            onClick={() => setSelectedSourceId('all')}
                            className={`w-full text-left px-2.5 py-1.5 text-xs font-serif transition-colors cursor-pointer ${
                              selectedSourceId === 'all'
                                ? 'border-l-2 border-[#B45309] bg-[#F2ECE1]/80 font-bold text-[#1C1917]'
                                : 'border-l-2 border-transparent text-[#57534E] hover:bg-[#F2ECE1]/40 hover:text-[#1C1917]'
                            }`}
                          >
                            {typeFilter === 'social'
                              ? 'All Social VIPs'
                              : typeFilter === 'editorial'
                                ? 'All Essays & Newsletters'
                                : 'All Writers'}
                          </button>
                        </div>

                        {editorialRailSources.length > 0 && (
                          <div>
                            {typeFilter === 'all' && (
                              <p className="mb-1.5 px-2.5 text-[9px] font-display font-bold uppercase tracking-[0.18em] text-[#B45309]">
                                Essays &amp; Newsletters
                              </p>
                            )}
                            <ul className="space-y-0.5">
                              {editorialRailSources.map((src) => (
                                <li key={src.id}>
                                  <button
                                    id={`filter-source-${src.id}`}
                                    type="button"
                                    onClick={() => setSelectedSourceId(src.id)}
                                    title={src.name}
                                    className={`w-full truncate text-left px-2.5 py-1.5 text-xs font-serif transition-colors cursor-pointer ${
                                      selectedSourceId === src.id
                                        ? 'border-l-2 border-[#B45309] bg-[#F2ECE1]/80 font-bold text-[#1C1917]'
                                        : 'border-l-2 border-transparent text-[#57534E] hover:bg-[#F2ECE1]/40 hover:text-[#1C1917]'
                                    }`}
                                  >
                                    {src.name}
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {socialRailSources.length > 0 && (
                          <div>
                            {typeFilter === 'all' && (
                              <p className="mb-1.5 px-2.5 text-[9px] font-display font-bold uppercase tracking-[0.18em] text-[#1E40AF]">
                                Social Voices
                              </p>
                            )}
                            <ul className="space-y-0.5">
                              {socialRailSources.map((src) => (
                                <li key={src.id}>
                                  <button
                                    id={`filter-source-${src.id}`}
                                    type="button"
                                    onClick={() => setSelectedSourceId(src.id)}
                                    title={src.name}
                                    className={`w-full truncate text-left px-2.5 py-1.5 text-xs font-serif transition-colors cursor-pointer ${
                                      selectedSourceId === src.id
                                        ? 'border-l-2 border-[#1E40AF] bg-[#F2ECE1]/80 font-bold text-[#1C1917]'
                                        : 'border-l-2 border-transparent text-[#57534E] hover:bg-[#F2ECE1]/40 hover:text-[#1C1917]'
                                    }`}
                                  >
                                    {src.name}
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </nav>
                    </aside>
                  )}

                  {/* Main Reading Column */}
                  <div className="min-w-0">
                  {/* Quiet Unread / All + Content Type bar on Dispatch Feed */}
                  {activeTab === 'feed' && (
                    <div className="mb-6 border-b border-[#DDD5C7] pb-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <div
                            role="group"
                            aria-label="Filter dispatches by read status"
                            className="inline-flex border border-[#1C1917] bg-white"
                          >
                            <button
                              id="filter-read-unread"
                              type="button"
                              onClick={() => setReadFilter('unread')}
                              className={`px-3 py-1 text-[11px] font-display uppercase tracking-wider font-bold transition-colors cursor-pointer ${
                                readFilter === 'unread'
                                  ? 'bg-[#1C1917] text-[#FAF8F5]'
                                  : 'text-[#57534E] hover:text-[#1C1917]'
                              }`}
                            >
                              Unread
                            </button>
                            <button
                              id="filter-read-all"
                              type="button"
                              onClick={() => setReadFilter('all')}
                              className={`border-l border-[#1C1917] px-3 py-1 text-[11px] font-display uppercase tracking-wider font-bold transition-colors cursor-pointer ${
                                readFilter === 'all'
                                  ? 'bg-[#1C1917] text-[#FAF8F5]'
                                  : 'text-[#57534E] hover:text-[#1C1917]'
                              }`}
                            >
                              All
                            </button>
                          </div>

                          <div
                            role="group"
                            aria-label="Filter dispatches by content type"
                            className="inline-flex border border-[#DDD5C7] bg-white"
                          >
                            <button
                              id="filter-type-all"
                              type="button"
                              onClick={() => {
                                setTypeFilter('all');
                                setSelectedSourceId('all');
                              }}
                              className={`px-2.5 py-1 text-[11px] font-display uppercase tracking-wider font-bold transition-colors cursor-pointer ${
                                typeFilter === 'all'
                                  ? 'bg-[#F2ECE1] text-[#1C1917]'
                                  : 'text-[#66615C] hover:text-[#1C1917]'
                              }`}
                            >
                              All Types
                            </button>
                            <button
                              id="filter-type-editorial"
                              type="button"
                              onClick={() => {
                                setTypeFilter('editorial');
                                setSelectedSourceId('all');
                              }}
                              className={`border-l border-[#DDD5C7] px-2.5 py-1 text-[11px] font-display uppercase tracking-wider font-bold transition-colors cursor-pointer ${
                                typeFilter === 'editorial'
                                  ? 'bg-[#F2ECE1] text-[#1C1917]'
                                  : 'text-[#66615C] hover:text-[#1C1917]'
                              }`}
                            >
                              Essays
                            </button>
                            <button
                              id="filter-type-social"
                              type="button"
                              onClick={() => {
                                setTypeFilter('social');
                                setSelectedSourceId('all');
                              }}
                              className={`border-l border-[#DDD5C7] px-2.5 py-1 text-[11px] font-display uppercase tracking-wider font-bold transition-colors cursor-pointer ${
                                typeFilter === 'social'
                                  ? 'bg-[#F2ECE1] text-[#1E40AF]'
                                  : 'text-[#66615C] hover:text-[#1E40AF]'
                              }`}
                            >
                              Social
                            </button>
                          </div>

                          {/* Compact writer dropdown on mobile / portrait tablets */}
                          {filterableSources.length > 1 && (
                            <select
                              id="filter-source-mobile-select"
                              aria-label="Filter by writer"
                              value={selectedSourceId}
                              onChange={(e) =>
                                setSelectedSourceId(e.target.value)
                              }
                              className="lg:hidden border border-[#DDD5C7] bg-white px-2.5 py-1 text-xs font-serif text-[#1C1917] focus:border-[#1E40AF] focus:outline-none max-w-[200px]"
                            >
                              <option value="all">
                                {typeFilter === 'social'
                                  ? 'All Social VIPs'
                                  : 'All Writers'}
                              </option>
                              {editorialRailSources.length > 0 && (
                                <optgroup label="Essays & Newsletters">
                                  {editorialRailSources.map((src) => (
                                    <option key={src.id} value={src.id}>
                                      {src.name}
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                              {socialRailSources.length > 0 && (
                                <optgroup label="Social Voices">
                                  {socialRailSources.map((src) => (
                                    <option key={src.id} value={src.id}>
                                      {src.name}
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                            </select>
                          )}
                        </div>

                        {readFilter === 'unread' && visiblePosts.length > 0 && (
                          <button
                            id="mark-visible-read-btn"
                            type="button"
                            disabled={markingAllRead}
                            onClick={handleMarkVisibleRead}
                            className="inline-flex items-center gap-1.5 text-[11px] font-display uppercase tracking-wider font-bold text-[#66615C] hover:text-[#1C1917] transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <CheckCheck className="w-3.5 h-3.5 text-[#B45309]" />
                            <span>
                              {markingAllRead ? 'Marking…' : 'Mark all read'}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {visiblePosts.length === 0 ? (
                    <div className="border border-[#DDD5C7] bg-[#F2ECE1]/50 px-6 py-14 text-center">
                      <p className="font-display text-lg font-bold uppercase tracking-wider text-[#1C1917]">
                        {activeTab === 'starred'
                          ? 'No starred articles yet'
                          : typeFilter === 'social' &&
                              posts.every((p) => p.sourceType !== 'social')
                            ? 'No social VIPs yet'
                            : readFilter === 'unread' && posts.length > 0
                              ? 'All caught up'
                              : 'No dispatches ingested yet'}
                      </p>
                      <p className="mx-auto mt-2 max-w-md text-sm font-serif text-[#57534E]">
                        {activeTab === 'starred'
                          ? 'Star any post from your Dispatch Feed to preserve it in your permanent reading archive.'
                          : typeFilter === 'social' &&
                              posts.every((p) => p.sourceType !== 'social')
                            ? 'Add any Bluesky profile URL (or Threads/X RSS bridge) under VIP Sources to follow short-form updates here with @-replies filtered out.'
                            : readFilter === 'unread' && posts.length > 0
                              ? 'Everything on your reading wire has been read. Switch to All to revisit earlier dispatches.'
                              : 'Click "Sync Feeds Now" above to invoke the dispatch-ingest Supabase Edge Function and pull the latest posts from your VIP writers.'}
                      </p>
                      {activeTab === 'feed' &&
                        readFilter === 'unread' &&
                        posts.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setReadFilter('all')}
                            className="mt-5 border border-[#1C1917] bg-white px-4 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold text-[#1C1917] hover:bg-[#1C1917] hover:text-[#FAF8F5] transition-colors cursor-pointer"
                          >
                            View all dispatches
                          </button>
                        )}
                    </div>
                  ) : (
                    <ol className="divide-y divide-[#DDD5C7] border-b border-[#DDD5C7]">
                      {visiblePosts.map((post) => {
                        const isStarring = pendingStarIds.has(post.id);
                        const isUpdatingRead = pendingReadIds.has(post.id);
                        const isSendingDraft = sendingDraftIds.has(post.id);
                        const isDimmedRead =
                          activeTab === 'feed' &&
                          readFilter === 'all' &&
                          post.isRead;
                        const isSocial = post.sourceType === 'social';

                        if (isSocial) {
                          return (
                            <li
                              key={post.id}
                              className={`py-4 first:pt-1 transition-opacity ${
                                isDimmedRead
                                  ? 'opacity-65 hover:opacity-100'
                                  : 'opacity-100'
                              }`}
                            >
                              <article className="border border-[#DDD5C7] border-l-[3px] border-l-[#1E40AF] bg-[#F2ECE1]/45 px-4 py-3.5 sm:px-5 sm:py-4">
                                {/* Compact Wire Note Header */}
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                                    <a
                                      href={post.sourceSiteUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="font-display font-bold tracking-[0.14em] uppercase text-[#1E40AF] hover:text-[#1C1917] hover:underline underline-offset-2"
                                    >
                                      {post.sourceName}
                                    </a>
                                    <span className="inline-flex items-center border border-[#DDD5C7] bg-[#FAF8F5] px-1.5 py-0.5 text-[9px] font-display font-bold tracking-[0.16em] uppercase text-[#57534E]">
                                      Wire Note
                                    </span>
                                    <span className="text-[#DDD5C7]">◆</span>
                                    <time
                                      dateTime={post.publishedAt}
                                      className="font-serif text-[#66615C]"
                                    >
                                      {formatWireTimestamp(post.publishedAt)}
                                    </time>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <button
                                      id={`read-post-${post.id}`}
                                      type="button"
                                      disabled={isUpdatingRead}
                                      aria-pressed={post.isRead}
                                      onClick={() =>
                                        handleToggleRead(post.id, !post.isRead)
                                      }
                                      title={
                                        post.isRead
                                          ? 'Mark as unread'
                                          : 'Mark as read'
                                      }
                                      className={`inline-flex items-center gap-1 border px-2 py-0.5 text-[10px] font-display uppercase tracking-wider font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                                        post.isRead
                                          ? 'border-[#DDD5C7] bg-[#FAF8F5] text-[#66615C] hover:border-[#1C1917] hover:text-[#1C1917]'
                                          : 'border-[#DDD5C7] bg-white text-[#57534E] hover:border-[#1C1917] hover:text-[#1C1917]'
                                      }`}
                                    >
                                      {post.isRead ? (
                                        <>
                                          <Mail className="w-3 h-3" />
                                          <span>Unread</span>
                                        </>
                                      ) : (
                                        <>
                                          <Check className="w-3 h-3" />
                                          <span>Mark Read</span>
                                        </>
                                      )}
                                    </button>

                                    <button
                                      id={`star-post-${post.id}`}
                                      type="button"
                                      disabled={isStarring}
                                      aria-pressed={post.isStarred}
                                      onClick={() =>
                                        handleToggleStar(
                                          post.id,
                                          !post.isStarred
                                        )
                                      }
                                      className={`inline-flex items-center gap-1 border px-2 py-0.5 text-[10px] font-display uppercase tracking-wider font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                                        post.isStarred
                                          ? 'border-[#B45309] bg-[#FAF8F5] text-[#B45309]'
                                          : 'border-[#DDD5C7] bg-white text-[#57534E] hover:border-[#1C1917] hover:text-[#1C1917]'
                                      }`}
                                    >
                                      <Star
                                        className="w-3 h-3"
                                        fill={
                                          post.isStarred
                                            ? 'currentColor'
                                            : 'none'
                                        }
                                      />
                                      <span>
                                        {post.isStarred ? 'Starred' : 'Star'}
                                      </span>
                                    </button>

                                    <a
                                      href={post.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      aria-label={`Open original social post from ${post.sourceName}`}
                                      className="inline-flex items-center gap-1 border border-[#DDD5C7] bg-white px-2 py-0.5 text-[10px] font-display uppercase tracking-wider font-bold text-[#57534E] hover:border-[#1C1917] hover:text-[#1C1917] transition-colors"
                                    >
                                      <span>Post</span>
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  </div>
                                </div>

                                {/* Full Social Post Body Inline (no redundant headline) */}
                                <div className="mt-2.5">
                                  {post.sanitizedHtml ? (
                                    <div
                                      className="font-reading text-[0.95rem] leading-[1.68] text-[#242120] break-words [&_p+p]:mt-2.5 [&_a]:text-[#1E40AF] [&_a]:underline [&_a]:underline-offset-2 [&_blockquote]:mt-2.5 [&_blockquote]:border-l-2 [&_blockquote]:border-[#B45309]/70 [&_blockquote]:pl-3 [&_blockquote]:italic [&_blockquote]:text-[#44403C] [&_img]:mt-3 [&_img]:max-h-72 [&_img]:w-auto [&_img]:border [&_img]:border-[#DDD5C7]"
                                      dangerouslySetInnerHTML={{
                                        __html: post.sanitizedHtml,
                                      }}
                                    />
                                  ) : (
                                    <p className="font-reading text-[0.95rem] leading-[1.68] text-[#242120] whitespace-pre-line">
                                      {post.summary || post.title}
                                    </p>
                                  )}
                                </div>

                                {/* Sleek Wire Note Footer */}
                                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#DDD5C7]/70 pt-2.5">
                                  <button
                                    id={`open-post-${post.id}`}
                                    type="button"
                                    onClick={() => handleOpenPost(post)}
                                    className="text-[11px] font-display font-bold uppercase tracking-wider text-[#66615C] hover:text-[#1E40AF] transition-colors cursor-pointer"
                                  >
                                    {post.outboundLinks.length > 0
                                      ? 'Inspect referenced links →'
                                      : 'Open in viewer →'}
                                  </button>

                                  <button
                                    id={`studio-draft-post-${post.id}`}
                                    type="button"
                                    disabled={isSendingDraft}
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => handleSendToStudioDraft(post)}
                                    title="Creates a Studio draft (quoting any highlighted text or post body), stars this note, and opens the editor"
                                    className="inline-flex items-center gap-1.5 border border-[#1E40AF] bg-white px-2.5 py-0.5 text-[10px] font-display uppercase tracking-wider font-bold text-[#1E40AF] hover:bg-[#1E40AF] hover:text-[#FAF8F5] transition-colors cursor-pointer disabled:opacity-50"
                                  >
                                    <Feather className="w-3 h-3" />
                                    <span>
                                      {isSendingDraft
                                        ? 'Opening Studio…'
                                        : 'Quote to Studio'}
                                    </span>
                                  </button>
                                </div>
                              </article>
                            </li>
                          );
                        }

                        return (
                          <li
                            key={post.id}
                            className={`py-7 first:pt-2 transition-opacity ${
                              isDimmedRead
                                ? 'opacity-65 hover:opacity-100'
                                : 'opacity-100'
                            }`}
                          >
                            <article>
                              {/* Source, Date & Quick Actions */}
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                                  <a
                                    href={post.sourceSiteUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-display font-bold tracking-[0.14em] uppercase text-[#B45309] hover:text-[#1C1917] hover:underline underline-offset-2"
                                  >
                                    {post.sourceName}
                                  </a>
                                  <span className="text-[#DDD5C7]">◆</span>
                                  <time
                                    dateTime={post.publishedAt}
                                    className="font-serif text-[#66615C]"
                                  >
                                    {formatEditorialDate(post.publishedAt)}
                                  </time>
                                  {post.author && (
                                    <>
                                      <span className="text-[#DDD5C7]">◆</span>
                                      <span className="font-serif italic text-[#57534E]">
                                        {post.author}
                                      </span>
                                    </>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    id={`read-post-${post.id}`}
                                    type="button"
                                    disabled={isUpdatingRead}
                                    aria-pressed={post.isRead}
                                    onClick={() =>
                                      handleToggleRead(post.id, !post.isRead)
                                    }
                                    title={
                                      post.isRead
                                        ? 'Mark as unread'
                                        : 'Mark as read'
                                    }
                                    className={`inline-flex items-center gap-1 border px-2.5 py-1 text-[11px] font-display uppercase tracking-wider font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                                      post.isRead
                                        ? 'border-[#DDD5C7] bg-[#F2ECE1]/60 text-[#66615C] hover:border-[#1C1917] hover:text-[#1C1917]'
                                        : 'border-[#DDD5C7] bg-white text-[#57534E] hover:border-[#1C1917] hover:text-[#1C1917]'
                                    }`}
                                  >
                                    {post.isRead ? (
                                      <>
                                        <Mail className="w-3 h-3" />
                                        <span>Unread</span>
                                      </>
                                    ) : (
                                      <>
                                        <Check className="w-3 h-3" />
                                        <span>Mark Read</span>
                                      </>
                                    )}
                                  </button>

                                  <button
                                    id={`star-post-${post.id}`}
                                    type="button"
                                    disabled={isStarring}
                                    aria-pressed={post.isStarred}
                                    onClick={() =>
                                      handleToggleStar(post.id, !post.isStarred)
                                    }
                                    className={`inline-flex items-center gap-1 border px-2.5 py-1 text-[11px] font-display uppercase tracking-wider font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                                      post.isStarred
                                        ? 'border-[#B45309] bg-[#F2ECE1] text-[#B45309]'
                                        : 'border-[#DDD5C7] bg-white text-[#57534E] hover:border-[#1C1917] hover:text-[#1C1917]'
                                    }`}
                                  >
                                    <Star
                                      className="w-3 h-3"
                                      fill={
                                        post.isStarred ? 'currentColor' : 'none'
                                      }
                                    />
                                    <span>
                                      {post.isStarred ? 'Starred' : 'Star'}
                                    </span>
                                  </button>

                                  <a
                                    href={post.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`Open original post: ${post.title}`}
                                    className="inline-flex items-center gap-1 border border-[#DDD5C7] bg-white px-2.5 py-1 text-[11px] font-display uppercase tracking-wider font-bold text-[#57534E] hover:border-[#1C1917] hover:text-[#1C1917] transition-colors"
                                  >
                                    <span>External</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                </div>
                              </div>

                              {/* Editorial Headline */}
                              <h2 className="mt-3 font-display text-xl sm:text-2xl font-bold leading-snug tracking-wide text-[#1C1917]">
                                <button
                                  id={`open-post-${post.id}`}
                                  type="button"
                                  onClick={() => handleOpenPost(post)}
                                  className="text-left hover:text-[#1E40AF] transition-colors cursor-pointer"
                                >
                                  {post.title}
                                </button>
                              </h2>

                              {/* Excerpt */}
                              {post.summary && (
                                <p className="mt-2.5 text-[0.98rem] font-reading leading-[1.72] text-[#44403C]">
                                  {post.summary}
                                </p>
                              )}

                              {/* Bottom Action Row: Read in Viewer + Send to Studio Draft */}
                              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                                <button
                                  type="button"
                                  onClick={() => handleOpenPost(post)}
                                  className="text-xs font-display font-bold uppercase tracking-wider text-[#1C1917] underline decoration-[#B45309] underline-offset-4 hover:text-[#1E40AF] transition-colors cursor-pointer"
                                >
                                  Read in viewer →
                                </button>

                                <button
                                  id={`studio-draft-post-${post.id}`}
                                  type="button"
                                  disabled={isSendingDraft}
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() => handleSendToStudioDraft(post)}
                                  title="Creates a Studio draft (quoting any highlighted text or post summary), stars this post, and opens the editor"
                                  className="inline-flex items-center gap-1.5 border border-[#1E40AF] bg-white px-3 py-1 text-[11px] font-display uppercase tracking-wider font-bold text-[#1E40AF] hover:bg-[#1E40AF] hover:text-[#FAF8F5] transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  <Feather className="w-3 h-3" />
                                  <span>
                                    {isSendingDraft
                                      ? 'Opening Studio…'
                                      : 'Send to Studio Draft'}
                                  </span>
                                </button>
                              </div>
                            </article>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                  </div>
                </section>
              )}

              {activeTab === 'sources' && (
                <SourcesManager
                  sources={sources}
                  quickAddUrl={quickAddUrl}
                  syncing={syncing}
                  onClearQuickAdd={handleClearQuickAdd}
                  onSyncNow={() => onSyncFeedsNow()}
                  onAddSource={onAddSource}
                  onUpdateAlertMode={onUpdateAlertMode}
                  onUpdateSourceType={onUpdateSourceType}
                  onToggleActive={onToggleSourceActive}
                  onRemoveSource={async (sourceId) => {
                    const res = await onRemoveSource(sourceId);
                    if (res.ok && selectedSourceId === sourceId) {
                      setSelectedSourceId('all');
                    }
                    return res;
                  }}
                />
              )}

              {activeTab === 'radar' && (
                <DiscoveryRadar
                  candidates={candidates}
                  wildcards={wildcards}
                  syncing={syncing}
                  discoveringWildcards={discoveringWildcards}
                  onScanBlogrolls={() =>
                    onSyncFeedsNow({ scanBlogrolls: true })
                  }
                  onRunSemanticDiscovery={onRunSemanticDiscovery}
                  onPromote={onPromoteCandidate}
                  onDismiss={onDismissCandidate}
                  onPromoteWildcard={onPromoteWildcard}
                  onDismissWildcard={onDismissWildcard}
                  onOpenPostById={(postId) => handleOpenPostById(postId)}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Full-Article Editorial Reader Modal */}
      <ArticleReaderModal
        post={activePost}
        isStarred={activePost?.isStarred ?? false}
        isPendingStar={
          activePost ? pendingStarIds.has(activePost.id) : false
        }
        isRead={activePost?.isRead ?? false}
        isPendingRead={
          activePost ? pendingReadIds.has(activePost.id) : false
        }
        isSendingDraft={
          activePost ? sendingDraftIds.has(activePost.id) : false
        }
        onToggleStar={handleToggleStar}
        onToggleRead={handleToggleRead}
        onSendToStudioDraft={handleSendToStudioDraft}
        onFindSimilarPosts={onFindSimilarPosts}
        onOpenPostById={handleOpenPostById}
        onClose={() => setActivePostId(null)}
      />
    </div>
  );
}
