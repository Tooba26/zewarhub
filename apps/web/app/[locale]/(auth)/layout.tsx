import { useTranslations } from 'next-intl';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { Rosette } from '@/components/brand/brand';
import { SiteHeader } from '@/components/shell/site';
import { parseTheme, THEME_COOKIE } from '@/lib/theme';

function Aside() {
  const t = useTranslations('auth');
  return (
    <aside className="hero hidden flex-col justify-between gap-8 p-10 lg:flex">
      <div>
        <p className="t-title">{t('asideTitle')}</p>
        <p className="mt-3 max-w-sm text-[#cfe0d8]">{t('asideBody')}</p>
      </div>
      <Rosette className="mx-auto w-full max-w-xs" />
    </aside>
  );
}

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const jar = await cookies();
  return (
    <>
      <SiteHeader theme={parseTheme(jar.get(THEME_COOKIE)?.value)} />
      <main id="content" className="grid flex-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Aside />
        <div className="mx-auto flex w-full max-w-lg flex-col justify-center gap-6 px-4 py-10 sm:px-8">
          {children}
        </div>
      </main>
    </>
  );
}
