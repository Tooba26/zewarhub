import {
  RANGE_PRESETS,
  roleAllows,
  type AiUsageToday,
  type AnalyticsKpis,
  type AnalyticsSummary,
  type DemandFigure,
  type Forecast,
  type ProductFigure,
  type RangePreset,
  type ReportExport,
  type StoreSummary,
} from '@zewarhub/contracts';
import {
  ArrowDownRight,
  ArrowUpRight,
  ChartNoAxesColumn,
  Gem,
  Lock,
  Minus,
  Package,
  ShoppingBag,
  Sparkles,
  Undo2,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { getLocale, getTranslations } from 'next-intl/server';
import { CountUp } from '@/components/motion/effects';
import { Case, DataTable, Figure, StatTile, Td, Th } from '@/components/ui/content';
import { Alert, Badge, EmptyState } from '@/components/ui/feedback';
import { Tabs } from '@/components/ui/interactive';
import { Link } from '@/i18n/navigation';
import { formatDay, rupees, trend } from '@/lib/analytics';
import { formatMoney, formatNumber } from '@/lib/format';
import { serverApi } from '@/lib/server-api';
import { ForecastCard, SummaryCard } from './ai-cards';
import { ExportsPanel } from './exports-panel';
import { RangePicker } from './range-picker';
import { TrendChart } from './trend-chart';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

type Props = {
  params: Promise<{ storeId: string }>;
  searchParams: Promise<{ preset?: string; from?: string; to?: string }>;
};

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('analytics');
  return { title: t('title') };
}

export default async function AnalyticsPage({ params, searchParams }: Props) {
  const { storeId } = await params;
  const query = await searchParams;
  const [t, locale, store] = await Promise.all([
    getTranslations('analytics'),
    getLocale(),
    serverApi<StoreSummary>(`/v1/stores/${storeId}`),
  ]);

  if (!roleAllows(store.role, 'analytics.read')) {
    return <EmptyState icon={Lock} title={t('noAccessTitle')} body={t('noAccessBody')} />;
  }

  const custom =
    typeof query.from === 'string' &&
    typeof query.to === 'string' &&
    DAY.test(query.from) &&
    DAY.test(query.to);
  const preset: RangePreset | null = custom
    ? null
    : (RANGE_PRESETS as readonly string[]).includes(query.preset ?? '')
      ? (query.preset as RangePreset)
      : '30d';
  const search = custom
    ? `from=${query.from ?? ''}&to=${query.to ?? ''}`
    : `preset=${preset ?? '30d'}`;
  const [summary, exports, forecast, ai] = await Promise.all([
    serverApi<AnalyticsSummary>(`/v1/stores/${storeId}/analytics?${search}`),
    serverApi<ReportExport[]>(`/v1/stores/${storeId}/analytics/exports`),
    serverApi<Forecast>(`/v1/stores/${storeId}/analytics/forecast?metric=revenue&days=14`),
    serverApi<AiUsageToday>(`/v1/stores/${storeId}/ai/usage`),
  ]);

  const base = `/seller/stores/${storeId}/analytics`;
  const { kpis, previousKpis, range } = summary;
  const period = `${formatDay(range.from, locale)} – ${formatDay(range.to, locale)}`;
  const previous = `${formatDay(summary.previous.from, locale)} – ${formatDay(summary.previous.to, locale)}`;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="t-title">{t('title')}</h1>
        <p className="text-muted">
          {t('lead', { period })}{' '}
          <span className="t-small">({t('timezone', { zone: summary.timezone })})</span>
        </p>
      </div>

      <RangePicker
        key={`${range.from}:${range.to}`}
        base={base}
        active={preset}
        from={range.from}
        to={range.to}
        today={summary.today}
      />

      {summary.dataSource === 'SEED' ? (
        <Alert tone="warning" title={t('demoTitle')}>
          {t('demoBody')}
        </Alert>
      ) : null}

      {summary.dataSource === null ? (
        <EmptyState icon={ChartNoAxesColumn} title={t('emptyTitle')} body={t('emptyBody')} />
      ) : (
        <>
          <KpiTiles
            kpis={kpis}
            previous={previousKpis}
            previousLabel={previous}
            locale={locale}
            t={t}
          />

          <div className="grid gap-6 xl:grid-cols-2">
            <SummaryCard
              key={`${range.from}:${range.to}`}
              storeId={storeId}
              from={range.from}
              to={range.to}
              enabled={ai.enabled}
            />
            <ForecastCard forecast={forecast} />
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <TrendChart
              title={t('chartRevenue')}
              metric="revenue"
              series={summary.series}
              granularity={summary.granularity}
            />
            <TrendChart
              title={t('chartOrders')}
              metric="orders"
              series={summary.series}
              granularity={summary.granularity}
            />
          </div>

          <div className="grid gap-6 2xl:grid-cols-2">
            <section className="min-w-0">
              <h2 className="t-heading mb-3">{t('bestTitle')}</h2>
              <Case gem="emerald" className="p-5">
                <Tabs
                  label={t('bestTitle')}
                  tabs={[
                    {
                      id: 'units',
                      label: t('byUnits'),
                      content: (
                        <Ranking
                          rows={summary.bestSellers.byUnits}
                          measure="units"
                          storeId={storeId}
                          locale={locale}
                          empty={t('noSales')}
                          unitsLabel={t('units')}
                        />
                      ),
                    },
                    {
                      id: 'sales',
                      label: t('bySales'),
                      content: (
                        <Ranking
                          rows={summary.bestSellers.bySales}
                          measure="sales"
                          storeId={storeId}
                          locale={locale}
                          empty={t('noSales')}
                          unitsLabel={t('units')}
                        />
                      ),
                    },
                  ]}
                />
                <p className="t-small text-muted mt-3">{t('salesBeforeRefunds')}</p>
              </Case>
            </section>

            <section className="min-w-0">
              <h2 className="t-heading mb-3">{t('demandTitle')}</h2>
              <DemandTable rows={summary.mostDemanded} storeId={storeId} locale={locale} t={t} />
              <p className="t-small text-muted mt-2">
                {t('weights', {
                  views: summary.weights.views,
                  wishlists: summary.weights.wishlists,
                  enquiries: summary.weights.enquiries,
                })}
              </p>
            </section>
          </div>
        </>
      )}

      <ExportsPanel storeId={storeId} from={range.from} to={range.to} initial={exports} />

      <details className="t-small text-muted">
        <summary className="hl cursor-pointer font-medium">{t('definitionsTitle')}</summary>
        <ul className="mt-2 list-disc ps-5">
          <li>{t('defRevenue')}</li>
          <li>{t('defOrders')}</li>
          <li>{t('defCustomers')}</li>
          <li>{t('defDays')}</li>
        </ul>
      </details>
    </div>
  );
}

