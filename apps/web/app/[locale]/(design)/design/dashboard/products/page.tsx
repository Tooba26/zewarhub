import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { JewelArt } from '@/components/brand/brand';
import { Case, Figure } from '@/components/ui/content';
import { Badge } from '@/components/ui/feedback';
import { Link } from '@/i18n/navigation';
import { formatMoney, formatNumber } from '@/lib/format';
import { LOW_STOCK_BELOW, products } from '@/lib/sample-data';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard');
  return { title: t('navProducts') };
}

export default async function ProductsPage() {
  const [t, locale] = await Promise.all([getTranslations('dashboard'), getLocale()]);
  return (
    <>
      <div>
        <h1 className="t-title">{t('navProducts')}</h1>
        <p className="text-muted">{t('productsLead')}</p>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {products.map((product) => (
          <li key={product.sku}>
            <Link
              href={`/design/dashboard/products/${product.sku}`}
              className="block h-full rounded-xl"
            >
              <Case sheen gem="gold" className="flex h-full flex-col p-0">
                <div className="velvet flex justify-center p-5">
                  <JewelArt kind={product.art} className="max-w-32" />
                </div>
                <div className="flex flex-col gap-1 p-5">
                  <span className="t-heading">{t(product.name)}</span>
                  <Figure className="t-small text-muted">{product.sku}</Figure>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                    <Figure className="font-semibold">{formatMoney(product.price, locale)}</Figure>
                    <Badge tone={product.stock < LOW_STOCK_BELOW ? 'warning' : 'neutral'}>
                      {t('lowStockLeft', { count: formatNumber(product.stock, locale) })}
                    </Badge>
                  </div>
                </div>
              </Case>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
