import { useTranslations } from 'next-intl';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { SmoothScroll } from '@/components/motion/motion';
import { SiteFooter, SiteHeader } from '@/components/shell/site';
import { parseTheme, THEME_COOKIE } from '@/lib/theme';

function PublicNav() {
  const t = useTranslations('public');
  const common = useTranslations('common');
  return (
    <nav aria-label={common('primaryNav')} className="hidden items-center gap-5 md:flex">
      <a href="#stores" className="control-text no-underline hover:underline">
        {t('navStores')}
      </a>
      <a href="#review" className="control-text no-underline hover:underline">
        {t('navReview')}
      </a>
    </nav>
  );
}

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
