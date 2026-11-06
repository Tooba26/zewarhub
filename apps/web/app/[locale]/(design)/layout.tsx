import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { isDesignGalleryEnabled } from '@/lib/design-gallery';

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function DesignLayout({ children }: { children: ReactNode }) {
  if (!isDesignGalleryEnabled(process.env)) notFound();
  return children;
}
