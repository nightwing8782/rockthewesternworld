import type { Metadata } from 'next';
import Link from 'next/link';
import DispatchSignup from '@/components/home/DispatchSignup';
import { ArrowLeft, ArrowRight, BookOpen, GraduationCap, Mail } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Subscribe | Rock The Western World',
  description:
    'Subscribe to Rock The Western World — full-text essays from Dan Billings on leaving corporate life for public education, work in the age of AI, books, and culture.',
  alternates: {
    canonical: '/subscribe/',
  },
};

export default function SubscribePage() {
  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#242120] flex flex-col selection:bg-[#1E40AF] selection:text-white">
      {/* Minimal Top Bar */}
      <header className="w-full border-b border-[#DDD5C7] bg-[#FAF8F5]">
        <div className="max-w-3xl mx-auto px-4 sm:px-8 py-3 flex items-center justify-between text-xs font-display font-bold uppercase tracking-[0.16em]">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-[#44403C] hover:text-[#1E40AF] transition-colors group"
          >
            <ArrowLeft className="w-3.5 h-3.5 group-hover:-translate-x-0.5 transition-transform" />
            <span>Front Page</span>
          </Link>

          <div className="flex items-center gap-4 text-[#44403C]">
            <Link href="/archive" className="hover:text-[#1E40AF] transition-colors">
              Archive
            </Link>
            <Link href="/about" className="hover:text-[#1E40AF] transition-colors">
              About
            </Link>
          </div>
        </div>
      </header>

      {/* Centered Distraction-Free Subscribe Card */}
      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-10 sm:py-16">
        <div className="w-full max-w-2xl space-y-8">
          {/* Masthead Crest */}
          <div className="text-center space-y-3">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-[#1C1917] text-[#D4AF37] text-[10px] font-display font-bold uppercase tracking-[0.24em]">
              <span>◆</span>
              <span>ROCK THE WESTERN WORLD · LEXINGTON, KY</span>
              <span>◆</span>
            </div>

            <Link href="/" className="block group">
              <h1 className="font-display font-black text-3xl sm:text-5xl text-[#1C1917] tracking-[0.06em] uppercase leading-tight group-hover:text-[#1E40AF] transition-colors">
                Rock The Western World
              </h1>
            </Link>

            <p className="text-xs sm:text-sm font-display font-bold tracking-[0.25em] uppercase text-[#B45309]">
              It&rsquo;s Either Sadness or Euphoria
            </p>

            <p className="font-serif text-base sm:text-lg leading-relaxed text-[#3A352F] max-w-xl mx-auto pt-2">
              After nineteen years in corporate life, I&rsquo;m starting over in public education. Subscribe for full-text letters on{' '}
              <strong className="text-[#1C1917]">The Room Where It Happens</strong> — how work is changing in the age of AI — alongside essays on books, comics, music, and civic life.
            </p>
          </div>

          {/* Primary Signup Box */}
          <DispatchSignup
            variant="inline"
            source="subscribe_page"
            heading="Get Full Issues Straight in Your Inbox"
            description="Free, independent, and delivered only when there is something worth reading. Hit Reply on any issue to write back directly."
          />

          {/* Issue #1 Preview Card ("Start Here") */}
          <div className="p-5 sm:p-6 bg-[#FAF8F5] border border-[#DDD5C7] flex flex-col sm:flex-row sm:items-center justify-between gap-4 font-serif">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-[10px] font-display font-bold uppercase tracking-[0.2em]">
                <span className="px-2 py-0.5 bg-[#1C1917] text-[#D4AF37]">ISSUE NO. 1</span>
                <span className="text-[#B45309]">THE ROOM WHERE IT HAPPENS</span>
              </div>
              <h2 className="font-display font-bold text-lg sm:text-xl text-[#1C1917] leading-snug">
                Read the Inaugural Issue: Never Good Enough
              </h2>
              <p className="text-sm text-[#44403C] leading-relaxed">
                Why I walked away from nineteen years of corporate life, endless sign-offs, and the &ldquo;what about X?&rdquo; grind.
              </p>
            </div>

            <Link
              href="/never-good-enough/"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#1C1917] hover:bg-[#1E40AF] text-[#FAF8F5] text-xs font-display font-bold uppercase tracking-wider transition-colors shrink-0"
            >
              <span>Read Issue #1</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {/* Three Compact Pillars */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 text-xs font-serif text-[#44403C]">
            <div className="p-4 bg-[#F2ECE1]/70 border border-[#DDD5C7] space-y-1.5">
              <div className="flex items-center gap-1.5 font-display font-bold uppercase tracking-wider text-[#1C1917]">
                <GraduationCap className="w-3.5 h-3.5 text-[#1E40AF]" />
                <span>Work &amp; Education</span>
              </div>
              <p className="leading-relaxed">
                Honest dispatches on leaving corporate middle management, becoming a teacher, and navigating AI.
              </p>
            </div>

            <div className="p-4 bg-[#F2ECE1]/70 border border-[#DDD5C7] space-y-1.5">
              <div className="flex items-center gap-1.5 font-display font-bold uppercase tracking-wider text-[#1C1917]">
                <BookOpen className="w-3.5 h-3.5 text-[#B45309]" />
                <span>Culture &amp; Critique</span>
              </div>
              <p className="leading-relaxed">
                Essays and reading logs spanning literature, comics, theater, records, and public affairs.
              </p>
            </div>

            <div className="p-4 bg-[#F2ECE1]/70 border border-[#DDD5C7] space-y-1.5">
              <div className="flex items-center gap-1.5 font-display font-bold uppercase tracking-wider text-[#1C1917]">
                <Mail className="w-3.5 h-3.5 text-[#1E40AF]" />
                <span>Reader-First</span>
              </div>
              <p className="leading-relaxed">
                Full-text issues in your inbox, zero algorithmic noise, and one-click unsubscribe anytime.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
