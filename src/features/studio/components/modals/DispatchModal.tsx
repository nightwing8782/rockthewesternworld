'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  fetchNewsletterStatus,
  generateDispatchEmailHtml,
  sendTestNewsletter,
  broadcastNewsletterIssue,
  addSubscriberFromStudio,
  updateSubscriberStatusFromStudio,
  type Subscriber,
  type NewsletterBroadcastRecord,
  type NewsletterSenderStatus,
} from '@/lib/dispatch';
import {
  X,
  Send,
  Users,
  Eye,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ShieldCheck,
  History,
  Smartphone,
  Monitor,
  UserPlus,
  Download,
  RefreshCw,
  AlertTriangle,
  FileText,
  AlignLeft,
} from 'lucide-react';

interface DispatchModalProps {
  isOpen: boolean;
  onClose: () => void;
  entryId?: string | null;
  title: string;
  slug: string;
  kicker?: string;
  category?: string;
  deck?: string;
  excerpt?: string;
  contentHtml?: string;
  coverImageUrl?: string;
  coverCaption?: string;
  publishedAt?: string;
  issueNumber?: number | null;
  suggestedNextIssueNumber?: number;
  newsletterSentAt?: string | null;
  initialPersonalNote?: string;
  onBroadcastComplete?: (details: {
    issueNumber?: number | null;
    subject: string;
    personalNote: string;
    sentAt: string;
  }) => void;
}

