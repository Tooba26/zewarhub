import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Rosette } from '@/components/brand/brand';
import { SiteHeader } from '@/components/shell/site';
import type { Portal } from '@/lib/portal';
import type { Theme } from '@/lib/theme';

function Aside({ portal }: { portal: Portal }) {
  const t = useTranslations('auth');
  const seller = portal === 'seller';
  return (
    <aside className="hero hidden flex-col justify-between gap-8 p-10 lg:flex">
      <div>
        <p className="t-title">{seller ? t('sellerAsideTitle') : t('asideTitle')}</p>
        <p className="mt-3 max-w-sm text-[#cfe0d8]">
          {seller ? t('sellerAsideBody') : t('asideBody')}
        </p>
      </div>
      <Rosette className="mx-auto w-full max-w-xs" />
    </aside>
  );
}

/** The frame around sign-in pages, with a side panel for customers or for sellers. */
export function AuthShell({
  portal,
  theme,
  children,
}: {
  portal: Portal;
  theme: Theme;
  children: ReactNode;
}) {
  return (
    <>
      <SiteHeader theme={theme} />
      <main id="content" className="grid flex-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Aside portal={portal} />
        <div className="mx-auto flex w-full max-w-lg flex-col justify-center gap-6 px-4 py-10 sm:px-8">
          {children}
        </div>
      </main>
    </>
  );
}
