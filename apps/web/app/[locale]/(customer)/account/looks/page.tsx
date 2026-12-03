import type { SavedLook, Wishlist } from '@zewarhub/contracts';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { serverApi } from '@/lib/server-api';
import { LooksBoard } from './looks-board';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('account');
  return { title: t('looksTitle'), robots: { index: false } };
}

export default async function LooksPage() {
  const [t, looks, wishlist] = await Promise.all([
    getTranslations('account'),
    serverApi<SavedLook[]>('/v1/me/looks'),
    serverApi<Wishlist>('/v1/me/wishlist'),
  ]);
  return (
    <>
      <div>
        <h1 className="t-title">{t('looksTitle')}</h1>
        <p className="text-muted">{t('looksLead')}</p>
      </div>
      <LooksBoard initial={looks} saved={wishlist.items.filter((i) => i.product !== null)} />
    </>
  );
}
