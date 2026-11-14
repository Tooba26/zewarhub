import type { PublicProductList, PublicStoreDetail } from '@zewarhub/contracts';
import { ArrowRight, Flag, MapPin, Moon, PackageOpen } from 'lucide-react';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { JewelArt } from '@/components/brand/brand';
import { LinkButton } from '@/components/ui/button';
import { BusyNotice } from '@/components/public/busy-notice';
import { ProductCard } from '@/components/public/product-card';
import { TrustCard } from '@/components/public/trust-card';
import { Case, GemChip } from '@/components/ui/content';
import { EmptyState } from '@/components/ui/feedback';
import { serverApi, ServerApiError } from '@/lib/server-api';

type Props = {
  params: Promise<{ storeId: string }>;
  searchParams: Promise<{ cursor?: string }>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Null when this address has read too fast; the page then shows a calm notice, not an error. */
async function load(storeId: string): Promise<PublicStoreDetail | null> {
  try {
    return await serverApi<PublicStoreDetail>(`/v1/public/stores/${storeId}/detail`);
  } catch (error) {
    if (error instanceof ServerApiError && error.status === 429) return null;
    if (error instanceof ServerApiError && (error.status === 404 || error.status === 400)) {
      notFound();
    }
    throw error;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { storeId } = await params;
  const [store, t] = await Promise.all([load(storeId), getTranslations('storePage')]);
  if (!store) return { title: t('unavailableTitle') };
  return { title: store.available ? store.name : t('unavailableTitle') };
}

const ART = {
  FINE_JEWELLERY: 'choker',
  ARTIFICIAL_JEWELLERY: 'jhumka',
  HANDMADE_ART: 'necklace',
} as const;

/**
 * A store's public page: who it is, its trust score with the criteria behind it, its policies and
 * its published products. A suspended store reads as unavailable, with no accusation.
 */
export default async function PublicStorePage({ params, searchParams }: Props) {
  const { storeId } = await params;
  const { cursor } = await searchParams;
  const [store, t, seller, locale] = await Promise.all([
    load(storeId),
    getTranslations('storePage'),
    getTranslations('seller'),
    getLocale(),
  ]);
  if (!store) return <BusyNotice />;
  const first = (store.storeTypes[0] ?? 'FINE_JEWELLERY') as keyof typeof ART;
  const front = await getTranslations('storefront');
  let page: PublicProductList | null = null;
  if (store.available) {
    try {
      page = await serverApi<PublicProductList>(
        `/v1/public/stores/${storeId}/products${cursor && UUID.test(cursor) ? `?cursor=${cursor}` : ''}`,
      );
    } catch (error) {
      if (error instanceof ServerApiError && error.status === 429) return <BusyNotice />;
      throw error;
    }
  }
  const policy = (en: string, ur: string | null) => (locale === 'ur' && ur ? ur : en);

  return (
    <main
      id="content"
      className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-4 py-12 sm:px-6"
    >
      {store.available ? (
        <Case sheen gem="gold" className="grid p-0 sm:grid-cols-[14rem_1fr]">
          <div className="velvet flex justify-center p-6">
            <JewelArt kind={ART[first]} className="max-w-36" />
          </div>
          <div className="flex flex-col justify-center gap-2 p-6">
            <h1 className="t-title break-words">{store.name}</h1>
            <p className="text-muted">
              {store.storeTypes
                .map((type) => seller(`types.${type as 'FINE_JEWELLERY'}`))
                .join(locale === 'ur' ? '، ' : ', ')}
            </p>
            {store.city ? (
              <p className="flex items-center gap-2">
                <MapPin aria-hidden className="text-muted size-4" />
                {store.city}
              </p>
            ) : null}
            <p className="t-small text-muted">
              {front('productCount', { count: store.productCount })}
            </p>
          </div>
        </Case>
      ) : (
        <Case gem="jade" className="flex flex-col items-start gap-3">
          <GemChip icon={Moon} />
          <h1 className="t-title break-words">{store.name}</h1>
          <p className="text-muted">{t('unavailable')}</p>
        </Case>
      )}
      {store.available && store.trust ? <TrustCard trust={store.trust} /> : null}

      {page ? (
        <section aria-labelledby="products-heading" className="flex flex-col gap-4">
          <h2 id="products-heading" className="t-heading">
            {front('productsTitle')}
          </h2>
          {page.items.length === 0 ? (
            <EmptyState
              icon={PackageOpen}
              title={front('noProducts')}
              body={front('noProductsBody')}
            />
          ) : (
            <ul className="grid grid-cols-2 gap-4 md:grid-cols-3">
              {page.items.map((product) => (
                <li key={product.id}>
                  <ProductCard
                    storeId={store.id}
                    product={product}
                    locale={locale}
                    fromLabel={front('from')}
                  />
                </li>
              ))}
            </ul>
          )}
          {page.nextCursor ? (
            <div>
              <LinkButton
                href={`/stores/${store.id}?cursor=${page.nextCursor}`}
                variant="secondary"
                size="sm"
              >
                {front('more')}
                <ArrowRight aria-hidden className="mirror-rtl size-4" />
              </LinkButton>
            </div>
          ) : null}
        </section>
      ) : null}

      {store.policies ? (
        <section aria-labelledby="policies-heading" className="grid gap-4 md:grid-cols-2">
          <h2 id="policies-heading" className="sr-only">
            {front('policiesTitle')}
          </h2>
          <Case gem="rose" className="flex flex-col gap-2">
            <h3 className="t-heading">{front('returnsTitle')}</h3>
            <p className="whitespace-pre-wrap">
              {policy(store.policies.returnsEn, store.policies.returnsUr)}
            </p>
          </Case>
          <Case gem="jade" className="flex flex-col gap-2">
            <h3 className="t-heading">{front('deliveryTitle')}</h3>
            <p className="whitespace-pre-wrap">
              {policy(store.policies.deliveryEn, store.policies.deliveryUr)}
            </p>
          </Case>
        </section>
      ) : null}

      <div>
        <LinkButton href={`/stores/${store.id}/report`} variant="ghost" size="sm">
          <Flag aria-hidden className="size-4" />
          {t('reportLink')}
        </LinkButton>
      </div>
    </main>
  );
}
