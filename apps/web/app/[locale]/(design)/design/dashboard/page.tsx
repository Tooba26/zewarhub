import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { cookies } from 'next/headers';
import { DashboardShell } from '@/components/shell/dashboard-shell';
import { LinkButton } from '@/components/ui/button';
import { Case, DataTable, Figure, StatTile, Td, Th } from '@/components/ui/content';
import { Alert, Badge, SampleTag, StatusBadge, type Tone } from '@/components/ui/feedback';
import { formatDate, formatMoney, formatNumber } from '@/lib/format';
import { parseTheme, THEME_COOKIE } from '@/lib/theme';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return { title: t('dashboard') };
}

// Invented for design review only. Real figures come from database queries in M8.
const orders = [
  {
    id: 'ZH-10482',
    date: '2026-11-05',
    item: 'itemChoker',
    total: 685000,
    status: 'orderPaid',
    tone: 'info',
  },
  {
    id: 'ZH-10479',
    date: '2026-11-04',
    item: 'itemRing',
    total: 412000,
    status: 'orderShipped',
    tone: 'info',
  },
  {
    id: 'ZH-10471',
    date: '2026-11-02',
    item: 'itemBangles',
    total: 57000,
    status: 'orderDelivered',
    tone: 'success',
  },
  {
    id: 'ZH-10466',
    date: '2026-10-31',
    item: 'itemTray',
    total: 8500,
    status: 'orderPending',
    tone: 'warning',
  },
  {
    id: 'ZH-10460',
    date: '2026-10-29',
    item: 'itemEarrings',
    total: 289000,
    status: 'orderCancelled',
    tone: 'danger',
  },
] as const satisfies readonly { tone: Tone; [key: string]: unknown }[];

const lowStock = [
  { item: 'itemRing', sku: 'NJ-RNG-0142', left: 3 },
  { item: 'itemEarrings', sku: 'NJ-EAR-0231', left: 1 },
] as const;

export default async function DashboardPreviewPage() {
  const [t, gallery, locale, jar] = await Promise.all([
    getTranslations('dashboard'),
    getTranslations('gallery'),
    getLocale(),
    cookies(),
  ]);
  const common = await getTranslations('common');
  const theme = parseTheme(jar.get(THEME_COOKIE)?.value);
  const sample = <SampleTag>{common('sample')}</SampleTag>;

  return (
    <DashboardShell theme={theme}>
      <main id="content" className="flex flex-1 flex-col gap-6 p-4 sm:p-6">
        <Alert tone="warning" title={t('sampleBanner')} />

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="t-title">{t('title')}</h1>
            <p className="text-muted">{t('subtitle')}</p>
          </div>
          <LinkButton href="/design" variant="ghost" size="sm">
            <ArrowLeft aria-hidden className="mirror-rtl size-4" />
            {t('backToGallery')}
          </LinkButton>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatTile
            label={t('statRevenue')}
            value={<Figure>{formatMoney(1451500, locale)}</Figure>}
            note={t('statPeriodNote')}
            tag={sample}
          />
          <StatTile
            label={t('statOrders')}
            value={<Figure>{formatNumber(5, locale)}</Figure>}
            note={t('statPeriodNote')}
            tag={sample}
          />
          <StatTile
            label={t('statAverage')}
            value={<Figure>{formatMoney(290300, locale)}</Figure>}
            note={t('statPeriodNote')}
            tag={sample}
          />
          <StatTile
            label={t('statLowStock')}
            value={<Figure>{formatNumber(2, locale)}</Figure>}
            note={t('statLowStockNote')}
            tag={sample}
          />
        </div>

        <div className="grid gap-6 xl:grid-cols-3">
          <section className="min-w-0 xl:col-span-2">
            <h2 className="t-heading mb-3">{t('ordersTitle')}</h2>
            <DataTable caption={t('ordersCaption')} scrollLabel={t('ordersScrollLabel')}>
              <thead>
                <tr>
                  <Th>{t('colOrder')}</Th>
                  <Th>{t('colDate')}</Th>
                  <Th>{t('colItem')}</Th>
                  <Th numeric>{t('colTotal')}</Th>
                  <Th>{t('colStatus')}</Th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id}>
                    <Td>
                      <Figure>{order.id}</Figure>
                    </Td>
                    <Td>
                      {/* A date mixes Urdu month names with digits, so it follows the page direction. */}
                      <time dateTime={order.date}>
                        {formatDate(new Date(`${order.date}T12:00:00+05:00`), locale)}
                      </time>
                    </Td>
                    <Td>{t(order.item)}</Td>
                    <Td numeric>
                      <Figure>{formatMoney(order.total, locale)}</Figure>
                    </Td>
                    <Td>
                      <Badge tone={order.tone}>{t(order.status)}</Badge>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </section>

          <div className="flex flex-col gap-6">
            <section>
              <h2 className="t-heading mb-3">{t('lowStockTitle')}</h2>
              <Case className="p-5">
                <ul className="relative flex flex-col gap-3">
                  {lowStock.map((entry) => (
                    <li
                      key={entry.sku}
                      className="flex flex-wrap items-center justify-between gap-2"
                    >
                      <span className="flex flex-col">
                        <span className="font-medium">{t(entry.item)}</span>
                        <Figure className="t-small text-muted">{entry.sku}</Figure>
                      </span>
                      <Badge tone="warning">
                        {t('lowStockLeft', { count: formatNumber(entry.left, locale) })}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </Case>
            </section>
            <section>
              <h2 className="t-heading mb-3">{t('applicationTitle')}</h2>
              <Case className="flex flex-col items-start gap-2 p-5">
                <StatusBadge status="approved">{gallery('statusApproved')}</StatusBadge>
                <p className="text-muted">{t('applicationBody')}</p>
              </Case>
            </section>
          </div>
        </div>
      </main>
    </DashboardShell>
  );
}
