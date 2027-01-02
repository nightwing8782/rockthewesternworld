import type { Metadata } from 'next';
import Link from 'next/link';
import Masthead from '@/components/navigation/Masthead';
import DispatchSignup from '@/components/home/DispatchSignup';
import { ArrowLeft, BookOpen, GraduationCap, Mail, Newspaper } from 'lucide-react';

export const metadata: Metadata = {
  title: 'About | Rock The Western World',
  description:
    'About Rock The Western World — Dan Billings’ newsletter and broadsheet chronicling the career transition from corporate life to education alongside cultural criticism, books, and civic essays.',
  alternates: {
    canonical: '/about/',
  },
};

export default function AboutPage() {
  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#242120] flex flex-col selection:bg-[#1E40AF] selection:text-white">
      <Masthead />

      <main className="w-full max-w-[720px] mx-auto px-4 sm:px-8 py-10 sm:py-14 flex-1">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-display font-bold uppercase tracking-[0.2em] text-[#44403C] hover:text-[#1E40AF] transition-colors mb-8 group"
        >
          <ArrowLeft className="w-3.5 h-3.5 group-hover:-translate-x-0.5 transition-transform" />
          <span>Return to Front Page</span>
        </Link>

        {/* Kicker & Title */}
        <div className="flex items-center gap-2 mb-3">
          <span className="text-xs font-display font-bold uppercase tracking-[0.22em] text-[#1E40AF]">
            ABOUT THIS NEWSLETTER
          </span>
          <span className="text-[#B45309] text-xs">◆</span>
          <span className="text-[13px] font-serif uppercase tracking-wider text-[#44403C] font-semibold">
            LEXINGTON, KENTUCKY
          </span>
        </div>

        <h1 className="font-display font-black text-3xl sm:text-5xl text-[#1C1917] tracking-tight leading-[1.15] mb-5">
          From Corporate Life to Education — Written in Real Time
        </h1>

        <p className="font-serif italic text-lg sm:text-xl text-[#44403C] leading-relaxed pb-6 mb-8 border-b border-[#DDD5C7]">
          Rock The Western World is a reader-first newsletter and cultural broadsheet by Dan Billings.
        </p>

        {/* Editorial Letter */}
        <div className="prose-broadsheet">
          <p className="deco-dropcap">
            For years, this site has been my home on the open web for essays on politics, books, comics, music, and stage. Now it is stepping into a new chapter — both as a dedicated newsletter delivered straight to your inbox and as an honest field log of leaving corporate life behind to build a second act in education.
          </p>

          <p>
            Career transitions are usually narrated in hindsight, smoothed into neat LinkedIn milestones once the outcome is already safe. I want to write from inside the transition itself: the reasons for walking away, the mechanics of entering education, the books and mentors reshaping how I think about teaching and learning, and the moments of doubt and clarity along the way.
          </p>

          <p>
            None of the rest of the broadsheet is disappearing. Education does not live in a vacuum — it intersects directly with civic institutions, literature, art, and the stories we pass down. Every issue arrives as a complete, readable letter in your email inbox, with zero paywalls, zero algorithmic feeds, and zero obligation to perform on a rigid weekly content treadmill.
          </p>
        </div>

        {/* What Subscribers Receive */}
        <section className="my-10 grid grid-cols-1 sm:grid-cols-2 gap-4 font-serif">
          <div className="p-5 bg-[#F2ECE1] border border-[#DDD5C7]">
            <div className="flex items-center gap-2 text-xs font-display font-bold uppercase tracking-wider text-[#B45309] mb-2">
              <GraduationCap className="w-4 h-4 text-[#1E40AF]" />
              <span>The Room Where It Happens</span>
            </div>
            <p className="text-sm leading-relaxed text-[#3A352F]">
              Candid dispatches on pivoting from corporate work into education — training, pedagogy, classroom realities, and lessons learned in real time.
            </p>
          </div>

          <div className="p-5 bg-[#F2ECE1] border border-[#DDD5C7]">
            <div className="flex items-center gap-2 text-xs font-display font-bold uppercase tracking-wider text-[#B45309] mb-2">
              <Newspaper className="w-4 h-4 text-[#1E40AF]" />
              <span>The Commonwealth</span>
            </div>
            <p className="text-sm leading-relaxed text-[#3A352F]">
              Essays on public institutions, civic life, law, and the news stories that deserve slower, more deliberate reading.
            </p>
          </div>

          <div className="p-5 bg-[#F2ECE1] border border-[#DDD5C7]">
            <div className="flex items-center gap-2 text-xs font-display font-bold uppercase tracking-wider text-[#B45309] mb-2">
              <BookOpen className="w-4 h-4 text-[#1E40AF]" />
              <span>The Gallery &amp; Logbook</span>
            </div>
            <p className="text-sm leading-relaxed text-[#3A352F]">
              Longform reviews and reading notes across books, comics, theater, film, and recorded music — the cultural ledger that keeps the mind awake.
            </p>
          </div>

          <div className="p-5 bg-[#F2ECE1] border border-[#DDD5C7]">
            <div className="flex items-center gap-2 text-xs font-display font-bold uppercase tracking-wider text-[#B45309] mb-2">
              <Mail className="w-4 h-4 text-[#1E40AF]" />
              <span>Direct Conversation</span>
            </div>
            <p className="text-sm leading-relaxed text-[#3A352F]">
              Full issues land directly in your inbox. Hit <strong>Reply</strong> on any dispatch to write back — every note comes straight to me.
            </p>
          </div>
        </section>

        {/* Subscribe Card */}
        <DispatchSignup
          variant="inline"
          source="about"
          heading="Subscribe to Rock The Western World"
          description="Read every issue in full right in your inbox. Free to join, independent of social algorithms, and one-click unsubscribe anytime."
        />

        {/* Quick Links */}
        <div className="mt-8 pt-6 border-t border-[#DDD5C7] flex flex-wrap items-center justify-between gap-4 text-xs font-display font-bold uppercase tracking-wider">
          <Link href="/archive" className="text-[#1E40AF] hover:text-[#1C1917] transition-colors">
            Explore the Complete Issue Archive →
          </Link>
          <Link href="/feed.xml" className="text-[#44403C] hover:text-[#1E40AF] transition-colors">
            Prefer RSS? Subscribe via /feed.xml
          </Link>
        </div>
      </main>
    </div>
  );
}
