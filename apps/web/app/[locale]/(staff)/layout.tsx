import { ShieldAlert } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { cookies, headers } from 'next/headers';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { SignOutButton } from '@/components/auth/sign-out-button';
import { DashboardShell, type NavItem } from '@/components/shell/dashboard-shell';
import { LinkButton } from '@/components/ui/button';
import { Case, GemChip } from '@/components/ui/content';
import { redirect } from '@/i18n/navigation';
import { getCurrentUser } from '@/lib/session';
import { isSidebarCollapsed, SIDEBAR_COOKIE } from '@/lib/sidebar';
import { parseTheme, THEME_COOKIE } from '@/lib/theme';

/**
 * Platform staff only. Everyone else gets the same page as for a missing address, as the API does.
 * This check only decides what to render: every staff route on the API checks the role itself.
 */
export default async function StaffLayout({ children }: { children: ReactNode }) {
  const [user, locale, jar, t, requestHeaders] = await Promise.all([
    getCurrentUser(),
    getLocale(),
    cookies(),
    getTranslations('admin'),
    headers(),
  ]);
  if (!user) {
    const here = requestHeaders.get('x-zewar-path') ?? `/${locale}/admin/review`;
    redirect({ href: `/sell/sign-in?next=${encodeURIComponent(here)}`, locale });
    return null;
  }
  if (user.platformRole === 'NONE') notFound();

  const items: NavItem[] = [
    { label: t('navQueue'), href: '/admin/review', icon: 'queue' },
    { label: t('navReports'), href: '/admin/reports', icon: 'flags' },
    { label: t('navAppeals'), href: '/admin/appeals', icon: 'appeals' },
    { label: t('navDisputes'), href: '/admin/disputes', icon: 'disputes' },
    { label: t('navCertificates'), href: '/admin/verifications', icon: 'certificates' },
    { label: t('navRates'), href: '/admin/rates', icon: 'rates' },
    { label: t('navSeller'), href: '/seller', icon: 'overview' },
  ];

  return (
    <DashboardShell
      theme={parseTheme(jar.get(THEME_COOKIE)?.value)}
      initialCollapsed={isSidebarCollapsed(jar.get(SIDEBAR_COOKIE)?.value)}
      title={t('shellTitle', { name: user.name })}
      navLabel={t('nav')}
      items={items}
      home="/admin/review"
      actions={<SignOutButton />}
    >
      <main id="content" className="flex flex-1 flex-col gap-6 p-4 sm:p-6">
        {user.twoFactorEnabled ? (
          children
        ) : (
          // The API refuses staff tools without two-step verification; say so plainly here.
          <Case gem="ruby" className="flex max-w-2xl flex-col items-start gap-3">
            <GemChip icon={ShieldAlert} />
            <h1 className="t-title">{t('needsTwoFactorTitle')}</h1>
            <p className="text-muted">{t('needsTwoFactorBody')}</p>
            <LinkButton href="/seller/security">{t('needsTwoFactorAction')}</LinkButton>
          </Case>
        )}
      </main>
    </DashboardShell>
  );
}
