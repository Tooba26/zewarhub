import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { SmoothScroll } from '@/components/motion/motion';
import { PublicNav } from '@/components/shell/public-nav';
import { SiteFooter, SiteHeader } from '@/components/shell/site';
import { parseTheme, THEME_COOKIE } from '@/lib/theme';

export default async function PublicLayout({ children }: { children: ReactNode }) {
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <>
      <SmoothScroll />
      <SiteHeader theme={theme}>
        <PublicNav />
      </SiteHeader>
      {children}
      <SiteFooter />
    </>
  );
}
