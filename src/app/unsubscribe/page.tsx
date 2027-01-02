'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import Masthead from '@/components/navigation/Masthead';
import { unsubscribeByToken } from '@/lib/dispatch';
import { CheckCircle2, AlertCircle, Loader2, ArrowLeft, RotateCcw } from 'lucide-react';

function UnsubscribeContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token')?.trim() || '';
  const isPreview = searchParams.get('preview') === '1';

  const [state, setState] = useState<
    'loading' | 'preview' | 'unsubscribed' | 'resubscribed' | 'error'
  >(isPreview ? 'preview' : token ? 'loading' : 'error');
  const [maskedEmail, setMaskedEmail] = useState<string>('');
  const [message, setMessage] = useState<string>(
    !token && !isPreview
      ? 'This unsubscribe link is missing a valid token. If you want to be removed, reply to any dispatch email and I will take care of it immediately.'
      : ''
  );
  const [working, setWorking] = useState(false);

  useEffect(() => {
    if (isPreview || !token) return;

    let cancelled = false;
    (async () => {
      const res = await unsubscribeByToken(token, 'unsubscribe');
      if (cancelled) return;

      if (res.ok) {
        setMaskedEmail(res.maskedEmail || '');
        setState('unsubscribed');
      } else {
        setMessage(res.error || 'Could not process your unsubscribe request.');
        setState('error');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [token, isPreview]);

  const handleResubscribe = async () => {
    if (!token) return;
    setWorking(true);
    const res = await unsubscribeByToken(token, 'resubscribe');
    setWorking(false);
    if (res.ok) {
      setState('resubscribed');
    } else {
      setMessage(res.error || 'Could not reactivate your subscription.');
      setState('error');
    }
  };

  return (
    <div className="w-full max-w-lg mx-auto border-2 border-[#1C1917] bg-[#FAF8F5] p-8 sm:p-10 text-center font-serif">
      <div className="text-[11px] font-display font-bold uppercase tracking-[0.22em] text-[#B45309] mb-3">
        ◆ THE DISPATCH · SUBSCRIPTION PREFERENCES ◆
      </div>

      {state === 'loading' && (
        <div className="py-8 space-y-3">
          <Loader2 className="w-6 h-6 animate-spin text-[#1E40AF] mx-auto" />
          <p className="text-sm text-[#44403C]">Updating your subscription preferences…</p>
        </div>
      )}

      {state === 'preview' && (
        <div className="space-y-4">
          <h1 className="font-display font-black text-2xl text-[#1C1917]">
            Unsubscribe Link Preview
          </h1>
          <p className="text-sm leading-relaxed text-[#44403C]">
            This is a preview link from a test dispatch. When live issues are sent to subscribers, each reader receives a unique one-click unsubscribe token that removes them immediately.
          </p>
        </div>
      )}

      {state === 'unsubscribed' && (
        <div className="space-y-4">
          <CheckCircle2 className="w-8 h-8 text-emerald-700 mx-auto" />
          <h1 className="font-display font-black text-2xl text-[#1C1917]">
            You&rsquo;ve Been Unsubscribed
          </h1>
          <p className="text-sm leading-relaxed text-[#44403C]">
            {maskedEmail ? (
              <>
                <span className="font-mono text-[#1C1917]">{maskedEmail}</span> has been removed from{' '}
              </>
            ) : (
              'You have been removed from '
            )}
            <strong>Rock The Western World</strong> email dispatches. Thank you for reading along — you are always welcome back anytime.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={handleResubscribe}
              disabled={working}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#F2ECE1] hover:bg-[#EAE4D7] border border-[#DDD5C7] text-[#1C1917] text-xs font-display font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
            >
              {working ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
              <span>Clicked by mistake? Resubscribe</span>
            </button>
          </div>
        </div>
      )}

      {state === 'resubscribed' && (
        <div className="space-y-4">
          <CheckCircle2 className="w-8 h-8 text-[#1E40AF] mx-auto" />
          <h1 className="font-display font-black text-2xl text-[#1C1917]">
            Welcome Back
          </h1>
          <p className="text-sm leading-relaxed text-[#44403C]">
            {maskedEmail ? (
              <>
                <span className="font-mono text-[#1C1917]">{maskedEmail}</span> is active again on{' '}
              </>
            ) : (
              'Your subscription is active again on '
            )}
            <strong>Rock The Western World</strong>. You&rsquo;ll receive the next issue in your inbox.
          </p>
        </div>
      )}

      {state === 'error' && (
        <div className="space-y-4">
          <AlertCircle className="w-8 h-8 text-[#B45309] mx-auto" />
          <h1 className="font-display font-black text-2xl text-[#1C1917]">
            Could Not Verify Link
          </h1>
          <p className="text-sm leading-relaxed text-[#44403C]">{message}</p>
        </div>
      )}

      <div className="mt-8 pt-6 border-t border-[#DDD5C7]">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-display font-bold uppercase tracking-[0.18em] text-[#1E40AF] hover:text-[#1C1917]"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Return to Rock The Western World</span>
        </Link>
      </div>
    </div>
  );
}

export default function UnsubscribePage() {
  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#242120] flex flex-col selection:bg-[#1E40AF] selection:text-white">
      <Masthead />
      <main className="flex-1 flex items-center justify-center px-4 py-14">
        <Suspense
          fallback={
            <div className="text-xs font-display uppercase tracking-widest text-[#66615C]">
              Loading subscription preferences…
            </div>
          }
        >
          <UnsubscribeContent />
        </Suspense>
      </main>
    </div>
  );
}
