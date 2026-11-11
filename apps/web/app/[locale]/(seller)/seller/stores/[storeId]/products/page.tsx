import {
  PRODUCT_STATUSES,
  productStatusSchema,
  roleAllows,
  type Category,
  type LowStockItem,
  type ProductPage,
  type ProductStatus,
  type StoreSummary,
  type StoreType,
} from '@zewarhub/contracts';
import {
  ArrowLeft,
  ArrowRight,
  FileSpreadsheet,
  PackageOpen,
  Search,
  TriangleAlert,
} from 'lucide-react';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { JewelArt } from '@/components/brand/brand';
import { Case, Figure, GemChip } from '@/components/ui/content';
import { LinkButton } from '@/components/ui/button';
import { Badge, EmptyState } from '@/components/ui/feedback';
import { Link } from '@/i18n/navigation';
import { artFor, PRODUCT_STATUS_STYLE, TYPE_GEM } from '@/lib/catalog';
import { cn } from '@/lib/cn';
import { formatMoney, formatNumber } from '@/lib/format';
import { serverApi } from '@/lib/server-api';
import { NewProduct } from './new-product';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Props = {
  params: Promise<{ storeId: string }>;
  searchParams: Promise<{ status?: string; q?: string; cursor?: string }>;
};

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('catalog');
  return { title: t('title') };
}

