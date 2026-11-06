'use client';

import {
  BarChart3,
  ClipboardCheck,
  LayoutDashboard,
  Menu,
  Package,
  Receipt,
  Settings,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import type { Theme } from '@/lib/theme';
import { Hallmark } from '@/components/brand/brand';
import { LanguageSwitcher, ThemeSwitcher } from './switchers';

const items: {
  key:
    'navOverview' | 'navProducts' | 'navOrders' | 'navAnalytics' | 'navApplication' | 'navSettings';
  icon: LucideIcon;
}[] = [
  { key: 'navOverview', icon: LayoutDashboard },
  { key: 'navProducts', icon: Package },
  { key: 'navOrders', icon: Receipt },
  { key: 'navAnalytics', icon: BarChart3 },
  { key: 'navApplication', icon: ClipboardCheck },
  { key: 'navSettings', icon: Settings },
];

function NavList() {
  const t = useTranslations('dashboard');
  return (
    <ul className="flex flex-col gap-0.5 p-3">
      {items.map(({ key, icon: Icon }) => (
        <li key={key}>
          {/* These pages arrive in later milestones. Only the current page is a working item. */}
          <span
            aria-current={key === 'navOverview' ? 'page' : undefined}
            className={cn(
              'flex min-h-11 items-center gap-3 rounded-[2px] border-s-2 px-3 py-1',
              key === 'navOverview'
                ? 'border-gold bg-sunken text-ink font-semibold'
                : 'text-muted border-transparent',
            )}
          >
            <Icon aria-hidden className="size-4.5 shrink-0" />
            {t(key)}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function DashboardShell({ theme, children }: { theme: Theme; children: ReactNode }) {
  const t = useTranslations('dashboard');
  const common = useTranslations('common');
  const brand = useTranslations('brand');
  const drawer = useRef<HTMLDialogElement>(null);

  return (
    <div className="flex min-h-dvh flex-1">
      <aside className="border-rule bg-surface sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-e lg:flex">
        <div className="border-rule flex min-h-16 items-center gap-2.5 border-b px-4">
          <Hallmark />
          <span className="t-heading">{brand('name')}</span>
        </div>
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
            onClick={() => drawer.current?.close()}
            className="hover:bg-sunken flex size-11 items-center justify-center rounded-[2px]"
          >
            <X aria-hidden className="size-5" />
          </button>
        </div>
        <nav aria-label={t('nav')}>
          <NavList />
        </nav>
      </dialog>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="border-rule bg-canvas sticky top-0 z-30 flex min-h-16 items-center justify-between gap-2 border-b px-2 sm:px-6">
          <div className="flex min-w-0 items-center gap-1">
            <button
              type="button"
              aria-label={common('openMenu')}
              onClick={() => drawer.current?.showModal()}
              className="hover:bg-sunken flex size-11 shrink-0 items-center justify-center rounded-[2px] lg:hidden"
            >
              <Menu aria-hidden className="size-5" />
            </button>
            <span className="truncate font-medium">{t('storeName')}</span>
          </div>
          <div className="flex items-center gap-1">
            <LanguageSwitcher />
            <ThemeSwitcher initial={theme} />
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}
