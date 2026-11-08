'use client';

import {
  BarChart3,
  ClipboardCheck,
  LayoutDashboard,
  Menu,
  Package,
  Receipt,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, type ReactNode } from 'react';
import { Hallmark } from '@/components/brand/brand';
import { Link, usePathname } from '@/i18n/navigation';
import { cn } from '@/lib/cn';
import type { Theme } from '@/lib/theme';
import { ScrollHeader } from './scroll-header';
import { LanguageSwitcher, ThemeSwitcher } from './switchers';

const BASE = '/design/dashboard';

const items = [
  { key: 'navOverview', href: BASE, icon: LayoutDashboard },
  { key: 'navProducts', href: `${BASE}/products`, icon: Package },
  { key: 'navOrders', href: `${BASE}/orders`, icon: Receipt },
  { key: 'navReports', href: `${BASE}/reports`, icon: BarChart3 },
  { key: 'navApplication', href: `${BASE}/application`, icon: ClipboardCheck },
] as const satisfies readonly { key: string; href: string; icon: LucideIcon }[];

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const t = useTranslations('dashboard');
  const pathname = usePathname();
  return (
    <ul className="flex flex-col gap-1 p-3">
      {items.map(({ key, href, icon: Icon }) => {
        // Product details keep "Products" marked, so people can always see where they are.
        const active = href === BASE ? pathname === BASE : pathname.startsWith(href);
        return (
          <li key={key}>
            <Link
              href={href}
              {...(onNavigate ? { onClick: onNavigate } : {})}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'hl flex min-h-11 items-center gap-3 px-3 py-1',
                active ? 'text-ink font-semibold' : 'text-muted hover:text-ink',
              )}
            >
              <Icon aria-hidden className="size-4.5 shrink-0" />
              {t(key)}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function DashboardShell({ theme, children }: { theme: Theme; children: ReactNode }) {
  const t = useTranslations('dashboard');
  const common = useTranslations('common');
  const brand = useTranslations('brand');
  const drawer = useRef<HTMLDialogElement>(null);
  const close = () => drawer.current?.close();

  return (
    <div className="flex min-h-dvh flex-1">
      <aside className="border-rule bg-surface sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-e lg:flex">
        <Link href="/" className="border-rule flex min-h-16 items-center gap-2.5 border-b px-4">
          <Hallmark />
          <span className="t-heading">{brand('name')}</span>
        </Link>
        <nav aria-label={t('nav')}>
          <NavList />
        </nav>
      </aside>

      <dialog ref={drawer} className="drawer" aria-label={t('nav')}>
        <div className="border-rule flex min-h-16 items-center justify-between gap-2.5 border-b ps-4 pe-2">
          <span className="t-heading">{brand('name')}</span>
          <button
            type="button"
            aria-label={common('closeMenu')}
            onClick={close}
            className="hl flex size-11 items-center justify-center"
          >
            <X aria-hidden className="size-5" />
          </button>
        </div>
        <nav aria-label={t('nav')}>
          <NavList onNavigate={close} />
        </nav>
      </dialog>

      <div className="flex min-w-0 flex-1 flex-col">
        <ScrollHeader>
          <div className="flex min-h-16 items-center justify-between gap-2 px-2 sm:px-6">
            <div className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                aria-label={common('openMenu')}
                onClick={() => drawer.current?.showModal()}
                className="hl flex size-11 shrink-0 items-center justify-center lg:hidden"
              >
                <Menu aria-hidden className="size-5" />
              </button>
              <span className="truncate font-medium">{t('storeName')}</span>
            </div>
            <div className="flex items-center gap-1">
              <LanguageSwitcher />
              <ThemeSwitcher initial={theme} />
            </div>
          </div>
        </ScrollHeader>
        {children}
      </div>
    </div>
  );
}
