'use client';

import { useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';

const items = [
  { href: '/design', key: 'navFoundations' },
  { href: '/design/components', key: 'navComponents' },
  { href: '/design/feedback', key: 'navFeedback' },
  { href: '/design/register', key: 'navRegister' },
  { href: '/design/dashboard', key: 'navDashboard' },
] as const;

export function GalleryNav() {
  const t = useTranslations('gallery');
  const pathname = usePathname();
  return (
    <nav aria-label={t('contents')}>
      <ul className="flex flex-wrap gap-1">
        {items.map(({ href, key }) => (
          <li key={href}>
            <Link
              href={href}
              aria-current={pathname === href ? 'page' : undefined}
              className="hl inline-flex min-h-11 items-center px-3 font-medium"
            >
              {t(key)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
