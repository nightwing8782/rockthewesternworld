'use client';

import { subscribeUser } from '@/lib/lookups';
import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { Mail, CheckCircle2, Loader2, ArrowRight } from 'lucide-react';

export interface DispatchSignupProps {
  variant?: 'hero' | 'sidebar' | 'inline';
  source?: string;
  heading?: string;
  description?: string;
}

export default function DispatchSignup({
  variant = 'sidebar',
  source = 'broadsheet',
  heading,
  description,
}: DispatchSignupProps) {
  const [email, setEmail] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const mountedAtRef = useRef<number>(0);
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [successMessage, setSuccessMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    mountedAtRef.current = Date.now();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !email.includes('@')) {
      setStatus('error');
      setErrorMessage('Please provide a valid email address.');
      return;
    }

    setStatus('loading');
    setErrorMessage('');

    try {
      const elapsed = mountedAtRef.current > 0 ? Date.now() - mountedAtRef.current : 2000;
      const res = await subscribeUser(email, honeypot, elapsed, source);
      setStatus('success');
      if (res.alreadySubscribed) {
        setSuccessMessage('You are already on the list — thank you for reading along.');
      } else if (res.welcomeSent) {
        setSuccessMessage('You’re subscribed! A welcome letter is on its way to your inbox.');
      } else {
        setSuccessMessage("You're subscribed to Rock The Western World. Thank you for reading.");
      }
      setEmail('');
      setHoneypot('');
    } catch (err: unknown) {
      setStatus('error');
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to subscribe. Please try again.'
      );
    }
  };

  const honeypotField = (
    <div
      className="hidden"
      aria-hidden="true"
      style={{ display: 'none', position: 'absolute', left: '-9999px' }}
    >
      <label htmlFor={`website_url_verification_${variant}`}>Do not fill this field</label>
      <input
        id={`website_url_verification_${variant}`}
        type="text"
        name="website_url_verification"
        tabIndex={-1}
        autoComplete="off"
        value={honeypot}
        onChange={(e) => setHoneypot(e.target.value)}
      />
    </div>
  );

  if (variant === 'hero') {
    return (
      <section
        id="subscribe"
        className="w-full bg-[#F2ECE1] border-y-2 border-[#1C1917] px-5 sm:px-8 py-6 sm:py-8 mb-10"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-display font-bold uppercase tracking-[0.22em] text-[#B45309]">
              <Mail className="w-3.5 h-3.5 text-[#1E40AF] shrink-0" />
              <span>ROCK THE WESTERN WORLD</span>
              <span className="text-[#9C9589]">◆</span>
              <span className="text-[#1E40AF]">BIWEEKLY NEWSLETTER</span>
            </div>

            <h2 className="font-display font-black text-xl sm:text-2xl lg:text-[26px] text-[#1C1917] leading-snug tracking-tight">
              {heading || "After 19 Years in Corporate Life, I'm Starting Over in the Classroom."}
            </h2>

            <p className="text-sm sm:text-[15px] font-serif leading-relaxed text-[#3A352F] max-w-2xl">
              {description ||
                'Honest letters from Dan Billings on work, teaching, and AI—alongside essays on the books, records, and culture that keep life interesting. Full-text letters in your inbox. Free to join.'}
            </p>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pt-1 text-xs font-display font-bold uppercase tracking-wider">
              <Link
                href="/never-good-enough/"
                className="text-[#1E40AF] hover:text-[#1C1917] inline-flex items-center gap-1 transition-colors"
              >
                <span>Start Here: Issue #1</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
              <Link
                href="/?category=The%20Room%20Where%20It%20Happens"
                className="text-[#B45309] hover:text-[#1C1917] transition-colors"
              >
                The Room Where It Happens
              </Link>
              <Link
                href="/about"
                className="text-[#44403C] hover:text-[#1E40AF] transition-colors"
              >
                About
              </Link>
              <Link
                href="/archive"
                className="text-[#44403C] hover:text-[#1E40AF] transition-colors"
              >
                Archive
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5">
            {status === 'success' ? (
              <div className="p-4 bg-[#FAF8F5] border border-[#1E40AF]/40 flex items-start gap-2.5 text-[#1C1917] text-sm font-serif">
                <CheckCircle2 className="w-4 h-4 text-[#1E40AF] shrink-0 mt-0.5" />
                <span>{successMessage}</span>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-2 w-full">
                {honeypotField}
                <div className="flex flex-col sm:flex-row gap-2 w-full">
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Enter your email address..."
                    required
                    aria-label="Email address for Rock The Western World newsletter"
                    className="flex-1 min-w-0 bg-[#FAF8F5] border border-[#1C1917]/40 px-3.5 py-2.5 text-sm text-[#1C1917] placeholder:text-[#78716C] focus:outline-none focus:ring-1 focus:ring-[#1E40AF] focus:border-[#1E40AF] rounded-none font-serif"
                  />
                  <button
                    type="submit"
                    disabled={status === 'loading'}
                    data-umami-event="Newsletter Subscribe: Hero"
                    className="bg-[#1C1917] hover:bg-[#1E40AF] text-[#FAF8F5] px-5 py-2.5 text-xs uppercase tracking-[0.16em] font-display font-bold transition-colors shrink-0 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {status === 'loading' ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Joining...</span>
                      </>
                    ) : (
                      <span>Subscribe Free</span>
                    )}
                  </button>
                </div>
                <p className="text-[11px] font-serif text-[#66615C]">
                  Free full-text issues &middot; Reply directly to every email &middot; One-click unsubscribe anytime.
                </p>
                {status === 'error' && (
                  <p className="text-xs text-red-700 font-serif">{errorMessage}</p>
                )}
              </form>
            )}
          </div>
        </div>
      </section>
    );
  }

  if (variant === 'inline') {
    return (
      <aside className="my-12 p-6 sm:p-8 bg-[#F2ECE1] border-2 border-[#1C1917] text-center font-serif">
        <div className="inline-flex items-center gap-2 mb-2 text-[11px] font-display font-bold uppercase tracking-[0.22em] text-[#B45309]">
          <span>◆</span>
          <span>THE DISPATCH NEWSLETTER</span>
          <span>◆</span>
        </div>

        <h3 className="font-display font-bold text-xl sm:text-2xl text-[#1C1917] mb-2 leading-snug">
          {heading || 'Get the Next Issue Directly in Your Inbox'}
        </h3>

        <p className="text-sm leading-relaxed text-[#44403C] max-w-lg mx-auto mb-5">
          {description ||
            'Full-text essays documenting the leap from corporate life into education, plus cultural criticism, reading notes, and records. No spam, no paywall, unsubscribe in one click.'}
        </p>

        {status === 'success' ? (
          <div className="max-w-md mx-auto p-3.5 bg-[#FAF8F5] border border-[#DDD5C7] flex items-center justify-center gap-2.5 text-stone-800 text-sm font-serif">
            <CheckCircle2 className="w-4 h-4 text-[#1E40AF] shrink-0" />
            <span>{successMessage}</span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="max-w-md mx-auto space-y-2.5">
            {honeypotField}
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Your email address..."
                required
                aria-label="Email address"
                className="flex-1 min-w-0 bg-[#FAF8F5] border border-stone-400 px-3.5 py-2.5 text-sm text-[#1C1917] placeholder:text-[#78716C] focus:outline-none focus:ring-1 focus:ring-[#1E40AF] rounded-none font-serif"
              />
              <button
                type="submit"
                disabled={status === 'loading'}
                data-umami-event={`Newsletter Subscribe: ${source}`}
                className="bg-[#1E40AF] hover:bg-[#1C1917] text-[#FAF8F5] px-5 py-2.5 text-xs uppercase tracking-[0.16em] font-display font-bold transition-colors shrink-0 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {status === 'loading' ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Joining...</span>
                  </>
                ) : (
                  <span>Subscribe</span>
                )}
              </button>
            </div>
            {status === 'error' && (
              <p className="text-xs text-red-700 font-serif">{errorMessage}</p>
            )}
          </form>
        )}
      </aside>
    );
  }

  // Default: compact sidebar variant
  return (
    <div className="w-full bg-[#F2ECE1] p-4 sm:p-5 border border-[#DDD5C7] box-border">
      <div className="flex items-center gap-2 mb-2">
        <Mail className="w-4 h-4 text-[#1E40AF] shrink-0" />
        <span className="text-xs font-display font-bold uppercase tracking-[0.2em] text-[#1E40AF]">
          THE DISPATCH
        </span>
      </div>

      <h3 className="font-display font-bold text-base sm:text-lg text-[#1C1917] mb-2 leading-snug">
        {heading || 'Receive Full Issues by Email'}
      </h3>

      <p className="text-[13px] font-serif leading-relaxed text-[#44403C] mb-4">
        {description ||
          'Field notes on leaving corporate life for education, plus occasional cultural essays and reading logs delivered directly to your inbox.'}
      </p>

      {status === 'success' ? (
        <div className="p-3 bg-[#FAF8F5] border border-stone-300 flex items-center gap-2.5 text-stone-800 text-[13px] font-serif">
          <CheckCircle2 className="w-4 h-4 text-[#1E40AF] shrink-0" />
          <span>{successMessage}</span>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-2 w-full">
          {honeypotField}

          <div className="flex flex-col gap-2 w-full">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Your email address..."
              required
              className="w-full min-w-0 bg-[#FAF8F5] border border-stone-300 px-3 py-2 text-sm text-[#1C1917] placeholder:text-[#78716C] focus:outline-none focus:ring-1 focus:ring-[#1E40AF] rounded-none font-serif box-border"
            />
            <button
              type="submit"
              disabled={status === 'loading'}
              className="w-full bg-stone-900 text-stone-100 px-4 py-2.5 text-xs uppercase tracking-wider font-display font-bold hover:bg-[#1E40AF] transition-colors shrink-0 flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
            >
              {status === 'loading' ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Subscribing...</span>
                </>
              ) : (
                <span>Subscribe Free</span>
              )}
            </button>
          </div>

          {status === 'error' && (
            <p className="text-xs text-red-700 font-serif mt-1">{errorMessage}</p>
          )}
        </form>
      )}
    </div>
  );
}
