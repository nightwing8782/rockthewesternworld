import type { Metadata } from 'next';
import React from 'react';

export const metadata: Metadata = {
  title: 'The Trophy Room | Rock The Western World',
  robots: {
    index: false,
    follow: false,
  },
};

export default function TrophyRoomLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Bangers&family=Comic+Neue:ital,wght@0,700;1,700&family=Plus+Jakarta+Sans:wght@500;600;700;800;900&family=Space+Grotesk:wght@600;700;800&display=swap"
      />
      {children}
    </>
  );
}