type T = Awaited<ReturnType<typeof getTranslations<'analytics'>>>;

/** The change against the previous period; the line under the tiles names that period. */
function Change({
  current,
  previous,
  goodWhenUp = true,
  t,
}: {
  current: number;
  previous: number;
  goodWhenUp?: boolean;
  t: T;
}) {
  const change = trend(current, previous);
  if (change.kind === 'flat') return <Badge icon={Minus}>{t('noChange')}</Badge>;
  if (change.kind === 'new') return <Badge tone="info">{t('newVsPrevious')}</Badge>;
  const good = (change.kind === 'up') === goodWhenUp;
  return (
    <Badge
      tone={good ? 'success' : 'danger'}
      icon={change.kind === 'up' ? ArrowUpRight : ArrowDownRight}
    >
      <Figure>{`${change.kind === 'up' ? '+' : '-'}${change.percent.toFixed(1)}%`}</Figure>
      <span className="sr-only">
        {change.kind === 'up' ? t('up') : t('down')} {t('vsPrevious')}
      </span>
    </Badge>
  );
}

function KpiTiles({
  kpis,
  previous,
  previousLabel,
  locale,
  t,
}: {
  kpis: AnalyticsKpis;
  previous: AnalyticsKpis;
  previousLabel: string;
  locale: string;
  t: T;
}) {
  const money = (minor: number) => <CountUp value={rupees(minor)} format="money" />;
  const count = (n: number) => <CountUp value={n} format="number" />;
  const main: {
    key: string;
    label: string;
    icon: LucideIcon;
    gem: 'gold' | 'jade' | 'rose' | 'emerald' | 'ruby';
    value: ReactNode;
    current: number;
    before: number;
  }[] = [
    {
      key: 'revenue',
      label: t('kpiRevenue'),
      icon: Wallet,
      gem: 'gold',
      value: money(kpis.revenueMinor),
      current: kpis.revenueMinor,
      before: previous.revenueMinor,
    },
    {
      key: 'orders',
      label: t('kpiOrders'),
      icon: ShoppingBag,
      gem: 'jade',
      value: count(kpis.orders),
      current: kpis.orders,
      before: previous.orders,
    },
    {
      key: 'aov',
      label: t('kpiAverage'),
      icon: Gem,
      gem: 'rose',
      value: money(kpis.averageOrderMinor),
      current: kpis.averageOrderMinor,
      before: previous.averageOrderMinor,
    },
    {
      key: 'new',
      label: t('kpiNewCustomers'),
      icon: Sparkles,
      gem: 'emerald',
      value: count(kpis.newCustomers),
      current: kpis.newCustomers,
      before: previous.newCustomers,
    },
  ];
  const minor: {
    label: string;
    icon: LucideIcon;
    value: string;
    current: number;
    before: number;
    goodWhenUp: boolean;
  }[] = [
    {
      label: t('kpiReturning'),
      icon: Users,
      value: formatNumber(kpis.returningCustomers, locale),
      current: kpis.returningCustomers,
      before: previous.returningCustomers,
      goodWhenUp: true,
    },
    {
      label: t('kpiItems'),
      icon: Package,
      value: formatNumber(kpis.itemsSold, locale),
      current: kpis.itemsSold,
      before: previous.itemsSold,
      goodWhenUp: true,
    },
    {
      label: t('kpiRefunds'),
      icon: Undo2,
      value: formatMoney(rupees(kpis.refundsMinor), locale),
      current: kpis.refundsMinor,
      before: previous.refundsMinor,
      goodWhenUp: false,
    },
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
        {main.map((tile) => (
          <StatTile
            key={tile.key}
            label={tile.label}
            icon={tile.icon}
            gem={tile.gem}
            value={<Figure>{tile.value}</Figure>}
            tag={<Change current={tile.current} previous={tile.before} t={t} />}
          />
        ))}
      </div>
      <ul className="grid gap-3 sm:grid-cols-3">
        {minor.map((item) => {
          const Icon = item.icon;
          return (
            <li
              key={item.label}
              className="glass flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3"
            >
              <Icon aria-hidden className="text-gold-text size-5" />
              <span className="text-muted t-small">{item.label}</span>
              <Figure className="font-semibold">{item.value}</Figure>
              <span className="ms-auto">
                <Change
                  current={item.current}
                  previous={item.before}
                  goodWhenUp={item.goodWhenUp}
                  t={t}
                />
              </span>
            </li>
          );
        })}
      </ul>
      <p className="t-small text-muted">{t('previousPeriod', { period: previousLabel })}</p>
    </div>
  );
}

