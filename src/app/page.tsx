import Masthead from '@/components/navigation/Masthead';
import BroadsheetFeed from '@/components/home/BroadsheetFeed';
import { getPublishedEntries } from '@/lib/entries';
import Link from 'next/link';
import { Suspense } from 'react';

export default async function HomePage() {
  const allEntries = await getPublishedEntries();

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#242120] flex flex-col selection:bg-[#1E40AF] selection:text-white">
      <Masthead />
      <Suspense fallback={null}>
        <BroadsheetFeed initialEntries={allEntries} />
      </Suspense>
      {/* Footer */}
      <footer className="w-full bg-[#FAF8F5] border-t-2 border-[#1C1917] mt-16 py-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 lg:px-12 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs font-serif text-[#44403C]">
          <div>
            <span className="font-display font-bold uppercase tracking-wider text-[#1C1917]">
              Rock The Western World
            </span>{' '}
            — A newsletter &amp; broadsheet on education, culture, and records by Dan Billings.
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs font-display uppercase tracking-wider font-semibold">
            <Link href="/archive" className="hover:text-[#1E40AF] transition-colors">
              Archive
            </Link>
            <Link href="/about" className="hover:text-[#1E40AF] transition-colors">
              About
            </Link>
            <Link href="/feed.xml" className="hover:text-[#1E40AF] transition-colors">
              RSS
            </Link>
            <Link href="/journal" className="hover:text-[#1E40AF] transition-colors">
              Studio Login
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
