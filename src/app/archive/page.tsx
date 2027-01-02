import type { Metadata } from 'next';
import Link from 'next/link';
import Masthead from '@/components/navigation/Masthead';
import ArchiveIndex from '@/components/archive/ArchiveIndex';
import DispatchSignup from '@/components/home/DispatchSignup';
import { getPublishedEntries } from '@/lib/entries';
import { ArrowLeft } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Issue Archive | Rock The Western World',
  description:
    'Browse every published issue, The Room Where It Happens dispatch, cultural essay, and review from Rock The Western World.',
  alternates: {
    canonical: '/archive/',
  },
};

export default async function ArchivePage() {
  const entries = await getPublishedEntries();

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#242120] flex flex-col selection:bg-[#1E40AF] selection:text-white">
      <Masthead />

      <main className="w-full max-w-4xl mx-auto px-4 sm:px-8 py-10 sm:py-14 flex-1">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-display font-bold uppercase tracking-[0.2em] text-[#44403C] hover:text-[#1E40AF] transition-colors mb-8 group"
        >
          <ArrowLeft className="w-3.5 h-3.5 group-hover:-translate-x-0.5 transition-transform" />
          <span>Return to Front Page</span>
        </Link>

        <div className="pb-6 mb-8 border-b-2 border-[#1C1917]">
          <div className="text-xs font-display font-bold uppercase tracking-[0.22em] text-[#B45309] mb-2">
            ◆ COMPLETE CHRONOLOGICAL INDEX ◆
          </div>
          <h1 className="font-display font-black text-3xl sm:text-5xl text-[#1C1917] tracking-tight mb-2">
            The Issue Archive
          </h1>
          <p className="font-serif italic text-base text-[#44403C]">
            Every newsletter issue, The Room Where It Happens dispatch, review, and broadsheet essay — searchable and open to all.
          </p>
        </div>

        <ArchiveIndex initialEntries={entries} />

        <DispatchSignup
          variant="inline"
          source="archive"
          heading="Never Miss a New Issue"
          description="Subscribe to receive full issues directly in your inbox as they are published."
        />
      </main>
    </div>
  );
}
