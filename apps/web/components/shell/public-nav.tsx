'use client';

import { Menu, ShoppingBag, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { LinkButton } from '@/components/ui/button';
import { Link, usePathname } from '@/i18n/navigation';
import { cn } from '@/lib/cn';
import { LanguageSwitcher, ThemeToggle } from './switchers';

type Key =
  | 'navShop'
  | 'navMatch'
  | 'navStores'
  | 'navReview'
  | 'navSell'
  | 'navSignIn'
  | 'navSellerSignIn'
  | 'navCart'
  | 'navApply';

interface Item {
  href: string;
  key: Key;
  icon?: typeof ShoppingBag;
}

interface NavMenu {
  /** Always in the bar on wider screens: the way to sign in. */
  quick: Item;
  /** Behind the menu button. */
  links: Item[];
  /** Set apart at the foot of the menu, in gold. */
  invite?: Item;
  /** The one filled button. */
  action: Item;
}

/** Pages for sellers: the seller landing page and what it links to. Everything else is for buyers. */
const SELLER_PAGES = new Set(['/sell', '/stores', '/how-it-works']);

const BUYER: NavMenu = {
  quick: { href: '/sign-in', key: 'navSignIn' },
  links: [
    { href: '/', key: 'navShop' },
    { href: '/match', key: 'navMatch' },
  ],
  invite: { href: '/sell', key: 'navSell' },
  action: { href: '/account/cart', key: 'navCart', icon: ShoppingBag },
};

const SELLER: NavMenu = {
  quick: { href: '/sell/sign-in', key: 'navSellerSignIn' },
  links: [
    { href: '/', key: 'navShop' },
    { href: '/stores', key: 'navStores' },
    { href: '/how-it-works', key: 'navReview' },
  ],
  action: { href: '/sell/sign-up', key: 'navApply' },
};

const ROUND =
  'hl border-rule bg-solid flex size-11 shrink-0 items-center justify-center rounded-full border';
/** A menu row: the current page is told apart by gold text alone, as in a printed index. */
const ROW =
  'control-text hover:text-gold-text aria-[current=page]:text-gold-text flex min-h-11 items-center rounded-lg px-3 transition-colors aria-[current=page]:font-semibold';

/**
 * Buyers and sellers see different menus. Buyers get the shop, their cart and their sign-in, with
 * one invitation to the seller pages; sellers get the seller sign-in and the way to open a store.
 * The bar stays short: sign-in, language, theme and the one filled button. Everything else opens
 * beneath it from the menu button.
 */
export function PublicNav() {
  const t = useTranslations('public');
  const common = useTranslations('common');
  const pathname = usePathname();
  const panel = useId();
  // Open only on the page it was opened on, so following a link closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const close = () => {
    setOpenOn(null);
  };
  const menu = SELLER_PAGES.has(pathname) ? SELLER : BUYER;
  const Icon = menu.action.icon;
  const current = (href: string) => (pathname === href ? ('page' as const) : undefined);

  return (
    <>
      <div className="flex items-center gap-2 sm:gap-3">
        <Link
          href={menu.quick.href}
          aria-current={current(menu.quick.href)}
          className="hl control-text hidden min-h-11 items-center px-3 sm:inline-flex"
        >
          {t(menu.quick.key)}
        </Link>
        <span aria-hidden className="bg-rule hidden h-5 w-px sm:block" />
        <span className="hidden sm:contents">
          <LanguageSwitcher />
        </span>
        <ThemeToggle className={ROUND} />
        <LinkButton
          href={menu.action.href}
          className={cn('rounded-full', Icon ? 'px-4 sm:px-5' : 'hidden sm:inline-flex')}
        >
          {Icon ? <Icon aria-hidden className="text-gold size-4" /> : null}
          <span className={cn(Icon && 'sr-only sm:not-sr-only')}>{t(menu.action.key)}</span>
        </LinkButton>
        <button
          type="button"
          aria-label={common(open ? 'closeMenu' : 'openMenu')}
          aria-expanded={open}
          aria-controls={panel}
          onClick={() => {
            setOpenOn(open ? null : pathname);
          }}
          className={ROUND}
        >
          {open ? <X aria-hidden className="size-5" /> : <Menu aria-hidden className="size-5" />}
        </button>
      </div>

      <nav
        id={panel}
        hidden={!open}
        aria-label={common('primaryNav')}
        onKeyDown={(event) => {
          if (event.key === 'Escape') close();
        }}
        className="menu-panel border-rule basis-full flex-col border-t py-3 [&:not([hidden])]:flex"
      >
        {menu.links.map(({ href, key }) => (
          <Link key={href} href={href} onClick={close} aria-current={current(href)} className={ROW}>
            {t(key)}
          </Link>
        ))}
        <div className="flex flex-col sm:hidden">
          <Link
            href={menu.quick.href}
            onClick={close}
            aria-current={current(menu.quick.href)}
            className={ROW}
          >
            {t(menu.quick.key)}
          </Link>
          {Icon ? null : (
            <Link href={menu.action.href} onClick={close} className={ROW}>
              {t(menu.action.key)}
            </Link>
          )}
          <LanguageSwitcher />
        </div>
        {menu.invite ? (
          <Link
            href={menu.invite.href}
            onClick={close}
            className={cn(
              ROW,
              'border-rule text-gold-text mt-2 rounded-none border-t pt-2 font-semibold',
            )}
          >
            {t(menu.invite.key)}
          </Link>
        ) : null}
      </nav>
    </>
  );
}
