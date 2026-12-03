import { getLocale, getTranslations } from 'next-intl/server';
import { cookies, headers } from 'next/headers';
import type { ReactNode } from 'react';
import { SignOutButton } from '@/components/auth/sign-out-button';
import { DashboardShell, type NavItem } from '@/components/shell/dashboard-shell';
import { redirect } from '@/i18n/navigation';
import { getCurrentUser } from '@/lib/session';
import { isSidebarCollapsed, SIDEBAR_COOKIE } from '@/lib/sidebar';
import { parseTheme, THEME_COOKIE } from '@/lib/theme';

/**
 * Signed-in area. This check only decides what to render; the API refuses every request without a
 * valid session on its own.
 */
export default async function SellerLayout({ children }: { children: ReactNode }) {
  const [user, locale, jar, t, requestHeaders] = await Promise.all([
    getCurrentUser(),
    getLocale(),
    cookies(),
    getTranslations('seller'),
    headers(),
  ]);
  if (!user) {
    const here = requestHeaders.get('x-zewar-path') ?? `/${locale}/seller`;
    redirect({ href: `/sign-in?next=${encodeURIComponent(here)}`, locale });
    return null;
  }

  const items: NavItem[] = [
    { label: t('navOverview'), href: '/seller', icon: 'overview' },
    { label: t('navSecurity'), href: '/seller/security', icon: 'security' },
    { label: t('navAccount'), href: '/account', icon: 'account' },
    // Staff reach the review tools from here too. The API checks the role on every request.
    ...(user.platformRole === 'NONE'
      ? []
      : [{ label: t('navStaff'), href: '/admin/review', icon: 'queue' as const }]),
  ];

  return (
    <DashboardShell
      theme={parseTheme(jar.get(THEME_COOKIE)?.value)}
      initialCollapsed={isSidebarCollapsed(jar.get(SIDEBAR_COOKIE)?.value)}
      title={user.name}
      navLabel={t('nav')}
      items={items}
      home="/seller"
      actions={<SignOutButton />}
    >
      <main id="content" className="flex flex-1 flex-col gap-6 p-4 sm:p-6">
        {children}
      </main>
    </DashboardShell>
  );
}
