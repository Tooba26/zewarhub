import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { DashboardShell } from '@/components/shell/dashboard-shell';
import { parseTheme, THEME_COOKIE } from '@/lib/theme';

function SampleBanner() {
  const t = useTranslations('dashboard');
  return (
    <p className="bg-warning-soft text-warning t-small flex items-center gap-2 rounded-lg px-3 py-2">
      <TriangleAlert aria-hidden className="size-4 shrink-0" />
      {t('sampleBanner')}
    </p>
  );
}

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const jar = await cookies();
  return (
    <DashboardShell theme={parseTheme(jar.get(THEME_COOKIE)?.value)}>
      <main id="content" className="flex flex-1 flex-col gap-6 p-4 sm:p-6">
        <SampleBanner />
        {children}
      </main>
    </DashboardShell>
  );
}
