import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Hallmark } from '@/components/brand/brand';
import { Link } from '@/i18n/navigation';
import type { Theme } from '@/lib/theme';
import { ScrollHeader } from './scroll-header';
import { LanguageSwitcher, ThemeSwitcher } from './switchers';

export function Wordmark() {
  const t = useTranslations('brand');
  return (
    <Link href="/" className="hl flex items-center gap-2.5 px-2 py-0.5">
      <Hallmark />
      <span className="t-heading">{t('name')}</span>
    </Link>
  );
}

export function SiteHeader({ theme, children }: { theme?: Theme; children?: ReactNode }) {
  return (
    <ScrollHeader>
      <div className="mx-auto flex min-h-18 w-full max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2 sm:px-5">
        <Wordmark />
        {/* A page with its own menu lays out the whole bar; the rest get the two switchers. */}
        {children ?? (
          <div className="flex items-center gap-1">
            <LanguageSwitcher />
            <ThemeSwitcher initial={theme ?? 'system'} />
          </div>
        )}
      </div>
    </ScrollHeader>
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