export default async function ProductsPage({ params, searchParams }: Props) {
  const { storeId } = await params;
  const query = await searchParams;
  const parsed = productStatusSchema.safeParse(query.status);
  const status: ProductStatus | undefined = parsed.success ? parsed.data : undefined;
  const q = typeof query.q === 'string' ? query.q.trim().slice(0, 100) : '';
  const search = new URLSearchParams();
  if (status) search.set('status', status);
  if (q) search.set('q', q);
  const cursor =
    typeof query.cursor === 'string' && UUID.test(query.cursor) ? query.cursor : undefined;
  if (cursor) search.set('cursor', cursor);

  const [t, locale, page, categories, store, low, types] = await Promise.all([
    getTranslations('catalog'),
    getLocale(),
    serverApi<ProductPage>(`/v1/stores/${storeId}/products?${search.toString()}`),
    serverApi<Category[]>('/v1/catalog/categories'),
    serverApi<StoreSummary>(`/v1/stores/${storeId}`),
    serverApi<LowStockItem[]>(`/v1/stores/${storeId}/inventory/low-stock`),
    serverApi<StoreType[]>(`/v1/stores/${storeId}/product-types`),
  ]);
  const canEdit = roleAllows(store.role, 'catalog.write');
  const slugOf = new Map(categories.map((c) => [c.id, c.slug]));
  const total = PRODUCT_STATUSES.reduce((sum, s) => sum + page.counts[s], 0);
  const title = (en: string, ur: string | null) => (locale === 'ur' && ur ? ur : en);
  const filterHref = (next: ProductStatus | undefined, after?: string) => {
    const params = new URLSearchParams();
    if (next) params.set('status', next);
    if (q) params.set('q', q);
    if (after) params.set('cursor', after);
    const text = params.toString();
    return `/seller/stores/${storeId}/products${text ? `?${text}` : ''}`;
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="t-title">{t('title')}</h1>
          <p className="text-muted">
            {store.status === 'APPROVED' ? t('leadApproved') : t('leadPending')}
          </p>
        </div>
        {canEdit ? (
          <div className="flex flex-wrap items-center gap-2">
            <LinkButton variant="secondary" href={`/seller/stores/${storeId}/products/import`}>
              <FileSpreadsheet aria-hidden className="size-4" />
              {t('importCsv')}
            </LinkButton>
            <NewProduct storeId={storeId} types={types} />
          </div>
        ) : null}
      </div>

      {low.length > 0 ? (
        <Case gem="ruby" className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <GemChip icon={TriangleAlert} />
            <div>
              <h2 className="t-heading">{t('lowTitle')}</h2>
              <p className="t-small text-muted">{t('lowLead')}</p>
            </div>
          </div>
          <ul className="grid gap-2 sm:grid-cols-2">
            {low.map((item) => (
              <li key={item.variantId}>
                <Link
                  href={`/seller/stores/${storeId}/products/${item.productId}?step=stock`}
                  className="hl bg-sunken flex items-center justify-between gap-3 rounded-xl px-3 py-2"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">
                      {title(item.titleEn, item.titleUr)}
                    </span>
                    <span className="t-small text-muted">
                      {[item.label, item.sku].filter(Boolean).join(' · ') || t('defaultVariant')}
                    </span>
                  </span>
                  <Badge tone="warning" icon={TriangleAlert}>
                    {t('leftOf', {
                      count: formatNumber(item.onHand, locale),
                      level: formatNumber(item.lowThreshold, locale),
                    })}
                  </Badge>
                </Link>
              </li>
            ))}
          </ul>
        </Case>
      ) : null}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <nav aria-label={t('filterLabel')}>
          <ul className="flex flex-wrap gap-2">
            {[undefined, ...PRODUCT_STATUSES].map((key) => {
              const active = key === status;
              const count = key ? page.counts[key] : total;
              return (
                <li key={key ?? 'all'}>
                  <Link
                    href={filterHref(key)}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'hl queue-chip inline-flex min-h-11 items-center gap-2 rounded-full border px-4',
                      active
                        ? 'queue-chip-active text-ink font-semibold'
                        : 'border-rule text-muted',
                    )}
                  >
                    {key ? t(`statuses.${key}`) : t('all')}
                    <Figure className="queue-count t-small rounded-full px-2">
                      {formatNumber(count, locale)}
                    </Figure>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <form role="search" className="flex items-center gap-2" action="">
          {status ? <input type="hidden" name="status" value={status} /> : null}
          <label htmlFor="product-search" className="sr-only">
            {t('searchLabel')}
          </label>
          <input
            id="product-search"
            name="q"
            type="search"
            defaultValue={q}
            placeholder={t('searchPlaceholder')}
            className="control-text border-rule-strong bg-surface min-h-11 w-full rounded-full border px-4 lg:w-72"
          />
          <button type="submit" className="btn btn-secondary size-11 shrink-0 p-0">
            <Search aria-hidden className="size-4" />
            <span className="sr-only">{t('searchAction')}</span>
          </button>
        </form>
      </div>

      {page.items.length === 0 ? (
        <EmptyState
          icon={PackageOpen}
          title={q || status ? t('noneFound') : t('emptyTitle')}
          body={
            q || status ? t('noneFoundBody') : canEdit ? t('emptyBody') : t('emptyBodyReadOnly')
          }
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {page.items.map((product) => {
            const style = PRODUCT_STATUS_STYLE[product.status];
            const slug = product.categoryId ? slugOf.get(product.categoryId) : undefined;
            const price =
              product.priceMinMinor === product.priceMaxMinor
                ? formatMoney(product.priceMinMinor / 100, locale)
                : `${formatMoney(product.priceMinMinor / 100, locale)} – ${formatMoney(product.priceMaxMinor / 100, locale)}`;
            return (
              <li key={product.id}>
                <Link
                  href={`/seller/stores/${storeId}/products/${product.id}`}
                  className="group block h-full rounded-3xl"
                >
                  <Case
                    sheen
                    gem={TYPE_GEM[product.productType]}
                    className="flex h-full flex-col p-0"
                  >
                    <div className="velvet relative flex aspect-[4/3] items-center justify-center overflow-hidden">
                      {product.coverUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element -- short-lived storage links
                        <img
                          src={product.coverUrl}
                          alt=""
                          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                        />
                      ) : (
                        <JewelArt kind={artFor(product.productType, slug)} className="max-w-28" />
                      )}
                      <span className="absolute start-3 top-3">
                        <Badge tone={style.tone} icon={style.icon}>
                          {t(`statuses.${product.status}`)}
                        </Badge>
                      </span>
                    </div>
                    <div className="flex flex-1 flex-col gap-1 p-5">
                      <span className="t-heading">{title(product.titleEn, product.titleUr)}</span>
                      <span className="t-small text-muted">
                        {t(`types.${product.productType}`)} ·{' '}
                        {t('variantCount', { count: product.variantCount })}
                      </span>
                      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2">
                        <Figure className="font-semibold">
                          {product.priceMaxMinor > 0 ? price : t('noPrice')}
                        </Figure>
                        <Badge
                          tone={product.lowStock ? 'warning' : 'neutral'}
                          {...(product.lowStock ? { icon: TriangleAlert } : {})}
                        >
                          {t('inStock', { count: formatNumber(product.onHand, locale) })}
                        </Badge>
                      </div>
                    </div>
                  </Case>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {cursor || page.nextCursor ? (
        <nav aria-label={t('pagesLabel')} className="flex flex-wrap items-center gap-3">
          {cursor ? (
            <Link href={filterHref(status)} className="btn btn-secondary">
              <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
              {t('newestPage')}
            </Link>
          ) : null}
          {page.nextCursor ? (
            <Link href={filterHref(status, page.nextCursor)} className="btn btn-secondary">
              {t('nextPage')}
              <ArrowRight aria-hidden className="size-4 rtl:rotate-180" />
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
