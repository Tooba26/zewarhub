import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { JewelArt } from '@/components/brand/brand';
import { Breadcrumbs, Case, Figure } from '@/components/ui/content';
import { Badge } from '@/components/ui/feedback';
import { Tabs } from '@/components/ui/interactive';
import { formatMoney, formatNumber } from '@/lib/format';
import { LOW_STOCK_BELOW, products, TOLA_GRAMS } from '@/lib/sample-data';

type Props = { params: Promise<{ sku: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { sku } = await params;
  const product = products.find((candidate) => candidate.sku === sku);
  if (!product) return {};
  const t = await getTranslations('dashboard');
  return { title: t(product.name) };
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="border-rule flex flex-wrap justify-between gap-x-4 border-b py-2.5 last:border-b-0">
      <dt className="text-muted">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}

export default async function ProductDetailPage({ params }: Props) {
  const { sku } = await params;
  const product = products.find((candidate) => candidate.sku === sku);
  if (!product) notFound();

  const [t, locale] = await Promise.all([getTranslations('dashboard'), getLocale()]);
  const tola = product.grams / TOLA_GRAMS;
  const low = product.stock < LOW_STOCK_BELOW;

  return (
    <>
      <Breadcrumbs
        label={t('breadcrumb')}
        items={[
          { label: t('navProducts'), href: '/design/dashboard/products' },
          { label: t(product.name) },
        ]}
      />
      <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
        <div className="velvet flex items-center justify-center rounded-xl p-8">
          <JewelArt kind={product.art} className="max-w-52" />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <div>
            <h1 className="t-title">{t(product.name)}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-3">
              <Figure className="text-muted">{product.sku}</Figure>
              <Badge tone={low ? 'warning' : 'success'}>
                {low ? t('statLowStock') : t('inStock')}
              </Badge>
            </div>
            <p className="mt-2 text-2xl font-semibold">
              <Figure>{formatMoney(product.price, locale)}</Figure>
            </p>
          </div>
          <Case className="p-5">
            <div className="relative">
              <Tabs
                label={t('tabsLabel')}
                tabs={[
                  {
                    id: 'details',
                    label: t('tabDetails'),
                    content: (
                      <dl>
                        <Detail label={t('detailWeight')}>
                          <Figure>{formatNumber(Number(tola.toFixed(2)), locale)}</Figure>{' '}
                          {t('unitTola')} (<Figure>{formatNumber(product.grams, locale)}</Figure>{' '}
                          {t('unitGram')})
                        </Detail>
                        <Detail label={t('detailAi')}>{t('detailAiNo')}</Detail>
                      </dl>
                    ),
                  },
                  {
                    id: 'photos',
                    label: t('tabPhotos'),
                    content: <p className="text-muted">{t('photosBody')}</p>,
                  },
                  {
                    id: 'pricing',
                    label: t('tabPricing'),
                    content: (
                      <dl>
                        <Detail label={t('detailPrice')}>
                          <Figure>{formatMoney(product.price, locale)}</Figure>
                        </Detail>
                        <Detail label={t('detailPerTola')}>
                          <Figure>{formatMoney(Math.round(product.price / tola), locale)}</Figure>
                        </Detail>
                      </dl>
                    ),
                  },
                  {
                    id: 'stock',
                    label: t('tabStock'),
                    content: (
                      <dl>
                        <Detail label={t('detailStock')}>
                          <Figure>{formatNumber(product.stock, locale)}</Figure>
                        </Detail>
                        <Detail label={t('detailLowAlert')}>
                          <Figure>{formatNumber(LOW_STOCK_BELOW, locale)}</Figure>
                        </Detail>
                      </dl>
                    ),
                  },
                ]}
              />
            </div>
          </Case>
        </div>
      </div>
    </>
  );
}
