import {
  DEMAND_WEIGHTS,
  granularityFor,
  previousRange,
  type AnalyticsKpis,
  type AnalyticsPoint,
  type AnalyticsRange,
  type AnalyticsSummary,
  type DataSource,
  type DemandFigure,
  type Granularity,
  type ProductFigure,
} from '@zewarhub/contracts';
import type { TenantTx } from '../../platform/tenancy/tenant-db.js';

/** How many products each ranking lists. */
export const TOP_PRODUCTS = 10;

export interface StoreClock {
  name: string;
  currency: string;
  timezone: string;
  today: string;
}

export async function storeClock(tx: TenantTx, storeId: string): Promise<StoreClock | null> {
  const rows = await tx.$queryRaw<StoreClock[]>`
    SELECT name, currency, timezone, to_char(now() AT TIME ZONE timezone, 'YYYY-MM-DD') AS today
      FROM stores WHERE id = ${storeId}::uuid`;
  return rows[0] ?? null;
}

/**
 * Real sales win whenever there are any; demo rows are shown only to a store with no real ones,
 * and never in production. The two are never added together.
 */
export async function chooseSource(
  tx: TenantTx,
  storeId: string,
  allowSeed: boolean,
): Promise<DataSource | null> {
  const rows = await tx.$queryRaw<{ data_source: DataSource }[]>`
    SELECT DISTINCT data_source FROM store_daily_metrics WHERE store_id = ${storeId}::uuid`;
  const sources = new Set(rows.map((r) => r.data_source));
  if (sources.has('CHECKOUT')) return 'CHECKOUT';
  if (allowSeed && sources.has('SEED')) return 'SEED';
  return null;
}

const ZERO_KPIS: AnalyticsKpis = {
  revenueMinor: 0,
  grossMinor: 0,
  refundsMinor: 0,
  orders: 0,
  averageOrderMinor: 0,
  itemsSold: 0,
  newCustomers: 0,
  returningCustomers: 0,
};

/** The definitions from plan section 8, in one place. */
export async function kpis(
  tx: TenantTx,
  storeId: string,
  source: DataSource,
  range: AnalyticsRange,
): Promise<AnalyticsKpis> {
  const [totals] = await tx.$queryRaw<
    { gross: bigint; refunds: bigint; orders: bigint; items: bigint; fresh: bigint }[]
  >`
    SELECT COALESCE(SUM(gross_minor), 0)::bigint AS gross,
           COALESCE(SUM(refunds_minor), 0)::bigint AS refunds,
           COALESCE(SUM(orders), 0)::bigint AS orders,
           COALESCE(SUM(items_sold), 0)::bigint AS items,
           COALESCE(SUM(new_customers), 0)::bigint AS fresh
      FROM store_daily_metrics
     WHERE store_id = ${storeId}::uuid AND data_source = ${source}::"DataSource"
       AND day BETWEEN ${range.from}::date AND ${range.to}::date`;
  if (!totals) return ZERO_KPIS;

  // Every customer who paid in the range is either new (first paid order here falls in it) or
  // returning (paid here before it), so returning is the distinct count minus the new ones. The
  // count reads only the covering index over paid orders in the range.
  const [distinct] = await tx.$queryRaw<{ customers: bigint }[]>`
    SELECT COUNT(DISTINCT so.customer_id)::bigint AS customers
      FROM store_orders so, stores s
     WHERE s.id = ${storeId}::uuid AND so.store_id = s.id
       AND so.data_source = ${source}::"DataSource" AND so.paid_at IS NOT NULL
       AND so.paid_at >= (${range.from}::date)::timestamp AT TIME ZONE s.timezone
       AND so.paid_at < (${range.to}::date + 1)::timestamp AT TIME ZONE s.timezone`;

  const gross = Number(totals.gross);
  const refunds = Number(totals.refunds);
  const orders = Number(totals.orders);
  const revenue = gross - refunds;
  const fresh = Number(totals.fresh);
  return {
    revenueMinor: revenue,
    grossMinor: gross,
    refundsMinor: refunds,
    orders,
    averageOrderMinor: orders === 0 ? 0 : Math.round(revenue / orders),
    itemsSold: Number(totals.items),
    newCustomers: fresh,
    returningCustomers: Math.max(0, Number(distinct?.customers ?? 0) - fresh),
  };
}

