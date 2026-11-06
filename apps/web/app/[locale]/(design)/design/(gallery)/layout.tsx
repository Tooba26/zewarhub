import { getTranslations } from 'next-intl/server';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { SiteFooter, SiteHeader } from '@/components/shell/site';
import { parseTheme, THEME_COOKIE } from '@/lib/theme';
import { GalleryNav } from './gallery-nav';

export default async function GalleryLayout({ children }: { children: ReactNode }) {
  const [t, jar] = await Promise.all([getTranslations('gallery'), cookies()]);
  return (
    <>
      <SiteHeader theme={parseTheme(jar.get(THEME_COOKIE)?.value)} />
      <main id="content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        <p className="eyebrow">{t('eyebrow')}</p>
        <div className="border-rule mt-2 mb-8 border-b pb-3">
          <GalleryNav />
        </div>
        {children}
      </main>
      <SiteFooter />
    </>
  );
}
