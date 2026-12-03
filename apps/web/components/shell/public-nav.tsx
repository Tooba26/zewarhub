'use client';

import { Menu, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef } from 'react';
import { LinkButton } from '@/components/ui/button';
import { Link, usePathname } from '@/i18n/navigation';

const links = [
  { href: '/stores', key: 'navStores' },
  { href: '/how-it-works', key: 'navReview' },
] as const;

export function PublicNav() {
  const t = useTranslations('public');
  const common = useTranslations('common');
  const pathname = usePathname();
  const drawer = useRef<HTMLDialogElement>(null);
  const close = () => drawer.current?.close();

  return (
    <>
      <nav aria-label={common('primaryNav')} className="hidden items-center gap-1 md:flex">
        {links.map(({ href, key }) => (
          <Link
            key={href}
            href={href}
            aria-current={pathname === href ? 'page' : undefined}
            className="hl control-text inline-flex min-h-11 items-center px-3"
          >
            {t(key)}
          </Link>
        ))}
        <Link href="/sign-in" className="hl control-text inline-flex min-h-11 items-center px-3">
          {t('navSignIn')}
        </Link>
        <Link
          href="/sell/sign-in"
          className="hl control-text inline-flex min-h-11 items-center px-3"
        >
          {t('navSellerSignIn')}
        </Link>
        <LinkButton href="/sell/sign-up" size="sm" className="ms-2">
          {t('navApply')}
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
          {links.map(({ href, key }) => (
            <Link
              key={href}
              href={href}
              onClick={close}
              aria-current={pathname === href ? 'page' : undefined}
              className="hl flex min-h-11 items-center px-3"
            >
              {t(key)}
            </Link>
          ))}
          <Link href="/sign-in" onClick={close} className="hl flex min-h-11 items-center px-3">
            {t('navSignIn')}
          </Link>
          <Link href="/sell/sign-in" onClick={close} className="hl flex min-h-11 items-center px-3">
            {t('navSellerSignIn')}
          </Link>
          <LinkButton href="/sell/sign-up" onClick={close} className="mt-3">
            {t('navApply')}
          </LinkButton>
        </nav>
      </dialog>
    </>
  );
}
