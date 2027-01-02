import type { Metadata } from 'next';
import Link from 'next/link';
import Masthead from '@/components/navigation/Masthead';

export const metadata: Metadata = {
  title: 'Copyright & Image Licensing | Rock The Western World',
  description:
    'Copyright notice, editorial fair-use policy, and image licensing information for Rock The Western World by Dan Billings.',
  alternates: {
    canonical: '/copyright/',
  },
};

export default function CopyrightPage() {
  const currentYear = new Date().getFullYear();

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#242120] flex flex-col">
      <Masthead />

      <main className="flex-1 max-w-3xl mx-auto w-full px-4 sm:px-8 py-12 space-y-8 font-serif">
        <header className="border-b-2 border-[#1C1917] pb-5 space-y-2">
          <div className="text-xs font-display font-bold uppercase tracking-[0.22em] text-[#B45309]">
            Colophon &amp; Rights
          </div>
          <h1 className="font-display font-bold text-3xl sm:text-4xl text-[#1C1917] tracking-tight">
            Copyright &amp; Image Licensing
          </h1>
          <p className="text-sm text-[#66615C]">
            © {currentYear} Dan Billings. All rights reserved.
          </p>
        </header>

        <section className="space-y-4 text-base leading-relaxed text-[#242120]">
          <h2 className="font-display font-bold text-xl text-[#1C1917]">
            Original Writing &amp; Photography
          </h2>
          <p>
            Unless otherwise noted, all essays, newsletter dispatches, commentary, and original
            photographs published on <strong>Rock The Western World</strong>{' '}
            (<code>rockthewesternworld.com</code>) are © {currentYear} Dan Billings. All rights
            reserved. Brief quotations with attribution and a link back to the original article are
            welcome.
          </p>
        </section>

        <section className="space-y-4 text-base leading-relaxed text-[#242120]">
          <h2 className="font-display font-bold text-xl text-[#1C1917]">
            Third-Party, Creative Commons &amp; Editorial Fair Use Images
          </h2>
          <p>
            Selected articles include archival artwork, Creative Commons photography, or promotional
            media (such as book, album, and comic covers) used for criticism, commentary, and review
            under U.S. fair use principles or their respective Creative Commons / public-domain
            licenses. Attribution, creator credits, and source links are displayed alongside those
            images whenever available.
          </p>
          <p>
            If you are a rights holder and have a question about attribution, licensing, or removal
            of any image on this site, please contact Dan Billings via the{' '}
            <Link href="/about" className="text-[#1E40AF] underline hover:text-[#B45309]">
              About page
            </Link>{' '}
            and we will address it promptly.
          </p>
        </section>

        <div className="pt-4 border-t border-[#DDD5C7]">
          <Link
            href="/"
            className="text-xs font-display font-bold uppercase tracking-wider text-[#1E40AF] hover:text-[#B45309] transition-colors"
          >
            ← Return to Rock The Western World
          </Link>
        </div>
      </main>
    </div>
  );
}
