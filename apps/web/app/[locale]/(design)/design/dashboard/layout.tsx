import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { DashboardShell, type NavItem } from '@/components/shell/dashboard-shell';
import { isSidebarCollapsed, SIDEBAR_COOKIE } from '@/lib/sidebar';
import { parseTheme, THEME_COOKIE } from '@/lib/theme';

const BASE = '/design/dashboard';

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
  const [jar, t] = await Promise.all([cookies(), getTranslations('dashboard')]);
  const items: NavItem[] = [
    { label: t('navOverview'), href: BASE, icon: 'overview' },
    { label: t('navProducts'), href: `${BASE}/products`, icon: 'products' },
    { label: t('navOrders'), href: `${BASE}/orders`, icon: 'orders' },
    { label: t('navReports'), href: `${BASE}/reports`, icon: 'reports' },
    { label: t('navApplication'), href: `${BASE}/application`, icon: 'application' },
  ];
  return (
    <DashboardShell
      theme={parseTheme(jar.get(THEME_COOKIE)?.value)}
      initialCollapsed={isSidebarCollapsed(jar.get(SIDEBAR_COOKIE)?.value)}
      title={t('storeName')}
      navLabel={t('nav')}
      items={items}
      home={BASE}
    >
      <main id="content" className="flex flex-1 flex-col gap-6 p-4 sm:p-6">
        <SampleBanner />
        {children}
      </main>
    </DashboardShell>
  );
}
