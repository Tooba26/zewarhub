import type { Cart } from '@zewarhub/contracts';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { serverApi } from '@/lib/server-api';
import { CartView } from './cart-view';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('cart');
  return { title: t('title'), robots: { index: false } };
}

export default async function CartPage() {
  const [t, cart] = await Promise.all([getTranslations('cart'), serverApi<Cart>('/v1/me/cart')]);
  return (
    <>
      <div>
        <h1 className="t-title">{t('title')}</h1>
        <p className="text-muted">{t('lead')}</p>
      </div>
      <CartView initial={cart} />
    </>
  );
}
