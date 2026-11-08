'use client';

import {
  BarChart3,
  ClipboardCheck,
  LayoutDashboard,
  Menu,
  Package,
  Receipt,
  ShieldCheck,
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

const ICONS = {
  overview: LayoutDashboard,
  products: Package,
  orders: Receipt,
  reports: BarChart3,
  application: ClipboardCheck,
  security: ShieldCheck,
} satisfies Record<string, LucideIcon>;

export type NavIcon = keyof typeof ICONS;

export interface NavItem {
  label: string;
  href: string;
  icon: NavIcon;
}

function NavList({
  items,
  home,
  onNavigate,
}: {
  items: NavItem[];
  home: string;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  return (
    <ul className="flex flex-col gap-1 p-3">
      {items.map(({ label, href, icon }) => {
        const Icon = ICONS[icon];
        // Nested pages keep their section marked, so people can always see where they are.
        const active = href === home ? pathname === home : pathname.startsWith(href);
        return (
          <li key={href}>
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
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function DashboardShell({
  theme,
  title,
  navLabel,
  items,
  home,
  actions,
  children,
}: {
  theme: Theme;
  title: string;
  navLabel: string;
  items: NavItem[];
  home: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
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
        <nav aria-label={navLabel}>
          <NavList items={items} home={home} />
        </nav>
      </aside>

      <dialog ref={drawer} className="drawer" aria-label={navLabel}>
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
        <nav aria-label={navLabel}>
          <NavList items={items} home={home} onNavigate={close} />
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
              <span className="truncate font-medium">{title}</span>
            </div>
            <div className="flex items-center gap-1">
              <LanguageSwitcher />
              <ThemeSwitcher initial={theme} />
              {actions}
            </div>
          </div>
        </ScrollHeader>
        {children}
      </div>
    </div>
  );
}
