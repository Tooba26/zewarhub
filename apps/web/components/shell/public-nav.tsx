'use client';

import { Menu, ShoppingBag, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef } from 'react';
import { LinkButton } from '@/components/ui/button';
import { Link, usePathname } from '@/i18n/navigation';
import { cn } from '@/lib/cn';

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

/** Pages for sellers: the seller landing page and what it links to. Everything else is for buyers. */
const SELLER_PAGES = new Set(['/sell', '/stores', '/how-it-works']);

const BUYER: { links: Item[]; action: Item } = {
  links: [
    { href: '/', key: 'navShop' },
    { href: '/match', key: 'navMatch' },
    { href: '/sell', key: 'navSell' },
    { href: '/sign-in', key: 'navSignIn' },
  ],
  action: { href: '/account/cart', key: 'navCart', icon: ShoppingBag },
};

const SELLER: { links: Item[]; action: Item } = {
  links: [
    { href: '/', key: 'navShop' },
    { href: '/stores', key: 'navStores' },
    { href: '/how-it-works', key: 'navReview' },
    { href: '/sell/sign-in', key: 'navSellerSignIn' },
  ],
  action: { href: '/sell/sign-up', key: 'navApply' },
};

/**
 * Buyers and sellers see different menus. Buyers get the shop, their cart and their sign-in, with
 * one link to the seller pages; sellers get the seller sign-in and the way to open a store.
 */
export function PublicNav() {
  const t = useTranslations('public');
  const common = useTranslations('common');
  const pathname = usePathname();
  const drawer = useRef<HTMLDialogElement>(null);
  const close = () => drawer.current?.close();
  const menu = SELLER_PAGES.has(pathname) ? SELLER : BUYER;
  const Icon = menu.action.icon;
  const label = (key: Key) => t(key);

  return (
    <>
      <nav aria-label={common('primaryNav')} className="hidden items-center gap-1 md:flex">
        {menu.links.map(({ href, key }) => (
          <Link
            key={href}
            href={href}
            aria-current={pathname === href ? 'page' : undefined}
            className={cn(
              'hl control-text inline-flex min-h-11 items-center px-3',
              key === 'navSell' && 'text-gold-text font-semibold',
            )}
          >
            {label(key)}
          </Link>
        ))}
        <LinkButton href={menu.action.href} size="sm" className="ms-2">
          {Icon ? <Icon aria-hidden className="size-4" /> : null}
          {label(menu.action.key)}
        </LinkButton>
      </nav>

      <button
        type="button"
        aria-label={common('openMenu')}
        onClick={() => drawer.current?.showModal()}
        className="hl flex size-11 items-center justify-center md:hidden"
      >
        <Menu aria-hidden className="size-5" />
      </button>
      <dialog ref={drawer} className="drawer" aria-label={common('primaryNav')}>
        <div className="flex justify-end p-2">
          <button
            type="button"
            aria-label={common('closeMenu')}
            onClick={close}
            className="hl flex size-11 items-center justify-center"
          >
            <X aria-hidden className="size-5" />
          </button>
        </div>
        <nav aria-label={common('primaryNav')} className="flex flex-col gap-1 p-3">
          {menu.links.map(({ href, key }) => (
            <Link
              key={href}
              href={href}
              onClick={close}
              aria-current={pathname === href ? 'page' : undefined}
              className="hl flex min-h-11 items-center px-3"
            >
              {label(key)}
            </Link>
          ))}
          <LinkButton href={menu.action.href} onClick={close} className="mt-3">
            {Icon ? <Icon aria-hidden className="size-4" /> : null}
            {label(menu.action.key)}
          </LinkButton>
        </nav>
      </dialog>
    </>
  );
}
