import type { Metadata } from 'next';
import Script from 'next/script';
import { GoogleAnalytics } from '@next/third-parties/google';
import './globals.css';

const SITE_DESCRIPTION =
  'Independent newsletter & broadsheet by Dan Billings. Featuring The Room Where It Happens: essays on leaving corporate life, teaching, culture, and AI.';

export const metadata: Metadata = {
  metadataBase: new URL('https://rockthewesternworld.com'),
  title: "Rock The Western World | It's Either Sadness or Euphoria",
  description: SITE_DESCRIPTION,
  alternates: {
    canonical: '/',
    types: {
      'application/rss+xml': '/feed.xml',
    },
  },
  icons: {
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/favicon.ico' },
    ],
    apple: '/favicon.svg',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const gaId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || 'G-1SHX13PF3Y';
  const umamiWebsiteId = process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID;
  const umamiScriptUrl = process.env.NEXT_PUBLIC_UMAMI_SCRIPT_URL || 'https://cloud.umami.is/script.js';
  const umamiDomains = process.env.NEXT_PUBLIC_UMAMI_DOMAINS || 'rockthewesternworld.com';

  const currentYear = new Date().getFullYear();

  const rootJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Periodical',
    name: 'Rock The Western World',
    alternateName: "It's Either Sadness or Euphoria",
    url: 'https://rockthewesternworld.com',
    description: SITE_DESCRIPTION,
    inLanguage: 'en-US',
    publisher: {
      '@type': 'Organization',
      name: 'Rock The Western World',
      url: 'https://rockthewesternworld.com',
      logo: {
        '@type': 'ImageObject',
        url: 'https://rockthewesternworld.com/favicon.svg',
        contentUrl: 'https://rockthewesternworld.com/favicon.svg',
        license: 'https://rockthewesternworld.com/copyright',
        acquireLicensePage: 'https://rockthewesternworld.com/copyright',
        copyrightNotice: `© ${currentYear} Dan Billings. All rights reserved.`,
      },
    },
    author: {
      '@type': 'Person',
      name: 'Dan Billings',
      url: 'https://rockthewesternworld.com',
    },
  };

  return (
    <html lang="en" className="h-full">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Bangers&family=Cinzel:wght@500;600;700;800;900&family=Comic+Neue:ital,wght@0,700;1,700&family=Plus+Jakarta+Sans:wght@500;600;700;800;900&family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,600;0,8..60,700;1,8..60,400&family=Space+Grotesk:wght@600;700;800&display=swap"
        />
      </head>
      <body className="min-h-full flex flex-col font-serif bg-[#FAF8F5] text-[#242120] antialiased [text-rendering:optimizeLegibility]">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(rootJsonLd) }}
        />
        {children}
        {umamiWebsiteId ? (
          <Script
            src={umamiScriptUrl}
            data-website-id={umamiWebsiteId}
            data-domains={umamiDomains}
            data-auto-track="true"
            strategy="afterInteractive"
          />
        ) : null}
        {gaId ? <GoogleAnalytics gaId={gaId} /> : null}
      </body>
    </html>
  );
}