/** Revenue and orders per bucket, with empty buckets as zero so a chart has no gaps. */
export async function series(
  tx: TenantTx,
  storeId: string,
  source: DataSource,
  range: AnalyticsRange,
  granularity: Granularity,
): Promise<AnalyticsPoint[]> {
  const rows = await tx.$queryRaw<{ start: string; revenue: bigint; orders: bigint }[]>`
    SELECT to_char(GREATEST(date_trunc(${granularity}::text, d)::date, ${range.from}::date), 'YYYY-MM-DD') AS start,
           COALESCE(SUM(m.gross_minor - m.refunds_minor), 0)::bigint AS revenue,
           COALESCE(SUM(m.orders), 0)::bigint AS orders
      FROM generate_series(${range.from}::date, ${range.to}::date, interval '1 day') AS d
      LEFT JOIN store_daily_metrics m
        ON m.store_id = ${storeId}::uuid AND m.data_source = ${source}::"DataSource" AND m.day = d::date
     GROUP BY 1 ORDER BY 1`;
  return rows.map((r) => ({
    start: r.start,
    revenueMinor: Number(r.revenue),
    orders: Number(r.orders),
  }));
}

interface ProductRow {
  product_id: string;
  title_en: string;
  title_ur: string | null;
  units: bigint;
  sales: bigint;
  views: bigint;
  wishlists: bigint;
  enquiries: bigint;
}

/**
 * Per-product totals for the range, ranked in the database. Titles come from the catalogue, or
 * from what was sold if the product has since been deleted.
 */
async function products(
  tx: TenantTx,
  storeId: string,
  source: DataSource,
  range: AnalyticsRange,
  order: 'units' | 'sales' | 'demand',
): Promise<ProductRow[]> {
  const rows = await tx.$queryRaw<ProductRow[]>`
    WITH totals AS (
      SELECT product_id, SUM(units)::bigint AS units, SUM(sales_minor)::bigint AS sales,
             SUM(views)::bigint AS views, SUM(wishlists)::bigint AS wishlists,
             SUM(enquiries)::bigint AS enquiries
        FROM product_daily_metrics
       WHERE store_id = ${storeId}::uuid AND data_source = ${source}::"DataSource"
         AND day BETWEEN ${range.from}::date AND ${range.to}::date
       GROUP BY product_id
    ),
    ranked AS (
      SELECT * FROM totals
       WHERE CASE ${order}::text WHEN 'demand' THEN views + wishlists + enquiries > 0 ELSE units > 0 END
       ORDER BY CASE ${order}::text
                  WHEN 'units' THEN units
                  WHEN 'sales' THEN sales
                  ELSE views * ${DEMAND_WEIGHTS.views}::int + wishlists * ${DEMAND_WEIGHTS.wishlists}::int
                       + enquiries * ${DEMAND_WEIGHTS.enquiries}::int
                END DESC,
                product_id
       LIMIT ${TOP_PRODUCTS}::int
    )
    SELECT r.*, COALESCE(p.title_en, sold.title_en, '') AS title_en,
           COALESCE(p.title_ur, sold.title_ur) AS title_ur
      FROM ranked r
      LEFT JOIN products p ON p.id = r.product_id AND p.store_id = ${storeId}::uuid
      LEFT JOIN LATERAL (
        SELECT i.title_en, i.title_ur FROM store_order_items i
         WHERE p.id IS NULL AND i.store_id = ${storeId}::uuid AND i.product_id = r.product_id
         LIMIT 1
      ) sold ON true`;
  // The join can reorder rows, so rank again by the same rule.
  const key = (r: ProductRow) =>
    order === 'units' ? Number(r.units) : order === 'sales' ? Number(r.sales) : demandScore(r);
  return rows.sort((a, b) => key(b) - key(a) || a.product_id.localeCompare(b.product_id));
}

