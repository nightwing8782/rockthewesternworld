'use client';

import { useEffect, useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  Mail,
  MessageSquare,
  RefreshCw,
  Scissors,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DispatchAlertMode,
  DispatchCaptureMethod,
  DispatchSource,
  DispatchSourceType,
} from '@/types/dispatch';
import type { DispatchActionResult } from '../hooks/useDispatchData';
import {
  CLIP_BOOKMARKLET_CODE,
  RESEND_INBOUND_WEBHOOK_URL,
} from '../utils/clipper';
import {
  deriveSiteHomeUrl,
  discoverFeedInBrowser,
  extractHostnameLabel,
  inferSourceType,
} from '../utils/feedDiscovery';

const QUICK_ADD_PREFIX = 'https://rockthewesternworld.com/dispatch/?addUrl=';
const BOOKMARKLET_CODE = `javascript:(function(){window.open('${QUICK_ADD_PREFIX}'+encodeURIComponent(location.href),'_blank');})();`;

type CopyTargetKey = 'bookmarklet' | 'shortcut' | 'clipper' | 'webhook';

const CAPTURE_METHOD_META: Record<
  DispatchCaptureMethod,
  { label: string; badgeClass: string; timestampLabel: string; emptyLabel: string }
> = {
  rss: {
    label: 'RSS',
    badgeClass: 'border-[#DDD5C7] bg-[#FAF8F5] text-[#57534E]',
    timestampLabel: 'Last synced',
    emptyLabel: 'Pending first cron sync',
  },
  email: {
    label: 'EMAIL',
    badgeClass: 'border-[#B45309] bg-[#F2ECE1] text-[#B45309]',
    timestampLabel: 'Last received',
    emptyLabel: 'Awaiting forwarded newsletter',
  },
  clip: {
    label: 'CLIPPER',
    badgeClass: 'border-[#1E40AF] bg-white text-[#1E40AF]',
    timestampLabel: 'Last clipped',
    emptyLabel: 'Clipped on demand',
  },
};

interface SourcesManagerProps {
  sources: DispatchSource[];
  quickAddUrl?: string | null;
  syncing?: boolean;
  onClearQuickAdd?: () => void;
  onSyncNow?: () => Promise<
    DispatchActionResult<{
      sourcesProcessed: number;
      newPostsInserted: number;
      candidatesTouched: number;
      blogrollCandidatesAdded: number;
    }>
  >;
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
  onToggleActive: (
    sourceId: string,
    isActive: boolean
  ) => Promise<DispatchActionResult<DispatchSource>>;
  onRemoveSource: (
    sourceId: string
  ) => Promise<DispatchActionResult<{ id: string; name: string }>>;
}

const GENERIC_NEWSLETTER_HOSTS = new Set([
  'substack.com',
  'patreon.com',
  'beehiiv.com',
  'medium.com',
  'ghost.io',
  'ghost.org',
]);

function suggestEmailSenderMatchers(name: string, rawUrl: string): string {
  const parts: string[] = [];
  const cleanName = name.trim().toLowerCase();
  if (cleanName.length >= 3) {
    parts.push(cleanName);
  }
  if (rawUrl.trim()) {
    try {
      const normalized = /^https?:\/\//i.test(rawUrl.trim())
        ? rawUrl.trim()
        : `https://${rawUrl.trim()}`;
      const parsed = new URL(normalized);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      if (host && !GENERIC_NEWSLETTER_HOSTS.has(host)) {
        parts.push(host);
        // For Beehiiv/Substack subdomains, also include the unique subdomain slug
        const subMatch = host.match(/^([a-z0-9-]+)\.(?:beehiiv|substack)\.com$/);
        if (subMatch?.[1] && subMatch[1].length >= 4 && !parts.includes(subMatch[1])) {
          parts.push(subMatch[1]);
        }
      }
    } catch {
      // Ignore partial URL while typing
    }
  }
  return Array.from(new Set(parts)).join(', ');
}

