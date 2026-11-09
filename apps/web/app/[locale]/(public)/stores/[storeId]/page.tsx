import type { PublicStore } from '@zewarhub/contracts';
import { Flag, MapPin, Moon } from 'lucide-react';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { JewelArt } from '@/components/brand/brand';
import { LinkButton } from '@/components/ui/button';
import { Case, GemChip } from '@/components/ui/content';
import { serverApi, ServerApiError } from '@/lib/server-api';

type Props = { params: Promise<{ storeId: string }> };

async function load(storeId: string): Promise<PublicStore> {
  try {
    return await serverApi<PublicStore>(`/v1/public/stores/${storeId}`);
  } catch (error) {
    if (error instanceof ServerApiError && (error.status === 404 || error.status === 400)) {
      notFound();
    }
    throw error;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { storeId } = await params;
  const [store, t] = await Promise.all([load(storeId), getTranslations('storePage')]);
  return { title: store.available ? store.name : t('unavailableTitle') };
}

const ART = {
  FINE_JEWELLERY: 'choker',
  ARTIFICIAL_JEWELLERY: 'jhumka',
  HANDMADE_ART: 'necklace',
} as const;

/**
 * A store's public page. Product listings arrive with the catalogue; for now it introduces the
 * store and lets anyone report it. A suspended store reads as unavailable, with no accusation.
 */
export default async function PublicStorePage({ params }: Props) {
  const { storeId } = await params;
  const [store, t, seller, locale] = await Promise.all([
    load(storeId),
    getTranslations('storePage'),
    getTranslations('seller'),
    getLocale(),
  ]);
  const first = (store.storeTypes[0] ?? 'FINE_JEWELLERY') as keyof typeof ART;

  return (
    <main
      id="content"
      className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6"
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
            <p className="t-small text-muted">{t('catalogueSoon')}</p>
          </div>
        </Case>
      ) : (
        <Case gem="sapphire" className="flex flex-col items-start gap-3">
          <GemChip icon={Moon} />
          <h1 className="t-title break-words">{store.name}</h1>
          <p className="text-muted">{t('unavailable')}</p>
        </Case>
      )}
      <div>
        <LinkButton href={`/stores/${store.id}/report`} variant="ghost" size="sm">
          <Flag aria-hidden className="size-4" />
          {t('reportLink')}
        </LinkButton>
      </div>
    </main>
  );
}
