import { ArrowRight, Gem, ShoppingBag, TriangleAlert, Wallet } from 'lucide-react';
import { CountUp } from '@/components/motion/effects';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { JewelArt } from '@/components/brand/brand';
import { Case, Figure, StatTile } from '@/components/ui/content';
import { Badge } from '@/components/ui/feedback';
import { Link } from '@/i18n/navigation';
import { formatMoney, formatNumber } from '@/lib/format';
import { orders, orderTone, summary } from '@/lib/sample-data';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return { title: t('dashboard') };
}

export default async function OverviewPage() {
  const [t, locale] = await Promise.all([getTranslations('dashboard'), getLocale()]);

  return (
    <>
      <div>
        <h1 className="t-title">{t('title')}</h1>
        <p className="text-muted">{t('subtitle')}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label={t('statRevenue')}
          icon={Wallet}
          gem="gold"
          value={
            <Figure>
              <CountUp value={summary.sales} format="money" />
            </Figure>
          }
          note={t('statPeriodNote')}
        />
        <StatTile
          label={t('statOrders')}
          icon={ShoppingBag}
          gem="sapphire"
          value={
            <Figure>
              <CountUp value={summary.orders} format="number" />
            </Figure>
          }
          note={t('statPeriodNote')}
        />
        <StatTile
          label={t('statAverage')}
          icon={Gem}
          gem="amethyst"
          value={
            <Figure>
              <CountUp value={summary.average} format="money" />
            </Figure>
          }
          note={t('statPeriodNote')}
        />
        <StatTile
          label={t('statLowStock')}
          icon={TriangleAlert}
          gem="ruby"
          value={
            <Figure>
              <CountUp value={summary.lowStock.length} format="number" />
            </Figure>
          }
          note={t('statLowStockNote')}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <section>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="t-heading">{t('ordersTitle')}</h2>
            <Link
              href="/design/dashboard/orders"
              className="hl link flex items-center gap-1 px-2 py-1"
            >
              {t('viewAll')}
              <ArrowRight aria-hidden className="mirror-rtl size-4" />
            </Link>
          </div>
          <Case gem="sapphire" className="p-3">
            <ul className="relative flex flex-col">
              {orders.slice(0, 4).map((order) => (
                <li
                  key={order.id}
                  className="data-row flex flex-wrap items-center justify-between gap-2 rounded-lg p-2.5"
                >
                  <span className="flex flex-col">
                    <span className="font-medium">{t(order.item)}</span>
                    <Figure className="t-small text-muted">{order.id}</Figure>
                  </span>
                  <span className="flex flex-wrap items-center gap-3">
                    <Figure>{formatMoney(order.total, locale)}</Figure>
                    <Badge tone={orderTone[order.status]}>{t(order.status)}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          </Case>
        </section>

        <section>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="t-heading">{t('lowStockTitle')}</h2>
            <Link
              href="/design/dashboard/products"
              className="hl link flex items-center gap-1 px-2 py-1"
            >
              {t('viewAll')}
              <ArrowRight aria-hidden className="mirror-rtl size-4" />
            </Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {summary.lowStock.map((product) => (
              <Link
                key={product.sku}
                href={`/design/dashboard/products/${product.sku}`}
                className="block rounded-xl"
              >
                <Case sheen gem="ruby" className="flex h-full flex-col p-0">
                  <div className="velvet flex justify-center p-3">
                    <JewelArt kind={product.art} className="max-w-24" />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 p-4">
                    <span className="font-medium">{t(product.name)}</span>
                    <Badge tone="warning">
                      {t('lowStockLeft', { count: formatNumber(product.stock, locale) })}
                    </Badge>
                  </div>
                </Case>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
