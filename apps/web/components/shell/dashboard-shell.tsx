'use client';

import {
  BarChart3,
  ChevronsLeft,
  ClipboardCheck,
  Flag,
  Inbox,
  LayoutDashboard,
  Menu,
  Package,
  Receipt,
  Scale,
  ShieldCheck,
  Sparkles,
  X,
  type LucideIcon,
  BadgeCheck,
  Coins,
  FileLock2,
  Heart,
  MapPin,
  Shirt,
  ShoppingBag,
  Store,
  UserRound,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState, type ReactNode } from 'react';
import { Hallmark } from '@/components/brand/brand';
import { Link, usePathname } from '@/i18n/navigation';
import { cn } from '@/lib/cn';
import { SIDEBAR_COOKIE } from '@/lib/sidebar';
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
  queue: Inbox,
  flags: Flag,
  appeals: Scale,
  disputes: Sparkles,
  rates: Coins,
  certificates: BadgeCheck,
  account: UserRound,
  addresses: MapPin,
  wishlist: Heart,
  looks: Shirt,
  privacy: FileLock2,
  store: Store,
  cart: ShoppingBag,
} satisfies Record<string, LucideIcon>;

export type NavIcon = keyof typeof ICONS;

export interface NavItem {
  label: string;
  href: string;
  icon: NavIcon;
}

const ONE_YEAR = 60 * 60 * 24 * 365;

function rememberSidebar(collapsed: boolean) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${SIDEBAR_COOKIE}=${collapsed ? 'collapsed' : 'expanded'}; Path=/; Max-Age=${String(ONE_YEAR)}; SameSite=Lax${secure}`;
}

function NavList({
  items,
  home,
  collapsed = false,
  onNavigate,
}: {
  items: NavItem[];
  home: string;
  collapsed?: boolean;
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
                'hl nav-item group relative flex min-h-11 items-center gap-3 py-1',
                collapsed ? 'justify-center px-0' : 'px-3',
                active ? 'text-ink font-semibold' : 'text-muted hover:text-ink',
              )}
            >
              <Icon aria-hidden className="size-5 shrink-0" />
              {/* Collapsed, the name stays available to screen readers and appears as a tip. */}
              <span className={collapsed ? 'sr-only' : undefined}>{label}</span>
              {collapsed ? (
                <span aria-hidden className="rail-tip">
                  {label}
                </span>
              ) : null}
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
  initialCollapsed = false,
  children,
}: {
  theme: Theme;
  title: string;
  navLabel: string;
  items: NavItem[];
  home: string;
  actions?: ReactNode;
  initialCollapsed?: boolean;
  children: ReactNode;
}) {
  const common = useTranslations('common');
  const brand = useTranslations('brand');
  const drawer = useRef<HTMLDialogElement>(null);
  const navId = useId();
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const close = () => drawer.current?.close();

  function toggle() {
    setCollapsed((current) => {
      rememberSidebar(!current);
      return !current;
    });
  }

  return (
    <div className="flex min-h-dvh flex-1">
      <aside
        data-collapsed={collapsed ? '' : undefined}
        className={cn(
          'glass sticky top-0 z-30 hidden h-dvh shrink-0 flex-col rounded-e-[1.75rem] border-y-0 border-s-0 transition-[width] duration-300 lg:flex',
          collapsed ? 'w-[4.75rem]' : 'w-64',
        )}
      >
        <Link
          href="/"
          className={cn(
            'border-rule flex min-h-16 items-center gap-2.5 border-b',
            collapsed ? 'justify-center px-0' : 'px-4',
          )}
        >
          <Hallmark />
          <span className={collapsed ? 'sr-only' : 't-heading'}>{brand('name')}</span>
        </Link>
        <nav id={navId} aria-label={navLabel} className="flex-1">
          <NavList items={items} home={home} collapsed={collapsed} />
        </nav>
        <div className="border-rule border-t p-3">
          <button
            type="button"
            onClick={toggle}
            aria-controls={navId}
            aria-expanded={!collapsed}
            className={cn(
              'hl group relative flex min-h-11 w-full items-center gap-3 py-1 text-muted hover:text-ink',
              collapsed ? 'justify-center px-0' : 'px-3',
            )}
          >
            <ChevronsLeft
              aria-hidden
              className={cn(
                'size-5 shrink-0 transition-transform duration-300',
                collapsed ? 'rotate-180 rtl:rotate-0' : 'rtl:rotate-180',
              )}
            />
            <span className={collapsed ? 'sr-only' : undefined}>
              {collapsed ? common('expandMenu') : common('collapseMenu')}
            </span>
            {collapsed ? (
              <span aria-hidden className="rail-tip">
                {common('expandMenu')}
              </span>
            ) : null}
          </button>
        </div>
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

      <div className="aurora flex min-w-0 flex-1 flex-col overflow-x-clip">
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