const titleOf = (row: { titleEn: string; titleUr: string | null }, locale: string) =>
  locale === 'ur' && row.titleUr ? row.titleUr : row.titleEn;

/** A ranked list with a bar per product, scaled to the leader. Values are always printed. */
function Ranking({
  rows,
  measure,
  storeId,
  locale,
  empty,
  unitsLabel,
}: {
  rows: ProductFigure[];
  measure: 'units' | 'sales';
  storeId: string;
  locale: string;
  empty: string;
  unitsLabel: string;
}) {
  if (rows.length === 0) return <p className="text-muted py-4">{empty}</p>;
  const value = (r: ProductFigure) => (measure === 'units' ? r.units : r.salesMinor);
  const max = Math.max(...rows.map(value), 1);
  return (
    <ol className="flex flex-col gap-3 pt-3">
      {rows.map((row, i) => (
        <li key={row.productId}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <Link
              href={`/seller/stores/${storeId}/products/${row.productId}`}
              className="hl link min-w-0 truncate"
            >
              <span className="text-muted me-2">
                <Figure>{String(i + 1)}</Figure>
              </span>
              {titleOf(row, locale)}
            </Link>
            <span className="t-small text-muted flex gap-3">
              <span>
                <Figure>{formatNumber(row.units, locale)}</Figure> {unitsLabel}
              </span>
              <Figure className="text-ink font-medium">
                {formatMoney(rupees(row.salesMinor), locale)}
              </Figure>
            </span>
          </div>
          <div aria-hidden className="bg-sunken mt-1 h-2 rounded-full">
            <div
              className="bar-grow bg-chart h-2 rounded-full"
              style={{ width: `${String((value(row) / max) * 100)}%` }}
            />
          </div>
        </li>
      ))}
    </ol>
  );
}

function DemandTable({
  rows,
  storeId,
  locale,
  t,
}: {
  rows: DemandFigure[];
  storeId: string;
  locale: string;
  t: T;
}) {
  if (rows.length === 0) {
    return (
      <Case gem="jade" className="p-5">
        <p className="text-muted">{t('noDemand')}</p>
      </Case>
    );
  }
  return (
    <DataTable caption={t('demandCaption')} scrollLabel={t('demandTitle')}>
      <thead>
        <tr>
          <Th>{t('colProduct')}</Th>
          <Th numeric>{t('colViews')}</Th>
          <Th numeric>{t('colWishlists')}</Th>
          <Th numeric>{t('colEnquiries')}</Th>
          <Th numeric>{t('colScore')}</Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.productId} className="data-row">
            <Td>
              <Link
                href={`/seller/stores/${storeId}/products/${row.productId}`}
                className="hl link"
              >
                {titleOf(row, locale)}
              </Link>
            </Td>
            <Td numeric>
              <Figure>{formatNumber(row.views, locale)}</Figure>
            </Td>
            <Td numeric>
              <Figure>{formatNumber(row.wishlists, locale)}</Figure>
            </Td>
            <Td numeric>
              <Figure>{formatNumber(row.enquiries, locale)}</Figure>
            </Td>
            <Td numeric>
              <Figure className="font-semibold">{formatNumber(row.score, locale)}</Figure>
            </Td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}