export default function DispatchModal({
  isOpen,
  onClose,
  entryId,
  title,
  slug,
  kicker = 'EDITORIAL DISPATCH',
  category = '',
  deck = '',
  excerpt = '',
  contentHtml = '',
  coverImageUrl = '',
  coverCaption = '',
  publishedAt,
  issueNumber,
  suggestedNextIssueNumber = 1,
  newsletterSentAt,
  initialPersonalNote = '',
  onBroadcastComplete,
}: DispatchModalProps) {
  const [activeTab, setActiveTab] = useState<'compose' | 'subscribers' | 'history' | 'health'>('compose');
  const [previewWidth, setPreviewWidth] = useState<'desktop' | 'mobile'>('desktop');

  // Issue compose state (initialized from props; modal mounts conditionally when opened)
  const [subject, setSubject] = useState(() =>
    issueNumber
      ? `Issue #${issueNumber}: ${title || 'New Dispatch'}`
      : title || 'New Dispatch from Rock The Western World'
  );
  const [previewText, setPreviewText] = useState(() => deck || excerpt || '');
  const [issueNumInput, setIssueNumInput] = useState<string>(() =>
    issueNumber && Number.isFinite(issueNumber) ? String(issueNumber) : ''
  );
  const [customKicker, setCustomKicker] = useState(
    () => kicker || category || 'EDITORIAL DISPATCH'
  );
  const [personalNote, setPersonalNote] = useState(() => initialPersonalNote || '');
  const [deliveryMode, setDeliveryMode] = useState<'full_text' | 'excerpt'>('full_text');

  // Server & subscriber state
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [senderConfig, setSenderConfig] = useState<NewsletterSenderStatus | null>(null);
  const [subscribers, setSubscribers] = useState<Subscriber[]>([]);
  const [broadcasts, setBroadcasts] = useState<NewsletterBroadcastRecord[]>([]);
  const [highestBroadcastIssue, setHighestBroadcastIssue] = useState<number>(0);

  // Manual subscriber addition
  const [newSubEmail, setNewSubEmail] = useState('');
  const [addingSub, setAddingSub] = useState(false);
  const [subFeedback, setSubFeedback] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  // Test send state
  const [testEmail, setTestEmail] = useState(() =>
    typeof window !== 'undefined' ? localStorage.getItem('rww_newsletter_test_email') || '' : ''
  );
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [testStatus, setTestStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [testMessage, setTestMessage] = useState('');

  // Live broadcast state
  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const [broadcastResult, setBroadcastResult] = useState<{
    success: boolean;
    message: string;
    detail?: string;
  } | null>(null);

  const loadServerStatus = useCallback(async () => {
    setLoadingStatus(true);
    setStatusError(null);
    try {
      const res = await fetchNewsletterStatus();
      if (res.subscribers) setSubscribers(res.subscribers);
      if (res.broadcasts) setBroadcasts(res.broadcasts);
      if (res.config) setSenderConfig(res.config);
      if (typeof res.highestBroadcastIssue === 'number') {
        setHighestBroadcastIssue(res.highestBroadcastIssue);
      }
      if (!res.ok && res.error) {
        setStatusError(res.error);
      }
    } catch (err: unknown) {
      setStatusError(err instanceof Error ? err.message : 'Unable to load newsletter status.');
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  // Load live server sender config, subscribers, and send history on open
  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => {
      void loadServerStatus();
    }, 0);
    return () => clearTimeout(timer);
  }, [isOpen, loadServerStatus]);

  const parsedIssueNumber = useMemo(() => {
    const trimmed = issueNumInput.trim();
    if (!trimmed || !/^\d+$/.test(trimmed)) return null;
    const n = Number.parseInt(trimmed, 10);
    return n > 0 ? n : null;
  }, [issueNumInput]);

  const nextAvailableIssue = Math.max(suggestedNextIssueNumber, highestBroadcastIssue + 1);

  const activeSubscribers = useMemo(
    () => subscribers.filter((s) => !s.status || s.status === 'active'),
    [subscribers]
  );

  const previousSendForSlug = useMemo(
    () => broadcasts.find((b) => b.entry_slug === slug && b.sent_count > 0) || null,
    [broadcasts, slug]
  );

  const emailHtml = useMemo(
    () =>
      generateDispatchEmailHtml({
        title: title || 'Untitled Issue',
        slug: slug || 'untitled',
        issueNumber: parsedIssueNumber,
        kicker: customKicker,
        category,
        deck: deck || excerpt,
        excerpt: excerpt || deck,
        personalNote,
        contentHtml,
        coverImageUrl,
        coverCaption,
        publishedAt,
        deliveryMode,
        previewText,
      }),
    [
      title,
      slug,
      parsedIssueNumber,
      customKicker,
      category,
      deck,
      excerpt,
      personalNote,
      contentHtml,
      coverImageUrl,
      coverCaption,
      publishedAt,
      deliveryMode,
      previewText,
    ]
  );

  const handleAssignNextIssue = () => {
    const nextStr = String(nextAvailableIssue);
    setIssueNumInput(nextStr);
    if (!subject.toLowerCase().includes('issue #')) {
      setSubject(`Issue #${nextAvailableIssue}: ${title || 'New Dispatch'}`);
    }
  };

  const handleSendTest = async () => {
    const cleanEmail = testEmail.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setTestStatus('error');
      setTestMessage('Please enter a valid recipient email for the test send.');
      return;
    }

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('rww_newsletter_test_email', cleanEmail);
      } catch {}
    }

    setIsSendingTest(true);
    setTestStatus('idle');
    setTestMessage('');

    const res = await sendTestNewsletter(cleanEmail, {
      entryId,
      subject: subject.trim() || title || 'New Dispatch',
      title: title || 'Untitled Issue',
      slug: slug || 'untitled',
      issueNumber: parsedIssueNumber,
      kicker: customKicker,
      category,
      deck: deck || excerpt,
      excerpt: excerpt || deck,
      personalNote,
      contentHtml,
      coverImageUrl,
      coverCaption,
      publishedAt,
      deliveryMode,
      previewText,
    });

    setIsSendingTest(false);
    if (res.ok) {
      setTestStatus('success');
      setTestMessage(`Test issue sent to ${cleanEmail} via ${res.from || 'Resend'}.`);
    } else {
      setTestStatus('error');
      setTestMessage(res.error || 'Failed to send test dispatch.');
    }
  };

  const handleBroadcast = async () => {
    if (activeSubscribers.length === 0) {
      alert('No active subscribers are registered yet.');
      return;
    }

    const alreadySentNote =
      newsletterSentAt || previousSendForSlug
        ? '\n\n⚠️ NOTE: This entry was already broadcast previously. Confirm only if you intentionally want to send it again.'
        : '';

    const sandboxWarning = senderConfig?.isSandboxSender
      ? `\n\n⚠️ SENDER WARNING: Your Edge Function is currently using Resend's sandbox sender (${senderConfig.from}), which can only deliver to your own verified Resend account email until rockthewesternworld.com DNS is verified.`
      : '';

    const confirmed = window.confirm(
      `Send "${subject}" (${deliveryMode === 'full_text' ? 'Full-Text Issue' : 'Excerpt Teaser'}) to ${activeSubscribers.length} active subscriber(s)?${alreadySentNote}${sandboxWarning}`
    );
    if (!confirmed) return;

    setIsBroadcasting(true);
    setBroadcastResult(null);

    const res = await broadcastNewsletterIssue({
      entryId,
      subject: subject.trim() || title || 'New Dispatch',
      title: title || 'Untitled Issue',
      slug: slug || 'untitled',
      issueNumber: parsedIssueNumber,
      kicker: customKicker,
      category,
      deck: deck || excerpt,
      excerpt: excerpt || deck,
      personalNote,
      contentHtml,
      coverImageUrl,
      coverCaption,
      publishedAt,
      deliveryMode,
      previewText,
    });

    setIsBroadcasting(false);

    if (res.ok) {
      const sent = res.sentCount ?? 0;
      const failed = res.failedCount ?? 0;
      setBroadcastResult({
        success: true,
        message: `Broadcast ${res.status === 'partial' ? 'partially completed' : 'sent'}: ${sent} delivered${failed > 0 ? `, ${failed} failed` : ''}.`,
        detail: res.errorSummary || undefined,
      });
      onBroadcastComplete?.({
        issueNumber: parsedIssueNumber,
        subject: subject.trim() || title,
        personalNote,
        sentAt: new Date().toISOString(),
      });
      loadServerStatus();
    } else {
      setBroadcastResult({
        success: false,
        message: res.error || res.errorSummary || 'Broadcast failed.',
      });
    }
  };

  const handleManualAddSubscriber = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubEmail.trim()) return;
    setAddingSub(true);
    setSubFeedback(null);

    const res = await addSubscriberFromStudio(newSubEmail.trim());
    setAddingSub(false);
    if (res.ok) {
      setNewSubEmail('');
      setSubFeedback({ type: 'success', msg: `Added ${res.subscriber?.email || newSubEmail} as an active subscriber.` });
      loadServerStatus();
    } else {
      setSubFeedback({ type: 'error', msg: res.error || 'Could not add subscriber.' });
    }
  };

  const handleToggleSubscriberStatus = async (sub: Subscriber) => {
    if (!sub.id) return;
    const nextStatus = sub.status === 'unsubscribed' ? 'active' : 'unsubscribed';
    const res = await updateSubscriberStatusFromStudio(sub.id, nextStatus);
    if (res.ok) {
      loadServerStatus();
    } else {
      setSubFeedback({ type: 'error', msg: res.error || 'Could not update subscriber status.' });
    }
  };

  const handleExportCsv = () => {
    if (subscribers.length === 0) return;
    const rows = [
      ['email', 'status', 'source', 'subscribed_at'],
      ...subscribers.map((s) => [
        s.email,
        s.status || 'active',
        s.source || 'broadsheet',
        s.subscribed_at || s.created_at || '',
      ]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rtww-subscribers-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/65 backdrop-blur-xs z-50 flex items-center justify-center p-2 sm:p-5 overflow-y-auto font-serif">
      <div className="bg-[#FAF8F5] border border-[#DDD5C7] rounded-lg shadow-2xl max-w-6xl w-full flex flex-col max-h-[92vh] overflow-hidden text-[#1C1917]">
        {/* Modal Header */}
        <div className="px-5 sm:px-6 py-4 bg-[#F3EFEA] border-b border-[#DDD5C7] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-[#1C1917] text-[#D4AF37] rounded flex items-center justify-center font-bold text-xs shadow-xs">
              ◆
            </div>
            <div>
              <h3 className="font-display font-bold text-base text-[#1C1917] tracking-wider uppercase">
                The Dispatch • Newsletter Studio
              </h3>
              <p className="text-[11px] text-[#66615C] font-serif">
                Full-text Art Deco issues delivered via Supabase Edge Functions &amp; Resend
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-[#66615C] hover:text-[#1C1917] rounded hover:bg-[#EAE4D7] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="px-5 sm:px-6 border-b border-[#DDD5C7] bg-[#FAF8F5] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-4 overflow-x-auto">
            <button
              onClick={() => setActiveTab('compose')}
              className={`py-3 text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'compose'
                  ? 'border-[#1E40AF] text-[#1E40AF]'
                  : 'border-transparent text-[#66615C] hover:text-[#1C1917]'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Compose &amp; Preview</span>
            </button>

            <button
              onClick={() => setActiveTab('subscribers')}
              className={`py-3 text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'subscribers'
                  ? 'border-[#1E40AF] text-[#1E40AF]'
                  : 'border-transparent text-[#66615C] hover:text-[#1C1917]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Subscribers ({activeSubscribers.length})</span>
            </button>

            <button
              onClick={() => setActiveTab('history')}
              className={`py-3 text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'history'
                  ? 'border-[#1E40AF] text-[#1E40AF]'
                  : 'border-transparent text-[#66615C] hover:text-[#1C1917]'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>Send History ({broadcasts.length})</span>
            </button>

            <button
              onClick={() => setActiveTab('health')}
              className={`py-3 text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'health'
                  ? 'border-[#1E40AF] text-[#1E40AF]'
                  : 'border-transparent text-[#66615C] hover:text-[#1C1917]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Sender &amp; Domain</span>
              {senderConfig?.isSandboxSender && (
                <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" title="Sandbox sender active" />
              )}
            </button>
          </div>

          <div className="hidden md:flex items-center gap-2 text-[11px] font-mono text-[#78716C]">
            <span
              className={`w-2 h-2 rounded-full inline-block ${
                senderConfig?.hasResendApiKey ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
            <span>
              {activeSubscribers.length} Active Reader{activeSubscribers.length === 1 ? '' : 's'}
            </span>
          </div>
        </div>

        {/* Status Warning Banner if Edge Function unavailable or sandbox mode */}
        {statusError && (
          <div className="px-6 py-2.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0" />
              <span>{statusError}</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('health')}
              className="text-[11px] font-display font-bold uppercase tracking-wider text-[#1E40AF] underline shrink-0 cursor-pointer"
            >
              Setup Guide
            </button>
          </div>
        )}

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {activeTab === 'compose' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left Column: Compose Controls */}
              <div className="lg:col-span-5 space-y-4 font-serif">
                {/* Already Sent Guardrail */}
                {(newsletterSentAt || previousSendForSlug) && (
                  <div className="p-3 bg-amber-50 border border-amber-300 rounded text-xs text-amber-950 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                    <div>
                      <strong className="font-display uppercase tracking-wider text-[10px] block text-[#B45309]">
                        Previously Broadcast
                      </strong>
                      <span>
                        Sent on{' '}
                        {new Date(
                          previousSendForSlug?.sent_at || newsletterSentAt || ''
                        ).toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                        {previousSendForSlug
                          ? ` to ${previousSendForSlug.sent_count} reader(s)`
                          : ''}
                        .
                      </span>
                    </div>
                  </div>
                )}

                {/* Subject Line */}
                <div>
                  <label className="block text-[10px] font-display font-bold uppercase tracking-widest text-[#66615C] mb-1">
                    EMAIL SUBJECT LINE
                  </label>
                  <input
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Issue #1: Stepping Into the Classroom..."
                    className="w-full text-xs font-serif bg-[#F3EFEA] border border-[#DDD5C7] rounded px-3 py-2 text-[#1C1917] focus:outline-[#1E40AF]"
                  />
                </div>

                {/* Preview Text */}
                <div>
                  <label className="block text-[10px] font-display font-bold uppercase tracking-widest text-[#66615C] mb-1">
                    INBOX PREVIEW TEXT (PREHEADER)
                  </label>
                  <input
                    type="text"
                    value={previewText}
                    onChange={(e) => setPreviewText(e.target.value)}
                    placeholder="Short hook shown next to the subject line in Gmail & Apple Mail..."
                    className="w-full text-xs font-serif bg-[#F3EFEA] border border-[#DDD5C7] rounded px-3 py-2 text-[#1C1917] focus:outline-[#1E40AF]"
                  />
                </div>

                {/* Issue Number & Kicker */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[10px] font-display font-bold uppercase tracking-widest text-[#B45309]">
                        ISSUE NO.
                      </label>
                      <button
                        type="button"
                        onClick={handleAssignNextIssue}
                        className="text-[10px] font-display font-bold uppercase tracking-wider text-[#1E40AF] hover:underline cursor-pointer"
                      >
                        Use #{nextAvailableIssue}
                      </button>
                    </div>
                    <input
                      type="number"
                      min={1}
                      value={issueNumInput}
                      onChange={(e) => setIssueNumInput(e.target.value)}
                      placeholder={`e.g. ${nextAvailableIssue}`}
                      className="w-full text-xs font-mono bg-[#F3EFEA] border border-[#DDD5C7] rounded px-3 py-2 text-[#1C1917]"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-display font-bold uppercase tracking-widest text-[#66615C] mb-1">
                      KICKER
                    </label>
                    <input
                      type="text"
                      value={customKicker}
                      onChange={(e) => setCustomKicker(e.target.value)}
                      className="w-full text-xs font-serif bg-[#F3EFEA] border border-[#DDD5C7] rounded px-3 py-2 text-[#1C1917]"
                    />
                  </div>
                </div>

                {/* Delivery Format Toggle */}
                <div>
                  <label className="block text-[10px] font-display font-bold uppercase tracking-widest text-[#66615C] mb-1.5">
                    EMAIL DELIVERY FORMAT
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDeliveryMode('full_text')}
                      className={`px-3 py-2 rounded border text-xs font-display font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        deliveryMode === 'full_text'
                          ? 'bg-[#1C1917] text-[#FAF8F5] border-[#1C1917]'
                          : 'bg-[#F3EFEA] text-[#44403C] border-[#DDD5C7] hover:bg-[#EAE4D7]'
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Full-Text Issue</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeliveryMode('excerpt')}
                      className={`px-3 py-2 rounded border text-xs font-display font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        deliveryMode === 'excerpt'
                          ? 'bg-[#1C1917] text-[#FAF8F5] border-[#1C1917]'
                          : 'bg-[#F3EFEA] text-[#44403C] border-[#DDD5C7] hover:bg-[#EAE4D7]'
                      }`}
                    >
                      <AlignLeft className="w-3.5 h-3.5" />
                      <span>Excerpt Teaser</span>
                    </button>
                  </div>
                </div>

                {/* Personal Note / Letter from the Desk */}
                <div>
                  <label className="block text-[10px] font-display font-bold uppercase tracking-widest text-[#B45309] mb-1">
                    A NOTE FROM THE DESK (OPTIONAL EMAIL PREAMBLE)
                  </label>
                  <textarea
                    value={personalNote}
                    onChange={(e) => setPersonalNote(e.target.value)}
                    rows={3}
                    placeholder="Add a warm personal hello for subscribers before the main essay begins (only appears in the newsletter email)..."
                    className="w-full text-xs font-serif bg-[#F3EFEA] border border-[#DDD5C7] rounded px-3 py-2 text-[#1C1917] focus:outline-[#1E40AF]"
                  />
                </div>

                {/* Test Dispatch Box */}
                <div className="p-3.5 bg-[#F3EFEA] border border-[#DDD5C7] rounded space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-display font-bold uppercase tracking-widest text-[#1C1917]">
                      SEND TEST ISSUE
                    </span>
                    <span className="text-[10px] text-[#78716C]">Verify in your inbox first</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="email"
                      value={testEmail}
                      onChange={(e) => setTestEmail(e.target.value)}
                      placeholder="your-email@example.com"
                      className="flex-1 text-xs font-serif bg-white border border-[#DDD5C7] rounded px-2.5 py-1.5 text-[#1C1917]"
                    />
                    <button
                      type="button"
                      onClick={handleSendTest}
                      disabled={isSendingTest}
                      className="px-3 py-1.5 bg-[#1C1917] hover:bg-[#1E40AF] text-[#FAF8F5] rounded text-[10px] font-display uppercase tracking-wider font-bold transition-colors disabled:opacity-50 cursor-pointer flex items-center gap-1 shrink-0"
                    >
                      {isSendingTest ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                      <span>Send Test</span>
                    </button>
                  </div>
                  {testStatus === 'success' && (
                    <div className="text-[11px] text-emerald-700 flex items-center gap-1 font-serif">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{testMessage}</span>
                    </div>
                  )}
                  {testStatus === 'error' && (
                    <div className="text-[11px] text-red-700 flex items-center gap-1 font-serif">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{testMessage}</span>
                    </div>
                  )}
                </div>

                {/* Broadcast Result */}
                {broadcastResult && (
                  <div
                    className={`p-3 rounded border text-xs space-y-1 font-serif ${
                      broadcastResult.success
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-red-50 border-red-200 text-red-900'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold">
                      {broadcastResult.success ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0" />
                      )}
                      <span>{broadcastResult.message}</span>
                    </div>
                    {broadcastResult.detail && (
                      <p className="text-[11px] opacity-85 pl-6">{broadcastResult.detail}</p>
                    )}
                  </div>
                )}
              </div>

              {/* Right Column: Live Art Deco Email Preview */}
              <div className="lg:col-span-7 flex flex-col h-full min-h-[460px]">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] font-display font-bold uppercase tracking-widest text-[#66615C]">
                    SUBSCRIBER INBOX PREVIEW ({deliveryMode === 'full_text' ? 'FULL ISSUE' : 'EXCERPT'})
                  </span>
                  <div className="flex items-center gap-1 bg-[#F3EFEA] border border-[#DDD5C7] rounded p-0.5">
                    <button
                      type="button"
                      onClick={() => setPreviewWidth('desktop')}
                      className={`px-2 py-1 rounded text-[10px] font-display font-bold uppercase flex items-center gap-1 cursor-pointer ${
                        previewWidth === 'desktop'
                          ? 'bg-[#1C1917] text-[#FAF8F5]'
                          : 'text-[#66615C] hover:text-[#1C1917]'
                      }`}
                    >
                      <Monitor className="w-3 h-3" />
                      <span>Desktop</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewWidth('mobile')}
                      className={`px-2 py-1 rounded text-[10px] font-display font-bold uppercase flex items-center gap-1 cursor-pointer ${
                        previewWidth === 'mobile'
                          ? 'bg-[#1C1917] text-[#FAF8F5]'
                          : 'text-[#66615C] hover:text-[#1C1917]'
                      }`}
                    >
                      <Smartphone className="w-3 h-3" />
                      <span>Mobile</span>
                    </button>
                  </div>
                </div>
                <div className="flex-1 border border-[#DDD5C7] rounded overflow-hidden bg-[#EAE4D7] flex justify-center min-h-[460px] shadow-inner">
                  <iframe
                    title="Newsletter Issue Preview"
                    srcDoc={emailHtml}
                    className={`h-full min-h-[460px] border-none bg-white transition-all duration-200 ${
                      previewWidth === 'mobile' ? 'w-[375px] shadow-md' : 'w-full'
                    }`}
                  />
                </div>
              </div>
            </div>
          )}

          {activeTab === 'subscribers' && (
            <div className="space-y-4 font-serif">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#DDD5C7]">
                <div>
                  <h4 className="font-display font-bold text-sm text-[#1C1917] uppercase tracking-wider">
                    Subscriber Directory ({activeSubscribers.length} Active / {subscribers.length} Total)
                  </h4>
                  <p className="text-xs text-[#66615C]">
                    Every active subscriber gets a unique one-click unsubscribe token and RFC 8058 header.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    disabled={subscribers.length === 0}
                    className="px-3 py-1.5 bg-[#FAF8F5] hover:bg-[#F3EFEA] border border-[#DDD5C7] text-[#1C1917] rounded text-xs font-display uppercase font-bold tracking-wider cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={loadServerStatus}
                    disabled={loadingStatus}
                    className="px-3 py-1.5 bg-[#F3EFEA] hover:bg-[#EAE4D7] border border-[#DDD5C7] text-[#1C1917] rounded text-xs font-display uppercase font-bold tracking-wider cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>

              {/* Quick Manual Add Subscriber */}
              <form
                onSubmit={handleManualAddSubscriber}
                className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-3 bg-[#F3EFEA] border border-[#DDD5C7] rounded"
              >
                <input
                  type="email"
                  value={newSubEmail}
                  onChange={(e) => setNewSubEmail(e.target.value)}
                  placeholder="Add a reader manually (e.g. colleague@school.edu)..."
                  required
                  className="flex-1 text-xs bg-white border border-[#DDD5C7] rounded px-3 py-2 text-[#1C1917]"
                />
                <button
                  type="submit"
                  disabled={addingSub}
                  className="px-4 py-2 bg-[#1C1917] hover:bg-[#1E40AF] text-[#FAF8F5] rounded text-xs font-display font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {addingSub ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
                  <span>Add Subscriber</span>
                </button>
              </form>

              {subFeedback && (
                <div
                  className={`text-xs px-3 py-2 rounded border ${
                    subFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border-red-200 text-red-800'
                  }`}
                >
                  {subFeedback.msg}
                </div>
              )}

              {subscribers.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#78716C] italic">
                  No subscribers registered yet. Readers who sign up on the front page, About page, or at the end of an issue will appear here.
                </div>
              ) : (
                <div className="border border-[#DDD5C7] rounded overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#F3EFEA] border-b border-[#DDD5C7] font-display font-bold uppercase tracking-wider text-[10px] text-[#66615C]">
                        <th className="py-2.5 px-4">#</th>
                        <th className="py-2.5 px-4">Email</th>
                        <th className="py-2.5 px-4">Source</th>
                        <th className="py-2.5 px-4">Joined</th>
                        <th className="py-2.5 px-4">Status</th>
                        <th className="py-2.5 px-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DDD5C7]">
                      {subscribers.map((sub, idx) => {
                        const isActive = !sub.status || sub.status === 'active';
                        return (
                          <tr key={sub.id || idx} className="hover:bg-[#FAF5ED] transition-colors">
                            <td className="py-2.5 px-4 font-mono text-stone-400">{idx + 1}</td>
                            <td className="py-2.5 px-4 font-mono text-[#1C1917] font-medium">
                              {sub.email}
                            </td>
                            <td className="py-2.5 px-4 text-[#66615C] capitalize">
                              {(sub.source || 'broadsheet').replace(/_/g, ' ')}
                            </td>
                            <td className="py-2.5 px-4 text-[#78716C]">
                              {sub.subscribed_at || sub.created_at
                                ? new Date(sub.subscribed_at || sub.created_at || '').toLocaleDateString()
                                : '—'}
                            </td>
                            <td className="py-2.5 px-4">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-full text-[9px] font-display font-bold uppercase tracking-wider ${
                                  isActive
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-stone-200 text-stone-600'
                                }`}
                              >
                                {isActive ? 'Active' : 'Unsubscribed'}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              {sub.id && (
                                <button
                                  type="button"
                                  onClick={() => handleToggleSubscriberStatus(sub)}
                                  className="text-[10px] font-display font-bold uppercase tracking-wider text-[#1E40AF] hover:underline cursor-pointer"
                                >
                                  {isActive ? 'Unsubscribe' : 'Reactivate'}
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === 'history' && (
            <div className="space-y-4 font-serif">
              <div className="flex items-center justify-between pb-3 border-b border-[#DDD5C7]">
                <div>
                  <h4 className="font-display font-bold text-sm text-[#1C1917] uppercase tracking-wider">
                    Broadcast Ledger ({broadcasts.length})
                  </h4>
                  <p className="text-xs text-[#66615C]">
                    Permanent record of every issue sent from The Dispatch.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={loadServerStatus}
                  disabled={loadingStatus}
                  className="px-3 py-1.5 bg-[#F3EFEA] hover:bg-[#EAE4D7] border border-[#DDD5C7] text-[#1C1917] rounded text-xs font-display uppercase font-bold tracking-wider cursor-pointer"
                >
                  {loadingStatus ? 'Refreshing...' : '↻ Refresh'}
                </button>
              </div>

              {broadcasts.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#78716C] italic">
                  No newsletter broadcasts have been sent yet. Once you broadcast Issue #1, its delivery record will appear here.
                </div>
              ) : (
                <div className="border border-[#DDD5C7] rounded overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#F3EFEA] border-b border-[#DDD5C7] font-display font-bold uppercase tracking-wider text-[10px] text-[#66615C]">
                        <th className="py-2.5 px-4">Issue</th>
                        <th className="py-2.5 px-4">Subject</th>
                        <th className="py-2.5 px-4">Format</th>
                        <th className="py-2.5 px-4">Delivered</th>
                        <th className="py-2.5 px-4">Sent Date</th>
                        <th className="py-2.5 px-4 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DDD5C7]">
                      {broadcasts.map((b) => (
                        <tr key={b.id} className="hover:bg-[#FAF5ED]">
                          <td className="py-2.5 px-4 font-mono font-bold text-[#B45309]">
                            {b.issue_number ? `#${b.issue_number}` : '—'}
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="font-semibold text-[#1C1917]">{b.subject}</div>
                            <div className="text-[11px] font-mono text-[#78716C]">/{b.entry_slug}</div>
                          </td>
                          <td className="py-2.5 px-4 text-[#44403C]">
                            {b.delivery_mode === 'full_text' ? 'Full Text' : 'Excerpt'}
                          </td>
                          <td className="py-2.5 px-4 font-mono">
                            <span className="text-emerald-700 font-semibold">{b.sent_count}</span>
                            <span className="text-[#78716C]"> / {b.recipient_count}</span>
                            {b.failed_count > 0 && (
                              <span className="text-red-600 ml-1">({b.failed_count} failed)</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-[#78716C]">
                            {new Date(b.sent_at).toLocaleString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                              hour: 'numeric',
                              minute: '2-digit',
                            })}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-full text-[9px] font-display font-bold uppercase tracking-wider ${
                                b.status === 'completed'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : b.status === 'partial'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-red-100 text-red-800'
                              }`}
                            >
                              {b.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === 'health' && (
            <div className="max-w-2xl mx-auto space-y-5 font-serif py-1">
              {/* Live Server Config Card */}
              <div className="p-4 bg-[#F3EFEA] border border-[#DDD5C7] rounded space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-display font-bold uppercase tracking-wider text-xs text-[#1C1917]">
                    <ShieldCheck className="w-4 h-4 text-[#1E40AF]" />
                    <span>Live Edge Function Sender Status</span>
                  </div>
                  <button
                    type="button"
                    onClick={loadServerStatus}
                    className="text-[10px] font-display font-bold uppercase tracking-wider text-[#1E40AF] hover:underline cursor-pointer"
                  >
                    Re-check
                  </button>
                </div>

                {senderConfig ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 bg-white border border-[#DDD5C7] rounded">
                      <span className="block text-[10px] font-display uppercase tracking-wider text-[#66615C]">
                        Resend API Secret
                      </span>
                      <span
                        className={`font-bold ${
                          senderConfig.hasResendApiKey ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {senderConfig.hasResendApiKey
                          ? '✓ Configured in Supabase Secrets'
                          : '✗ Missing RESEND_API_KEY'}
                      </span>
                    </div>

                    <div className="p-3 bg-white border border-[#DDD5C7] rounded">
                      <span className="block text-[10px] font-display uppercase tracking-wider text-[#66615C]">
                        Active From Address
                      </span>
                      <span className="font-mono text-[11px] text-[#1C1917] break-all">
                        {senderConfig.from}
                      </span>
                    </div>

                    <div className="p-3 bg-white border border-[#DDD5C7] rounded">
                      <span className="block text-[10px] font-display uppercase tracking-wider text-[#66615C]">
                        Domain Verification Mode
                      </span>
                      <span
                        className={`font-bold ${
                          senderConfig.isSandboxSender ? 'text-[#B45309]' : 'text-emerald-700'
                        }`}
                      >
                        {senderConfig.isSandboxSender
                          ? '⚠ Sandbox (onboarding@resend.dev)'
                          : `✓ Custom Domain (${senderConfig.fromDomain})`}
                      </span>
                    </div>

                    <div className="p-3 bg-white border border-[#DDD5C7] rounded">
                      <span className="block text-[10px] font-display uppercase tracking-wider text-[#66615C]">
                        Reply-To Inbox
                      </span>
                      <span className="font-mono text-[11px] text-[#1C1917] break-all">
                        {senderConfig.replyTo || 'Not set (set NEWSLETTER_REPLY_TO)'}
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[#66615C] italic">
                    Deploy the `newsletter-broadcast` Edge Function to inspect live sender configuration.
                  </p>
                )}
              </div>

              {/* Resend Custom Domain Verification Checklist */}
              <div className="p-5 bg-white border border-[#DDD5C7] rounded space-y-3 text-xs leading-relaxed">
                <h4 className="font-display font-bold uppercase tracking-wider text-sm text-[#1C1917]">
                  Resend Custom Domain Verification Checklist
                </h4>
                <p className="text-[#44403C]">
                  Your Resend API key now lives exclusively inside <strong>Supabase Edge Function Secrets</strong> (never in the browser). To send to external subscribers beyond your own inbox, verify <span className="font-mono">rockthewesternworld.com</span> in Resend:
                </p>

                <ol className="list-decimal pl-5 space-y-2 text-[#242120]">
                  <li>
                    <strong>Add Domain in Resend:</strong> Go to{' '}
                    <a
                      href="https://resend.com/domains"
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#1E40AF] underline"
                    >
                      resend.com/domains
                    </a>{' '}
                    and add <span className="font-mono">rockthewesternworld.com</span> (or a dedicated subdomain like <span className="font-mono">mail.rockthewesternworld.com</span>).
                  </li>
                  <li>
                    <strong>Add DNS Records at SiteGround / Registrar:</strong> Copy the <strong>DKIM (TXT)</strong>, <strong>SPF (MX + TXT)</strong>, and <strong>DMARC (TXT)</strong> records Resend provides into your DNS Zone Editor, then click <em>Verify DNS Records</em>.
                  </li>
                  <li>
                    <strong>Set Supabase Edge Function Secrets:</strong>
                    <pre className="mt-1.5 p-2.5 bg-[#F3EFEA] border border-[#DDD5C7] rounded font-mono text-[11px] overflow-x-auto text-[#1C1917]">
{`supabase secrets set \\
  NEWSLETTER_FROM_EMAIL="Dan Billings · Rock The Western World <dispatch@rockthewesternworld.com>" \\
  NEWSLETTER_REPLY_TO="danbillingsster@gmail.com" \\
  PUBLIC_SITE_URL="https://rockthewesternworld.com"`}
                    </pre>
                  </li>
                  <li>
                    <strong>Send a Test Issue:</strong> Switch back to <em>Compose &amp; Preview</em>, send a test to a secondary email (e.g., Gmail/iCloud), verify the From header, Reply-To behavior, and one-click Unsubscribe button.
                  </li>
                </ol>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 sm:px-6 py-3.5 bg-[#F3EFEA] border-t border-[#DDD5C7] flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-[#66615C] font-serif">
            {activeTab === 'compose' && (
              <span>
                Ready to deliver{' '}
                <strong className="text-[#1C1917]">
                  {deliveryMode === 'full_text' ? 'full-text issue' : 'excerpt'}
                </strong>{' '}
                to <strong className="text-[#1C1917]">{activeSubscribers.length}</strong> active subscriber
                {activeSubscribers.length === 1 ? '' : 's'}.
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
            <button
              onClick={onClose}
              className="px-4 py-2 text-xs font-display uppercase tracking-widest text-[#66615C] hover:text-[#1C1917] cursor-pointer"
            >
              Close
            </button>

            {activeTab === 'compose' && (
              <button
                type="button"
                onClick={handleBroadcast}
                disabled={isBroadcasting || activeSubscribers.length === 0}
                className="flex items-center gap-2 px-5 py-2 bg-[#1E40AF] hover:bg-[#1D4ED8] text-white rounded text-xs font-display font-bold uppercase tracking-widest shadow-xs disabled:opacity-50 cursor-pointer transition-colors"
              >
                {isBroadcasting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Sending Issue...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    <span>Broadcast to All ({activeSubscribers.length})</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
