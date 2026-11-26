'use client';

import { useState } from 'react';
import type { DispatchAlertMode, DispatchSource } from '@/types/dispatch';
import type { DispatchActionResult } from '../hooks/useDispatchData';

interface SourcesManagerProps {
  sources: DispatchSource[];
  onAddSource: (input: {
    siteUrl: string;
    alertMode: DispatchAlertMode;
    manualFeedUrl?: string;
    manualName?: string;
  }) => Promise<DispatchActionResult<DispatchSource>>;
  onUpdateAlertMode: (
    sourceId: string,
    alertMode: DispatchAlertMode
  ) => Promise<DispatchActionResult<DispatchSource>>;
  onToggleActive: (
    sourceId: string,
    isActive: boolean
  ) => Promise<DispatchActionResult<DispatchSource>>;
}

function formatLastFetched(isoDate: string | null): string {
  if (!isoDate) return 'Pending first cron sync';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return 'Pending first cron sync';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function SourcesManager({
  sources,
  onAddSource,
  onUpdateAlertMode,
  onToggleActive,
}: SourcesManagerProps) {
  const [siteUrl, setSiteUrl] = useState('');
  const [alertMode, setAlertMode] = useState<DispatchAlertMode>('daily_digest');
  const [showManual, setShowManual] = useState(false);
  const [manualFeedUrl, setManualFeedUrl] = useState('');
  const [manualName, setManualName] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [busySourceId, setBusySourceId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const handleAddSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback(null);
    setIsAdding(true);

    const result = await onAddSource({
      siteUrl,
      alertMode,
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
    setShowManual(false);
    setFeedback({
      type: 'success',
      message: `Added "${result.data.name}" (${result.data.feed_url}). Click "Sync Feeds Now" to ingest posts immediately, or wait for the hourly pg_cron sync.`,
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

  const handleToggleActive = async (sourceId: string, nextActive: boolean) => {
    setBusySourceId(sourceId);
    setFeedback(null);
    const result = await onToggleActive(sourceId, nextActive);
    setBusySourceId(null);
    if (!result.ok) {
      setFeedback({ type: 'error', message: result.error });
    }
  };

  return (
    <section aria-label="VIP Sources" className="space-y-8">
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
        </div>

        <p className="mt-1.5 text-sm font-serif text-[#57534E]">
          Paste any independent blog or site URL to auto-detect its RSS or Atom
          feed, or enter the direct feed URL manually.
        </p>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <label htmlFor="writer-url-input" className="sr-only">
            Writer website URL
          </label>
          <input
            id="writer-url-input"
            type="text"
            required
            value={siteUrl}
            onChange={(e) => setSiteUrl(e.target.value)}
            placeholder="https://example-writer.com"
            disabled={isAdding}
            className="flex-1 border border-[#DDD5C7] bg-white px-3.5 py-2.5 text-sm font-serif text-[#1C1917] placeholder:text-[#9C9589] focus:border-[#1E40AF] focus:outline-none disabled:opacity-60"
          />

          <label htmlFor="writer-alert-mode-select" className="sr-only">
            Alert mode
          </label>
          <select
            id="writer-alert-mode-select"
            value={alertMode}
            onChange={(e) => setAlertMode(e.target.value as DispatchAlertMode)}
            disabled={isAdding}
            className="border border-[#DDD5C7] bg-white px-3 py-2.5 text-xs font-display uppercase tracking-wider font-bold text-[#1C1917] focus:border-[#1E40AF] focus:outline-none"
          >
            <option value="daily_digest">Daily Digest</option>
            <option value="instant">Instant Alert</option>
          </select>

          <button
            id="add-writer-submit-btn"
            type="submit"
            disabled={isAdding || !siteUrl.trim()}
            className="border border-[#1C1917] bg-[#1C1917] px-5 py-2.5 text-xs font-display uppercase tracking-widest font-bold text-[#FAF8F5] hover:bg-[#1E40AF] hover:border-[#1E40AF] transition-colors cursor-pointer disabled:opacity-50"
          >
            {isAdding ? 'Discovering…' : 'Discover & Add'}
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

        {feedback && (
          <p
            id="sources-feedback"
            role="status"
            className={`mt-3 border-l-2 pl-3 text-xs font-serif leading-relaxed ${
              feedback.type === 'error'
                ? 'border-red-700 text-red-800'
                : 'border-[#B45309] text-[#292524]'
            }`}
          >
            {feedback.message}
          </p>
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
              return (
                <li
                  key={source.id}
                  className={`py-5 transition-opacity ${
                    source.is_active ? 'opacity-100' : 'opacity-60'
                  }`}
                >
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                        <a
                          href={source.site_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-display text-lg font-bold text-[#1C1917] hover:text-[#1E40AF] hover:underline underline-offset-4"
                        >
                          {source.name}
                        </a>
                        {!source.is_active && (
                          <span className="text-[10px] font-display font-bold tracking-[0.14em] uppercase text-[#B45309]">
                            Paused
                          </span>
                        )}
                      </div>

                      <p className="mt-1 truncate font-mono text-xs text-[#66615C]">
                        {source.feed_url}
                      </p>

                      <p className="mt-1.5 text-xs font-serif text-[#78716C]">
                        Last synced: {formatLastFetched(source.last_fetched_at)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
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
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
