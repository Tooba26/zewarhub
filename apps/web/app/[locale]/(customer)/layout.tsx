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
 * The customer's own area. Like the seller area, this check only decides what to render; the API
 * refuses every request without a valid session, and only ever returns the caller's own records.
 */
export default async function CustomerLayout({ children }: { children: ReactNode }) {
  const [user, locale, jar, t, requestHeaders] = await Promise.all([
    getCurrentUser(),
    getLocale(),
    cookies(),
    getTranslations('account'),
    headers(),
  ]);
  if (!user) {
    const here = requestHeaders.get('x-zewar-path') ?? `/${locale}/account`;
    redirect({ href: `/sign-in?next=${encodeURIComponent(here)}`, locale });
    return null;
  }

  const items: NavItem[] = [
    { label: t('navOverview'), href: '/account', icon: 'account' },
    { label: t('navCart'), href: '/account/cart', icon: 'cart' },
    { label: t('navWishlist'), href: '/account/wishlist', icon: 'wishlist' },
    { label: t('navLooks'), href: '/account/looks', icon: 'looks' },
    { label: t('navAddresses'), href: '/account/addresses', icon: 'addresses' },
    { label: t('navSecurity'), href: '/account/security', icon: 'security' },
    { label: t('navPrivacy'), href: '/account/privacy', icon: 'privacy' },
    ...(user.hasStores || user.platformRole !== 'NONE'
      ? [{ label: t('navSeller'), href: '/seller', icon: 'store' as const }]
      : []),
  ];

  return (
    <DashboardShell
      theme={parseTheme(jar.get(THEME_COOKIE)?.value)}
      initialCollapsed={isSidebarCollapsed(jar.get(SIDEBAR_COOKIE)?.value)}
      title={user.name}
      navLabel={t('nav')}
      items={items}
      home="/account"
      actions={<SignOutButton />}
    >
      <main id="content" className="flex flex-1 flex-col gap-6 p-4 sm:p-6">
        {children}
      </main>
    </DashboardShell>
  );
}
