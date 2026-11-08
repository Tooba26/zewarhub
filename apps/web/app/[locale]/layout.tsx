import type { Metadata, Viewport } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { CardSpotlight } from '@/components/motion/effects';
import { MotionProvider } from '@/components/motion/motion';
import { directionOf } from '@/i18n/routing';
import { fontVariables } from '@/lib/fonts';
import { parseTheme, THEME_COOKIE } from '@/lib/theme';
import '../globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return {
    title: { default: t('title'), template: `%s | ${t('title')}` },
    description: t('description'),
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f8f4ec' },
    { media: '(prefers-color-scheme: dark)', color: '#171019' },
  ],
};

export default async function LocaleLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();

  // Reading the cookie also makes every page render per request, which the CSP nonce requires.
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  const t = await getTranslations('common');

  return (
    <html
      lang={locale}
      dir={directionOf(locale)}
      data-theme={theme === 'system' ? undefined : theme}
      className={fontVariables}
    >
      <head>
        {/* Without JavaScript the scroll reveals can never run, so their content must stay visible. */}
        <noscript>
          <style>{'[data-reveal]{opacity:1!important;transform:none!important}'}</style>
        </noscript>
      </head>
      <body>
        <a
          href="#content"
          className="bg-accent text-on-accent fixed start-2 top-2 z-50 -translate-y-24 rounded-[2px] px-4 py-2 focus:translate-y-0"
        >
          {t('skipToContent')}
        </a>
        <NextIntlClientProvider>
          <MotionProvider>{children}</MotionProvider>
          <CardSpotlight />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
