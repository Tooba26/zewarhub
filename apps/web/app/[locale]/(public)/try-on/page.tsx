import { TRY_ON_MAX_PIECES, type PublicProduct } from '@zewarhub/contracts';
import { Gem } from 'lucide-react';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { LinkButton } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/feedback';
import { serverApi, ServerApiError } from '@/lib/server-api';
import { TryOnStudio, type StudioPiece } from './try-on-studio';

type Props = { searchParams: Promise<{ items?: string | string[] }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('tryOn');
  return { title: t('metaTitle') };
}

/** `items` is a list of `storeId:productId`, as the match page and product pages link it. */
function parseItems(raw: string | string[] | undefined) {
  const text = Array.isArray(raw) ? raw.join(',') : (raw ?? '');
  const seen = new Set<string>();
  const items: { storeId: string; productId: string }[] = [];
  for (const part of text.split(',')) {
    const [storeId = '', productId = ''] = part.split(':');
    if (!UUID.test(storeId) || !UUID.test(productId) || seen.has(productId)) continue;
    seen.add(productId);
    items.push({ storeId, productId });
  }
  return items.slice(0, TRY_ON_MAX_PIECES);
}

async function load(
  item: { storeId: string; productId: string },
  locale: string,
): Promise<StudioPiece | null> {
  try {
    const product = await serverApi<PublicProduct>(
      `/v1/public/stores/${item.storeId}/products/${item.productId}`,
    );
    if (!product.tryOn) return null;
    return {
      ...item,
      title: (locale === 'ur' ? product.titleUr : null) ?? product.titleEn,
      tryOn: product.tryOn,
    };
  } catch (error) {
    // No longer on sale, or briefly unavailable: the other pieces still show.
    if (error instanceof ServerApiError) return null;
    throw error;
  }
}

export default async function TryOnPage({ searchParams }: Props) {
  const t = await getTranslations('tryOn');
  const locale = await getLocale();
  const items = parseItems((await searchParams).items);
  const pieces = (await Promise.all(items.map((item) => load(item, locale)))).filter(
    (piece): piece is StudioPiece => piece !== null,
  );

  return (
    <main
      id="content"
      className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6"
    >
      <div>
        <h1 className="t-title">{t('title')}</h1>
        <p className="text-muted max-w-2xl">{t('lead')}</p>
      </div>
      {pieces.length === 0 ? (
        <EmptyState
          icon={Gem}
          title={t('nothingTitle')}
          body={t('nothingBody')}
          action={<LinkButton href="/match">{t('goMatch')}</LinkButton>}
        />
      ) : (
        <TryOnStudio pieces={pieces} />
      )}
    </main>
  );
}