const demandScore = (r: Pick<ProductRow, 'views' | 'wishlists' | 'enquiries'>) =>
  Number(r.views) * DEMAND_WEIGHTS.views +
  Number(r.wishlists) * DEMAND_WEIGHTS.wishlists +
  Number(r.enquiries) * DEMAND_WEIGHTS.enquiries;

const productFigure = (r: ProductRow): ProductFigure => ({
  productId: r.product_id,
  titleEn: r.title_en,
  titleUr: r.title_ur,
  units: Number(r.units),
  salesMinor: Number(r.sales),
});

const demandFigure = (r: ProductRow): DemandFigure => ({
  productId: r.product_id,
  titleEn: r.title_en,
  titleUr: r.title_ur,
  views: Number(r.views),
  wishlists: Number(r.wishlists),
  enquiries: Number(r.enquiries),
  score: demandScore(r),
});

export async function summary(
  tx: TenantTx,
  storeId: string,
  clock: StoreClock,
  range: AnalyticsRange,
  source: DataSource | null,
): Promise<AnalyticsSummary> {
  const previous = previousRange(range);
  const granularity = granularityFor(range);
  const base = {
    currency: clock.currency,
    timezone: clock.timezone,
    today: clock.today,
    range,
    previous,
    granularity,
    weights: DEMAND_WEIGHTS,
  };
  if (!source) {
    return {
      ...base,
      dataSource: null,
      kpis: ZERO_KPIS,
      previousKpis: ZERO_KPIS,
      series: [],
      bestSellers: { byUnits: [], bySales: [] },
      mostDemanded: [],
    };
  }
  // One transaction, so the queries run one after another on its connection.
  const current = await kpis(tx, storeId, source, range);
  const before = await kpis(tx, storeId, source, previous);
  const points = await series(tx, storeId, source, range, granularity);
  const byUnits = await products(tx, storeId, source, range, 'units');
  const bySales = await products(tx, storeId, source, range, 'sales');
  const demanded = await products(tx, storeId, source, range, 'demand');
  return {
    ...base,
    dataSource: source,
    kpis: current,
    previousKpis: before,
    series: points,
    bestSellers: { byUnits: byUnits.map(productFigure), bySales: bySales.map(productFigure) },
    mostDemanded: demanded.map(demandFigure),
  };
}

export interface DailyRow {
  day: string;
  grossMinor: number;
  refundsMinor: number;
  revenueMinor: number;
  orders: number;
  itemsSold: number;
  newCustomers: number;
  views: number;
  wishlists: number;
  enquiries: number;
}

/** Every day of the range, empty days included, for the daily CSV. */
export async function dailyRows(
  tx: TenantTx,
  storeId: string,
  source: DataSource,
  range: AnalyticsRange,
): Promise<DailyRow[]> {
  const rows = await tx.$queryRaw<
    {
      day: string;
      gross: bigint;
      refunds: bigint;
      orders: number;
      items: number;
      fresh: number;
      views: number;
      wishlists: number;
      enquiries: number;
    }[]
  >`
    SELECT to_char(d, 'YYYY-MM-DD') AS day,
           COALESCE(m.gross_minor, 0)::bigint AS gross, COALESCE(m.refunds_minor, 0)::bigint AS refunds,
           COALESCE(m.orders, 0) AS orders, COALESCE(m.items_sold, 0) AS items,
           COALESCE(m.new_customers, 0) AS fresh, COALESCE(m.views, 0) AS views,
           COALESCE(m.wishlists, 0) AS wishlists, COALESCE(m.enquiries, 0) AS enquiries
      FROM generate_series(${range.from}::date, ${range.to}::date, interval '1 day') AS d
      LEFT JOIN store_daily_metrics m
        ON m.store_id = ${storeId}::uuid AND m.data_source = ${source}::"DataSource" AND m.day = d::date
     ORDER BY d`;
  return rows.map((r) => ({
    day: r.day,
    grossMinor: Number(r.gross),
    refundsMinor: Number(r.refunds),
    revenueMinor: Number(r.gross) - Number(r.refunds),
    orders: r.orders,
    itemsSold: r.items,
    newCustomers: r.fresh,
    views: r.views,
    wishlists: r.wishlists,
    enquiries: r.enquiries,
  }));
}
