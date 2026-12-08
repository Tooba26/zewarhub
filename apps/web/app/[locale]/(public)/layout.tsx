import type { ReactNode } from 'react';
import { SmoothScroll } from '@/components/motion/motion';
import { PublicNav } from '@/components/shell/public-nav';
import { SiteFooter, SiteHeader } from '@/components/shell/site';

export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SmoothScroll />
      <SiteHeader>
        <PublicNav />
      </SiteHeader>
      {children}
      <SiteFooter />
    </>
  );
}
