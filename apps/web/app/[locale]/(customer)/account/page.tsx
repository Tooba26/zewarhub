import { Heart, MapPin, Shirt, Store, type LucideIcon } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { LinkButton } from '@/components/ui/button';
import { Case, GemChip } from '@/components/ui/content';
import { Link } from '@/i18n/navigation';
import { getCurrentUser } from '@/lib/session';
import { ProfileForm } from './profile-form';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('account');
  return { title: t('navOverview'), robots: { index: false } };
}

export default async function AccountPage() {
  const [t, user] = await Promise.all([getTranslations('account'), getCurrentUser()]);
  if (!user) return null;

  const shortcuts: { href: string; label: string; icon: LucideIcon }[] = [
    { href: '/account/wishlist', label: t('navWishlist'), icon: Heart },
    { href: '/account/looks', label: t('navLooks'), icon: Shirt },
    { href: '/account/addresses', label: t('navAddresses'), icon: MapPin },
  ];

  return (
    <>
      <div>
        <h1 className="t-title">{t('welcome', { name: user.name })}</h1>
        <p className="text-muted">{t('lead')}</p>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Case gem="gold" className="flex flex-col gap-4">
          <h2 className="t-heading">{t('profileTitle')}</h2>
          <p className="text-muted">
            {t('email')}: <span dir="ltr">{user.email}</span>
          </p>
          <ProfileForm name={user.name} locale={user.locale} />
        </Case>

        <div className="flex flex-col gap-5">
          <Case gem="rose" className="flex flex-col gap-3">
            <h2 className="t-heading">{t('quickTitle')}</h2>
            <ul className="grid gap-2 sm:grid-cols-3">
              {shortcuts.map(({ href, label, icon }) => (
                <li key={href}>
                  <Link
                    href={href}
                    className="hl bg-sunken flex min-h-11 items-center gap-3 rounded-xl px-4 py-3"
                  >
                    <GemChip icon={icon} />
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </Case>

          <Case gem="emerald" className="flex flex-col items-start gap-3">
            <div className="flex items-center gap-3">
              <GemChip icon={Store} />
              <h2 className="t-heading">{user.hasStores ? t('sellerTitle') : t('sellTitle')}</h2>
            </div>
            <p className="text-muted">{user.hasStores ? t('sellerBody') : t('sellBody')}</p>
            <LinkButton href="/seller" variant="secondary" size="sm">
              {user.hasStores ? t('navSeller') : t('sellAction')}
            </LinkButton>
          </Case>
        </div>
      </div>
    </>
  );
}