function formatLastFetched(
  isoDate: string | null,
  emptyLabel = 'Pending first cron sync'
): string {
  if (!isoDate) return emptyLabel;
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return emptyLabel;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function SourcesManager({
  sources,
  quickAddUrl = null,
  syncing = false,
  onClearQuickAdd,
  onSyncNow,
  onAddSource,
  onUpdateAlertMode,
  onUpdateSourceType,
  onToggleActive,
  onRemoveSource,
}: SourcesManagerProps) {
  const [addMode, setAddMode] = useState<'rss' | 'email'>('rss');
  const [siteUrl, setSiteUrl] = useState(() => quickAddUrl ?? '');
  const [alertMode, setAlertMode] = useState<DispatchAlertMode>('daily_digest');
  const [sourceType, setSourceType] = useState<DispatchSourceType>(() =>
    quickAddUrl ? inferSourceType(quickAddUrl) : 'blog'
  );
  const [typeManuallyChosen, setTypeManuallyChosen] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [manualFeedUrl, setManualFeedUrl] = useState('');
  const [manualName, setManualName] = useState('');
  const [emailName, setEmailName] = useState('');
  const [emailSiteUrl, setEmailSiteUrl] = useState('');
  const [emailPattern, setEmailPattern] = useState('');
  const [patternManuallyEdited, setPatternManuallyEdited] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [isProbingQuickAdd, setIsProbingQuickAdd] = useState(
    Boolean(quickAddUrl)
  );
  const [quickAddStatus, setQuickAddStatus] = useState<string | null>(
    quickAddUrl ? 'Scanning shared URL for RSS/Atom feed…' : null
  );
  const [showSyncHint, setShowSyncHint] = useState(false);
  const [busySourceId, setBusySourceId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [showQuickAddGuide, setShowQuickAddGuide] = useState(false);
  const [copiedKey, setCopiedKey] = useState<CopyTargetKey | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // V1.3/V1.5: Auto-discover feed details when arriving via `?addUrl=` from iPad Safari / Bookmarklet
  useEffect(() => {
    if (!quickAddUrl) return;
    let cancelled = false;

    discoverFeedInBrowser(quickAddUrl)
      .then((discovered) => {
        if (cancelled) return;
        const resolvedHome =
          discovered.siteUrl || deriveSiteHomeUrl(quickAddUrl) || quickAddUrl;
        setSiteUrl(resolvedHome);
        if (discovered.sourceType) {
          setSourceType(discovered.sourceType);
        } else {
          setSourceType(inferSourceType(resolvedHome, discovered.feedUrl));
        }
        if (discovered.siteTitle) {
          setManualName(discovered.siteTitle);
        } else {
          setManualName(extractHostnameLabel(resolvedHome));
        }

        if (discovered.feedUrl) {
          setManualFeedUrl(discovered.feedUrl);
          setShowManual(true);
          setQuickAddStatus(
            `Detected feed for ${discovered.siteTitle || extractHostnameLabel(resolvedHome)} — tap Subscribe below to add.`
          );
        } else {
          setShowManual(true);
          setQuickAddStatus(
            'Could not auto-detect an RSS/Atom feed from the shared URL — paste the direct feed URL below to subscribe.'
          );
        }
      })
      .catch(() => {
        if (cancelled) return;
        setShowManual(true);
        setQuickAddStatus(
          'Auto-discovery timed out — paste the direct RSS/Atom feed URL below to subscribe.'
        );
      })
      .finally(() => {
        if (!cancelled) {
          setIsProbingQuickAdd(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [quickAddUrl]);

  const handleCopyText = async (key: CopyTargetKey, value: string) => {
    setFeedback(null);
    let copied = false;

    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(value);
        copied = true;
      } catch {
        // Fall through to iPadOS/Safari execCommand fallback
      }
    }

    if (!copied && typeof document !== 'undefined') {
      try {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '0';
        ta.style.left = '-9999px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ta.setSelectionRange(0, value.length);
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } else {
      setFeedback({
        type: 'error',
        message: 'Tap the text box below to select all, then tap Copy.',
      });
    }
  };

  const handleAddSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback(null);
    setShowSyncHint(false);
    setIsAdding(true);

    if (addMode === 'email') {
      const result = await onAddSource({
        siteUrl: emailSiteUrl,
        alertMode,
        sourceType: 'newsletter',
        captureMethod: 'email',
        manualName: emailName,
        inboundSenderPattern: emailPattern,
      });

      setIsAdding(false);

      if (!result.ok) {
        setFeedback({ type: 'error', message: result.error });
        return;
      }

      setEmailName('');
      setEmailSiteUrl('');
      setEmailPattern('');
      setPatternManuallyEdited(false);
      setFeedback({
        type: 'success',
        message: `Allowlisted "${result.data.name}" for Inbound Email. Forward issues or subscribe with your private Resend receiving address to ingest them automatically.`,
      });
      return;
    }

    const result = await onAddSource({
      siteUrl,
      alertMode,
      sourceType,
      captureMethod: 'rss',
      manualFeedUrl: showManual ? manualFeedUrl : undefined,
      manualName: showManual ? manualName : undefined,
    });

    setIsAdding(false);

    if (!result.ok) {
      setFeedback({ type: 'error', message: result.error });
      if (result.error.toLowerCase().includes('auto-detect')) {
        setShowManual(true);
      }
      return;
    }

    setSiteUrl('');
    setManualFeedUrl('');
    setManualName('');
    setSourceType('blog');
    setTypeManuallyChosen(false);
    setShowManual(false);
    setQuickAddStatus(null);
    setShowSyncHint(true);
    onClearQuickAdd?.();
    setFeedback({
      type: 'success',
      message: `Added "${result.data.name}" (${result.data.feed_url}).`,
    });
  };

  const handleAlertModeChange = async (
    sourceId: string,
    nextMode: DispatchAlertMode
  ) => {
    setBusySourceId(sourceId);
    setFeedback(null);
    const result = await onUpdateAlertMode(sourceId, nextMode);
    setBusySourceId(null);
    if (!result.ok) {
      setFeedback({ type: 'error', message: result.error });
    }
  };

  const handleSourceTypeChange = async (
    sourceId: string,
    nextType: DispatchSourceType
  ) => {
    setBusySourceId(sourceId);
    setFeedback(null);
    const result = await onUpdateSourceType(sourceId, nextType);
    setBusySourceId(null);
    if (!result.ok) {
      setFeedback({ type: 'error', message: result.error });
    }
  };

  const handleToggleActive = async (sourceId: string, nextActive: boolean) => {
    setBusySourceId(sourceId);
    setFeedback(null);
    const result = await onToggleActive(sourceId, nextActive);
    setBusySourceId(null);
    if (!result.ok) {
      setFeedback({ type: 'error', message: result.error });
    }
  };

  const handleRemoveSource = async (sourceId: string) => {
    setBusySourceId(sourceId);
    setFeedback(null);
    const result = await onRemoveSource(sourceId);
    setBusySourceId(null);
    setConfirmRemoveId(null);
    if (!result.ok) {
      setFeedback({ type: 'error', message: result.error });
      return;
    }
    setFeedback({
      type: 'success',
      message: `Unsubscribed from "${result.data.name}" and cleared its posts.`,
    });
  };

  return (
    <section aria-label="VIP Sources" className="space-y-8">
      {/* V1.3 Quick-Add Arrival Banner */}
      {quickAddUrl && (
        <div
          id="quick-add-banner"
          className="border-2 border-[#1E40AF] bg-[#F2ECE1] p-4 text-xs font-serif text-[#1C1917]"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <p className="font-display text-[11px] font-bold uppercase tracking-[0.18em] text-[#1E40AF]">
                ◆ Safari Quick-Add Ready
              </p>
              <p className="truncate font-mono text-[11px] text-[#57534E]">
                {quickAddUrl}
              </p>
              {quickAddStatus && (
                <p
                  className={`text-xs ${
                    isProbingQuickAdd
                      ? 'text-[#B45309] animate-pulse'
                      : 'text-[#1C1917]'
                  }`}
                >
                  {quickAddStatus}
                </p>
              )}
            </div>
            {onClearQuickAdd && (
              <button
                type="button"
                onClick={() => {
                  setSiteUrl('');
                  setManualFeedUrl('');
                  setManualName('');
                  setShowManual(false);
                  setQuickAddStatus(null);
                  onClearQuickAdd();
                }}
                aria-label="Dismiss Quick-Add"
                className="p-1 text-[#66615C] hover:text-[#1C1917] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Add Writer URL form */}
      <form
        id="add-writer-form"
        onSubmit={handleAddSubmit}
        className="border-2 border-[#1C1917] bg-[#FAF8F5] p-5 sm:p-6 shadow-[6px_6px_0px_0px_#1C1917]"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-lg font-bold uppercase tracking-wider text-[#1C1917]">
            ◆ Add a VIP Writer
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            <button
              id="toggle-quick-add-guide-btn"
              type="button"
              onClick={() => setShowQuickAddGuide((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-serif text-[#1E40AF] underline underline-offset-4 hover:text-[#1C1917] cursor-pointer"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>
                {showQuickAddGuide
                  ? 'Hide capture setup'
                  : 'Quick-Add & Paid Capture Setup'}
              </span>
            </button>
            {addMode === 'rss' && (
              <button
                id="toggle-manual-feed-btn"
                type="button"
                onClick={() => setShowManual((v) => !v)}
                className="text-xs font-serif text-[#66615C] underline underline-offset-4 hover:text-[#1E40AF] cursor-pointer"
              >
                {showManual
                  ? 'Hide manual feed override'
                  : 'Specify feed URL manually'}
              </button>
            )}
          </div>
        </div>

        {/* Capture mode toggle: RSS / Social vs Inbound Email Newsletter */}
        <div
          role="group"
          aria-label="Choose how to add a VIP source"
          className="mt-3 inline-flex border border-[#1C1917] bg-white"
        >
          <button
            id="add-mode-rss-btn"
            type="button"
            onClick={() => {
              setAddMode('rss');
              setFeedback(null);
            }}
            className={`px-3 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold transition-colors cursor-pointer ${
              addMode === 'rss'
                ? 'bg-[#1C1917] text-[#FAF8F5]'
                : 'text-[#57534E] hover:text-[#1C1917]'
            }`}
          >
            RSS / Social Feed
          </button>
          <button
            id="add-mode-email-btn"
            type="button"
            onClick={() => {
              setAddMode('email');
              setFeedback(null);
            }}
            className={`inline-flex items-center gap-1.5 border-l border-[#1C1917] px-3 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold transition-colors cursor-pointer ${
              addMode === 'email'
                ? 'bg-[#B45309] text-[#FAF8F5]'
                : 'text-[#57534E] hover:text-[#1C1917]'
            }`}
          >
            <Mail className="w-3 h-3" />
            <span>Inbound Email Newsletter</span>
          </button>
        </div>

        {addMode === 'rss' ? (
          <>
            <p className="mt-2.5 text-sm font-serif text-[#57534E]">
              Paste any public blog, Beehiiv newsletter, Bluesky profile (
              <code className="font-mono text-xs">bsky.app/profile/…</code>), or
              article URL to auto-detect its RSS/Atom feed (or{' '}
              <code className="font-mono text-xs">sitemap.xml</code> when RSS is
              disabled).{' '}
              <span className="text-[#78716C]">
                For paywalled newsletters, switch to{' '}
                <strong>Inbound Email Newsletter</strong>.
              </span>
            </p>

            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              <label htmlFor="writer-url-input" className="sr-only">
                Writer website or Bluesky profile URL
              </label>
              <input
                id="writer-url-input"
                type="text"
                required
                value={siteUrl}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setSiteUrl(nextVal);
                  if (!typeManuallyChosen && nextVal.trim()) {
                    setSourceType(inferSourceType(nextVal, manualFeedUrl));
                  }
                }}
                placeholder="https://example-writer.com or bsky.app/profile/handle"
                disabled={isAdding || isProbingQuickAdd}
                className="flex-1 border border-[#DDD5C7] bg-white px-3.5 py-2.5 text-sm font-serif text-[#1C1917] placeholder:text-[#9C9589] focus:border-[#1E40AF] focus:outline-none disabled:opacity-60"
              />

              <label htmlFor="writer-source-type-select" className="sr-only">
                Source type
              </label>
              <select
                id="writer-source-type-select"
                value={sourceType}
                onChange={(e) => {
                  setSourceType(e.target.value as DispatchSourceType);
                  setTypeManuallyChosen(true);
                }}
                disabled={isAdding || isProbingQuickAdd}
                className="border border-[#DDD5C7] bg-white px-3 py-2.5 text-xs font-display uppercase tracking-wider font-bold text-[#1C1917] focus:border-[#1E40AF] focus:outline-none"
              >
                <option value="blog">Blog</option>
                <option value="newsletter">Newsletter</option>
                <option value="social">Social</option>
              </select>

              <label htmlFor="writer-alert-mode-select" className="sr-only">
                Alert mode
              </label>
              <select
                id="writer-alert-mode-select"
                value={alertMode}
                onChange={(e) =>
                  setAlertMode(e.target.value as DispatchAlertMode)
                }
                disabled={isAdding || isProbingQuickAdd}
                className="border border-[#DDD5C7] bg-white px-3 py-2.5 text-xs font-display uppercase tracking-wider font-bold text-[#1C1917] focus:border-[#1E40AF] focus:outline-none"
              >
                <option value="daily_digest">Daily Digest</option>
                <option value="instant">Instant Alert</option>
              </select>

              <button
                id="add-writer-submit-btn"
                type="submit"
                disabled={isAdding || isProbingQuickAdd || !siteUrl.trim()}
                className="border border-[#1C1917] bg-[#1C1917] px-5 py-2.5 text-xs font-display uppercase tracking-widest font-bold text-[#FAF8F5] hover:bg-[#1E40AF] hover:border-[#1E40AF] transition-colors cursor-pointer disabled:opacity-50"
              >
                {isProbingQuickAdd
                  ? 'Scanning…'
                  : isAdding
                    ? 'Subscribing…'
                    : quickAddUrl && manualFeedUrl
                      ? 'Confirm & Subscribe'
                      : 'Discover & Add'}
              </button>
            </div>

            {showManual && (
              <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[#DDD5C7] pt-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="manual-feed-url-input"
                    className="block text-[10px] font-display font-bold tracking-[0.14em] uppercase text-[#66615C]"
                  >
                    Direct Feed URL (optional)
                  </label>
                  <input
                    id="manual-feed-url-input"
                    type="text"
                    value={manualFeedUrl}
                    onChange={(e) => setManualFeedUrl(e.target.value)}
                    placeholder="https://example-writer.com/feed.xml"
                    className="mt-1 w-full border border-[#DDD5C7] bg-white px-3 py-2 font-mono text-xs text-[#1C1917] focus:border-[#1E40AF] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="manual-site-name-input"
                    className="block text-[10px] font-display font-bold tracking-[0.14em] uppercase text-[#66615C]"
                  >
                    Display Name (optional)
                  </label>
                  <input
                    id="manual-site-name-input"
                    type="text"
                    value={manualName}
                    onChange={(e) => setManualName(e.target.value)}
                    placeholder="Writer or publication name"
                    className="mt-1 w-full border border-[#DDD5C7] bg-white px-3 py-2 text-xs font-serif text-[#1C1917] focus:border-[#1E40AF] focus:outline-none"
                  />
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="mt-4 space-y-4">
            {/* Plain-English explanation of Inbound Email Newsletter allowlisting */}
            <div className="border-l-2 border-[#B45309] bg-[#F2ECE1]/70 px-4 py-3 text-xs font-serif leading-relaxed text-[#44403C] space-y-1">
              <p className="font-display text-[10px] font-bold uppercase tracking-[0.18em] text-[#B45309]">
                ◆ How Inbound Email Newsletters Work
              </p>
              <p>
                Use this for <strong>paywalled</strong> newsletters and
                member-only dispatches (such as <strong>Patreon</strong>,{' '}
                <strong>Puck</strong>, or paid <strong>Substacks</strong>)
                where full-text posts only arrive by email. Public non-RSS
                newsletters (such as public <strong>Beehiiv</strong> sites) can
                be added under <strong>RSS / Social Feed</strong> via{' '}
                <code className="font-mono text-[11px]">sitemap.xml</code>.
              </p>
              <ol className="list-decimal pl-4 space-y-0.5">
                <li>
                  <strong>Allowlist it below</strong> so your Resend webhook
                  recognizes incoming issues (all unlisted/promotional mail is
                  automatically ignored).
                </li>
                <li>
                  <strong>Route issues to Dispatch:</strong> either subscribe on
                  the newsletter&apos;s site using your private Resend receiving
                  address, or add the sender to your Gmail forwarding filter.
                </li>
              </ol>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="email-source-name-input"
                  className="block text-[10px] font-display font-bold tracking-[0.14em] uppercase text-[#66615C]"
                >
                  Publication Name
                </label>
                <input
                  id="email-source-name-input"
                  type="text"
                  required
                  value={emailName}
                  onChange={(e) => {
                    const nextName = e.target.value;
                    setEmailName(nextName);
                    if (!patternManuallyEdited) {
                      setEmailPattern(
                        suggestEmailSenderMatchers(nextName, emailSiteUrl)
                      );
                    }
                  }}
                  placeholder="e.g., The Freewheeling"
                  disabled={isAdding}
                  className="mt-1 w-full border border-[#DDD5C7] bg-white px-3 py-2 text-sm font-serif text-[#1C1917] placeholder:text-[#9C9589] focus:border-[#1E40AF] focus:outline-none disabled:opacity-60"
                />
              </div>

              <div>
                <label
                  htmlFor="email-source-url-input"
                  className="block text-[10px] font-display font-bold tracking-[0.14em] uppercase text-[#66615C]"
                >
                  Newsletter Website URL
                </label>
                <input
                  id="email-source-url-input"
                  type="text"
                  required
                  value={emailSiteUrl}
                  onChange={(e) => {
                    const nextUrl = e.target.value;
                    setEmailSiteUrl(nextUrl);
                    if (!patternManuallyEdited) {
                      setEmailPattern(
                        suggestEmailSenderMatchers(emailName, nextUrl)
                      );
                    }
                  }}
                  placeholder="https://example.beehiiv.com/"
                  disabled={isAdding}
                  className="mt-1 w-full border border-[#DDD5C7] bg-white px-3 py-2 text-sm font-serif text-[#1C1917] placeholder:text-[#9C9589] focus:border-[#1E40AF] focus:outline-none disabled:opacity-60"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="email-sender-pattern-input"
                className="block text-[10px] font-display font-bold tracking-[0.14em] uppercase text-[#66615C]"
              >
                Sender Matchers (comma-separated)
              </label>
              <input
                id="email-sender-pattern-input"
                type="text"
                required
                value={emailPattern}
                onChange={(e) => {
                  setEmailPattern(e.target.value);
                  setPatternManuallyEdited(true);
                }}
                placeholder="the freewheeling, graemes-newsletter-9b7503.beehiiv.com"
                disabled={isAdding}
                className="mt-1 w-full border border-[#DDD5C7] bg-white px-3 py-2 font-mono text-xs text-[#1C1917] placeholder:text-[#9C9589] focus:border-[#1E40AF] focus:outline-none disabled:opacity-60"
              />
              <p className="mt-1 text-[11px] font-serif text-[#66615C]">
                Your webhook checks each incoming email&apos;s{' '}
                <em>From</em>, <em>Reply-To</em>, <em>Subject</em>, and
                forwarded headers against these keywords. Avoid generic platform
                domains like{' '}
                <code className="font-mono text-[10px]">substack.com</code> or{' '}
                <code className="font-mono text-[10px]">beehiiv.com</code> on
                their own so unrelated mail isn&apos;t matched.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="email-alert-mode-select"
                  className="text-[10px] font-display font-bold tracking-[0.14em] uppercase text-[#66615C]"
                >
                  Delivery:
                </label>
                <select
                  id="email-alert-mode-select"
                  value={alertMode}
                  onChange={(e) =>
                    setAlertMode(e.target.value as DispatchAlertMode)
                  }
                  disabled={isAdding}
                  className="border border-[#DDD5C7] bg-white px-3 py-1.5 text-xs font-display uppercase tracking-wider font-bold text-[#1C1917] focus:border-[#1E40AF] focus:outline-none"
                >
                  <option value="daily_digest">Daily Digest</option>
                  <option value="instant">Instant Alert</option>
                </select>
              </div>

              <button
                id="add-email-source-submit-btn"
                type="submit"
                disabled={
                  isAdding ||
                  !emailName.trim() ||
                  !emailSiteUrl.trim() ||
                  !emailPattern.trim()
                }
                className="border border-[#B45309] bg-[#B45309] px-5 py-2 text-xs font-display uppercase tracking-widest font-bold text-[#FAF8F5] hover:bg-[#1C1917] hover:border-[#1C1917] transition-colors cursor-pointer disabled:opacity-50"
              >
                {isAdding ? 'Allowlisting…' : 'Allowlist Email Source'}
              </button>
            </div>
          </div>
        )}

        {feedback && (
          <div
            id="sources-feedback"
            role="status"
            className={`mt-3 flex flex-wrap items-center justify-between gap-3 border-l-2 pl-3 text-xs font-serif leading-relaxed ${
              feedback.type === 'error'
                ? 'border-red-700 text-red-800'
                : 'border-[#B45309] text-[#292524]'
            }`}
          >
            <span>{feedback.message}</span>
            {showSyncHint && onSyncNow && (
              <button
                type="button"
                disabled={syncing}
                onClick={async () => {
                  const syncRes = await onSyncNow();
                  if (syncRes.ok) {
                    setShowSyncHint(false);
                    setFeedback({
                      type: 'success',
                      message: `Synced ${syncRes.data.newPostsInserted} new posts & ${syncRes.data.blogrollCandidatesAdded} blogroll discoveries.`,
                    });
                  } else {
                    setFeedback({
                      type: 'error',
                      message: `Sync failed: ${syncRes.error}`,
                    });
                  }
                }}
                className="inline-flex items-center gap-1.5 border border-[#1E40AF] bg-[#1E40AF] px-3 py-1 text-[11px] font-display uppercase tracking-wider font-bold text-[#FAF8F5] hover:bg-[#1D4ED8] cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`}
                />
                <span>{syncing ? 'Syncing…' : 'Sync Posts & Blogroll Now'}</span>
              </button>
            )}
          </div>
        )}

        {/* V1.3 Collapsible iPad Shortcut & Safari Bookmarklet Setup Panel */}
        {showQuickAddGuide && (
          <div className="mt-5 space-y-4 border-t-2 border-double border-[#DDD5C7] pt-5 text-xs font-serif text-[#44403C]">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {/* iPadOS / iOS Share Sheet Shortcut */}
              <div className="border border-[#DDD5C7] bg-[#F2ECE1]/60 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-[#1C1917]">
                    <Smartphone className="w-3.5 h-3.5 text-[#B45309]" />
                    <span>iPad / iOS Share Sheet Shortcut</span>
                  </span>
                </div>
                <ol className="list-decimal space-y-1.5 pl-4 leading-relaxed text-[#44403C]">
                  <li>
                    Open Apple <strong>Shortcuts</strong> → tap <strong>+</strong> →
                    name it <strong>Add to Dispatch</strong>.
                  </li>
                  <li>
                    Tap the info <strong>(i)</strong> icon → enable{' '}
                    <strong>Show in Share Sheet</strong> (accepts{' '}
                    <em>Safari web pages</em> &amp; <em>URLs</em>).
                  </li>
                  <li>
                    Add action <strong>URL Encode</strong> (Input:{' '}
                    <em>Shortcut Input</em>).
                  </li>
                  <li>
                    Add action <strong>Open URLs</strong> and paste the prefix
                    below followed immediately by the{' '}
                    <em>URL Encoded Text</em> variable.
                  </li>
                </ol>
                <div className="pt-1">
                  <input
                    type="text"
                    readOnly
                    value={QUICK_ADD_PREFIX}
                    aria-label="iPad Shortcut URL prefix"
                    onFocus={(e) => e.currentTarget.select()}
                    onClick={(e) => e.currentTarget.select()}
                    className="block w-full border border-[#DDD5C7] bg-white px-2.5 py-1.5 font-mono text-[11px] text-[#1C1917] focus:border-[#1E40AF] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopyText('shortcut', QUICK_ADD_PREFIX)}
                    className="mt-2 inline-flex items-center gap-1.5 border border-[#1C1917] bg-[#1C1917] px-3 py-1 text-[10px] font-display uppercase tracking-wider font-bold text-[#FAF8F5] hover:bg-[#1E40AF] hover:border-[#1E40AF] cursor-pointer"
                  >
                    {copiedKey === 'shortcut' ? (
                      <>
                        <Check className="w-3 h-3" />
                        <span>Copied Prefix</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy Shortcut URL Prefix</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Safari / Desktop Bookmarklet */}
              <div className="border border-[#DDD5C7] bg-[#F2ECE1]/60 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-[#1C1917]">
                    <Bookmark className="w-3.5 h-3.5 text-[#1E40AF]" />
                    <span>Safari / Desktop Bookmarklet</span>
                  </span>
                </div>
                <p className="leading-relaxed text-[#44403C]">
                  Create any bookmark in your Safari Favorites Bar named{' '}
                  <strong>+ Dispatch</strong>, edit its address, and paste the
                  one-line bookmarklet below. Clicking it on any blog or
                  Substack opens this page pre-filled and ready to subscribe.
                </p>
                <div className="pt-1">
                  <input
                    type="text"
                    readOnly
                    value={BOOKMARKLET_CODE}
                    aria-label="Safari Bookmarklet code"
                    onFocus={(e) => e.currentTarget.select()}
                    onClick={(e) => e.currentTarget.select()}
                    className="block w-full border border-[#DDD5C7] bg-white px-2.5 py-1.5 font-mono text-[11px] text-[#1C1917] focus:border-[#1E40AF] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyText('bookmarklet', BOOKMARKLET_CODE)
                    }
                    className="mt-2 inline-flex items-center gap-1.5 border border-[#1E40AF] bg-white px-3 py-1 text-[10px] font-display uppercase tracking-wider font-bold text-[#1E40AF] hover:bg-[#1E40AF] hover:text-[#FAF8F5] cursor-pointer"
                  >
                    {copiedKey === 'bookmarklet' ? (
                      <>
                        <Check className="w-3 h-3" />
                        <span>Copied Bookmarklet</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy Bookmarklet Code</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* V1.4 Paid Subscription Capture Pipelines */}
            <div className="border-t border-[#DDD5C7] pt-4">
              <p className="mb-3 font-display text-[10px] font-bold uppercase tracking-[0.2em] text-[#B45309]">
                ◆ Paid Subscription Capture Pipelines (V1.4)
              </p>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* Authenticated Article Clipper Bookmarklet */}
                <div className="border border-[#1E40AF]/40 bg-white p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-[#1C1917]">
                      <Scissors className="w-3.5 h-3.5 text-[#1E40AF]" />
                      <span>Clip Article Bookmarklet</span>
                    </span>
                  </div>
                  <p className="leading-relaxed text-[#44403C]">
                    Save a Favorites bookmark named{' '}
                    <strong>Clip to Dispatch</strong> with the code below.
                    While signed into any paid magazine or newspaper (NYT,
                    Atlantic, New Yorker, WIRED, Harper&apos;s, NYRB, Medium),
                    tap it to extract the unlocked full text, auto-star it, and
                    open it here ready to quote in Studio.
                  </p>
                  <div className="pt-1">
                    <input
                      type="text"
                      readOnly
                      value={CLIP_BOOKMARKLET_CODE}
                      aria-label="Article Clipper bookmarklet code"
                      onFocus={(e) => e.currentTarget.select()}
                      onClick={(e) => e.currentTarget.select()}
                      className="block w-full border border-[#DDD5C7] bg-[#FAF8F5] px-2.5 py-1.5 font-mono text-[11px] text-[#1C1917] focus:border-[#1E40AF] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyText('clipper', CLIP_BOOKMARKLET_CODE)
                      }
                      className="mt-2 inline-flex items-center gap-1.5 border border-[#1E40AF] bg-[#1E40AF] px-3 py-1 text-[10px] font-display uppercase tracking-wider font-bold text-[#FAF8F5] hover:bg-[#1D4ED8] cursor-pointer"
                    >
                      {copiedKey === 'clipper' ? (
                        <>
                          <Check className="w-3 h-3" />
                          <span>Copied Clipper</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy Clipper Bookmarklet</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Resend Inbound Email Webhook */}
                <div className="border border-[#B45309]/40 bg-white p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-[#1C1917]">
                      <Mail className="w-3.5 h-3.5 text-[#B45309]" />
                      <span>Inbound Newsletter Webhook</span>
                    </span>
                  </div>
                  <p className="leading-relaxed text-[#44403C]">
                    Point a Resend Inbound{' '}
                    <code className="font-mono text-[10px]">
                      email.received
                    </code>{' '}
                    webhook at the endpoint below and auto-forward paid
                    newsletters (Puck, Platformer, Off Message, Law Dork,
                    Lenny&apos;s, Patreon) to your Resend receiving address.
                    Only allowlisted{' '}
                    <strong className="font-display text-[10px] uppercase">
                      EMAIL
                    </strong>{' '}
                    sources below are ingested; promotional mail is ignored.
                  </p>
                  <div className="pt-1">
                    <input
                      type="text"
                      readOnly
                      value={RESEND_INBOUND_WEBHOOK_URL}
                      aria-label="Resend Inbound webhook endpoint URL"
                      onFocus={(e) => e.currentTarget.select()}
                      onClick={(e) => e.currentTarget.select()}
                      className="block w-full border border-[#DDD5C7] bg-[#FAF8F5] px-2.5 py-1.5 font-mono text-[11px] text-[#1C1917] focus:border-[#1E40AF] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyText('webhook', RESEND_INBOUND_WEBHOOK_URL)
                      }
                      className="mt-2 inline-flex items-center gap-1.5 border border-[#B45309] bg-[#F2ECE1] px-3 py-1 text-[10px] font-display uppercase tracking-wider font-bold text-[#B45309] hover:bg-[#B45309] hover:text-[#FAF8F5] cursor-pointer"
                    >
                      {copiedKey === 'webhook' ? (
                        <>
                          <Check className="w-3 h-3" />
                          <span>Copied Webhook URL</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy Webhook URL</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* V1.5 Social VIP Aggregator (Bluesky, Threads & X) */}
            <div className="border-t border-[#DDD5C7] pt-4">
              <div className="border border-[#DDD5C7] bg-[#F2ECE1]/60 p-4 space-y-2">
                <span className="inline-flex items-center gap-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-[#1C1917]">
                  <MessageSquare className="w-3.5 h-3.5 text-[#1E40AF]" />
                  <span>Social VIP Feeds (Bluesky, Threads &amp; X)</span>
                </span>
                <p className="leading-relaxed text-[#44403C]">
                  <strong>Bluesky:</strong> Paste any profile URL (e.g.{' '}
                  <code className="font-mono text-[10px]">
                    https://bsky.app/profile/handle.bsky.social
                  </code>
                  ) above — its native{' '}
                  <code className="font-mono text-[10px]">/rss</code> feed and{' '}
                  <strong>Social</strong> tag are auto-detected.{' '}
                  <strong>Threads &amp; X:</strong> Click{' '}
                  <em>Specify feed URL manually</em>, paste your RSS bridge URL
                  (RSS.app, RSSHub, or Nitter/XCancel), and set Type to{' '}
                  <strong>Social</strong>. All{' '}
                  <code className="font-mono text-[10px]">@</code>-replies are
                  filtered automatically and updates bundle into{' '}
                  <strong>Social Dispatches</strong> at the bottom of your
                  morning digest.
                </p>
              </div>
            </div>
          </div>
        )}
      </form>

      {/* Sources directory */}
      <div>
        <div className="flex items-baseline justify-between border-b-2 border-[#1C1917] pb-2">
          <h3 className="text-xs font-display font-bold tracking-[0.18em] uppercase text-[#1C1917]">
            Subscribed Writers
          </h3>
          <span className="text-xs font-serif text-[#66615C]">
            {sources.filter((s) => s.is_active).length} active of{' '}
            {sources.length}
          </span>
        </div>

        {sources.length === 0 ? (
          <p className="py-10 text-center text-sm font-serif text-[#66615C]">
            No VIP sources configured yet. Add a writer&apos;s URL above to
            begin.
          </p>
        ) : (
          <ul className="divide-y divide-[#DDD5C7] border-b border-[#DDD5C7]">
            {sources.map((source) => {
              const isBusy = busySourceId === source.id;
              const method: DispatchCaptureMethod =
                source.capture_method ?? 'rss';
              const currentType: DispatchSourceType =
                source.source_type ??
                inferSourceType(source.site_url, source.feed_url);
              const meta = CAPTURE_METHOD_META[method] ?? CAPTURE_METHOD_META.rss;
              const secondaryMeta =
                method === 'email'
                  ? source.inbound_sender_pattern
                    ? `Matches: ${source.inbound_sender_pattern}`
                    : 'Inbound newsletter source'
                  : method === 'clip'
                    ? 'Captured via Browser Clipper'
                    : source.feed_url;
              return (
                <li
                  key={source.id}
                  className={`py-5 transition-opacity ${
                    source.is_active ? 'opacity-100' : 'opacity-60'
                  }`}
                >
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <a
                          href={source.site_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-display text-lg font-bold text-[#1C1917] hover:text-[#1E40AF] hover:underline underline-offset-4"
                        >
                          {source.name}
                        </a>
                        <span
                          className={`inline-flex items-center border px-1.5 py-0.5 text-[9px] font-display font-bold tracking-[0.16em] uppercase ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                        {!source.is_active && (
                          <span className="text-[10px] font-display font-bold tracking-[0.14em] uppercase text-[#B45309]">
                            Paused
                          </span>
                        )}
                      </div>

                      <p
                        className={`mt-1 truncate text-xs text-[#66615C] ${
                          method === 'clip' ? 'font-serif italic' : 'font-mono'
                        }`}
                        title={secondaryMeta}
                      >
                        {secondaryMeta}
                      </p>

                      <p className="mt-1.5 text-xs font-serif text-[#78716C]">
                        {meta.timestampLabel}:{' '}
                        {formatLastFetched(
                          source.last_fetched_at,
                          meta.emptyLabel
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <select
                        id={`source-type-${source.id}`}
                        aria-label={`Source type for ${source.name}`}
                        disabled={isBusy}
                        value={currentType}
                        onChange={(e) =>
                          handleSourceTypeChange(
                            source.id,
                            e.target.value as DispatchSourceType
                          )
                        }
                        className="border border-[#DDD5C7] bg-white px-2 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold text-[#44403C] hover:border-[#1C1917] focus:border-[#1E40AF] focus:outline-none cursor-pointer disabled:opacity-50"
                      >
                        <option value="blog">Blog</option>
                        <option value="newsletter">Newsletter</option>
                        <option value="social">Social</option>
                      </select>

                      <div
                        role="group"
                        aria-label={`Alert mode for ${source.name}`}
                        className="inline-flex border border-[#1C1917] bg-white"
                      >
                        <button
                          id={`source-digest-${source.id}`}
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            handleAlertModeChange(source.id, 'daily_digest')
                          }
                          className={`px-2.5 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                            source.alert_mode === 'daily_digest'
                              ? 'bg-[#1C1917] text-[#FAF8F5]'
                              : 'text-[#57534E] hover:text-[#1C1917]'
                          }`}
                        >
                          Daily Digest
                        </button>
                        <button
                          id={`source-instant-${source.id}`}
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            handleAlertModeChange(source.id, 'instant')
                          }
                          className={`border-l border-[#1C1917] px-2.5 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                            source.alert_mode === 'instant'
                              ? 'bg-[#B45309] text-[#FAF8F5]'
                              : 'text-[#57534E] hover:text-[#1C1917]'
                          }`}
                        >
                          Instant Alert
                        </button>
                      </div>

                      <button
                        id={`source-active-${source.id}`}
                        type="button"
                        disabled={isBusy}
                        title={
                          source.is_active
                            ? 'Pause syncing while keeping archived & starred posts'
                            : 'Resume syncing this source'
                        }
                        onClick={() =>
                          handleToggleActive(source.id, !source.is_active)
                        }
                        className={`border px-3 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                          source.is_active
                            ? 'border-[#DDD5C7] bg-white text-[#44403C] hover:border-[#1C1917] hover:text-[#1C1917]'
                            : 'border-[#1E40AF] bg-[#1E40AF] text-white hover:bg-[#1D4ED8]'
                        }`}
                      >
                        {source.is_active ? 'Active' : 'Resume'}
                      </button>

                      <button
                        id={`source-remove-${source.id}`}
                        type="button"
                        disabled={isBusy}
                        aria-expanded={confirmRemoveId === source.id}
                        title={`Unsubscribe and remove ${source.name}`}
                        onClick={() =>
                          setConfirmRemoveId((prev) =>
                            prev === source.id ? null : source.id
                          )
                        }
                        className={`inline-flex items-center gap-1 border px-2.5 py-1.5 text-[11px] font-display uppercase tracking-wider font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                          confirmRemoveId === source.id
                            ? 'border-red-700 bg-red-50 text-red-800'
                            : 'border-[#DDD5C7] bg-white text-[#78716C] hover:border-red-700 hover:text-red-800'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span className="sr-only sm:not-sr-only">Remove</span>
                      </button>
                    </div>
                  </div>

                  {confirmRemoveId === source.id && (
                    <div className="mt-3 flex flex-col gap-2.5 border border-red-800/40 bg-red-50/80 px-4 py-3 text-xs font-serif text-red-950 sm:flex-row sm:items-center sm:justify-between">
                      <p className="leading-relaxed">
                        Unsubscribe from <strong>{source.name}</strong> and
                        delete its ingested posts?{' '}
                        <span className="text-red-800/80">
                          (Click <strong>Active</strong> to pause instead if you
                          want to preserve starred posts.)
                        </span>
                      </p>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          id={`source-confirm-remove-${source.id}`}
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRemoveSource(source.id)}
                          className="border border-red-800 bg-red-800 px-3 py-1 text-[11px] font-display uppercase tracking-wider font-bold text-white hover:bg-red-900 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {isBusy ? 'Removing…' : 'Confirm Remove'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmRemoveId(null)}
                          className="border border-[#DDD5C7] bg-white px-3 py-1 text-[11px] font-display uppercase tracking-wider font-bold text-[#44403C] hover:border-[#1C1917] transition-colors cursor-pointer disabled:opacity-50"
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
      </div>
    </section>
  );
}
