import { useTranslations } from 'next-intl';
import { Hallmark } from '@/components/brand/brand';
import { Link } from '@/i18n/navigation';
import { LanguageSwitcher, ThemeSwitcher } from './switchers';
import type { Theme } from '@/lib/theme';
import type { ReactNode } from 'react';

export function Wordmark() {
  const t = useTranslations('brand');
  return (
    <Link href="/" className="flex items-center gap-2.5 no-underline">
      <Hallmark />
      <span className="t-heading">{t('name')}</span>
    </Link>
  );
}

export function SiteHeader({ theme, children }: { theme: Theme; children?: ReactNode }) {
  return (
    <header className="border-rule bg-canvas/95 sticky top-0 z-40 border-b backdrop-blur-sm">
      <div className="mx-auto flex min-h-16 w-full max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-1 sm:px-6">
        <Wordmark />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {children}
          <div className="flex items-center gap-1">
            <LanguageSwitcher />
            <ThemeSwitcher initial={theme} />
          </div>
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  const t = useTranslations('public');
  return (
    <footer className="border-rule mt-auto border-t">
      <div className="t-small text-muted mx-auto flex w-full max-w-6xl flex-wrap justify-between gap-2 px-4 py-6 sm:px-6">
        <p>{t('footerRights')}</p>
        <p>{t('footerNote')}</p>
      </div>
    </footer>
  );
}
