import type { Wishlist } from '@zewarhub/contracts';
import { Heart } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { LinkButton } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/feedback';
import { serverApi } from '@/lib/server-api';
import { SavedGrid } from './saved-grid';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('account');
  return { title: t('wishlistTitle'), robots: { index: false } };
}

export default async function WishlistPage() {
  const [t, wishlist] = await Promise.all([
    getTranslations('account'),
    serverApi<Wishlist>('/v1/me/wishlist'),
  ]);
  return (
    <>
      <div>
        <h1 className="t-title">{t('wishlistTitle')}</h1>
        <p className="text-muted">{t('wishlistLead')}</p>
      </div>
      {wishlist.items.length === 0 ? (
        <EmptyState
          icon={Heart}
          title={t('wishlistEmpty')}
          body={t('wishlistEmptyBody')}
          action={
            <LinkButton href="/stores" variant="secondary" size="sm">
              {t('browseStores')}
            </LinkButton>
          }
        />
      ) : (
        <SavedGrid initial={wishlist.items} />
      )}
    </>
  );
}
