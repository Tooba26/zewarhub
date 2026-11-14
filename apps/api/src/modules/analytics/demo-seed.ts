import { addDays } from '@zewarhub/contracts';
import type { TenantDb, TenantTx } from '../../platform/tenancy/tenant-db.js';
import { rebuildRollups } from './rollups.js';

export interface SeedOptions {
  storeId: string;
  /** How many days of history, ending on `until`. */
  days: number;
  /** The last day, in the store's own dates. Defaults to the store's today. */
  until?: string | undefined;
  /** Same seed, same products: same data. Between -1 and 1. */
  seed: number;
}

export interface SeedResult {
  from: string;
  to: string;
  customers: number;
  orders: number;
  items: number;
  refunds: number;
  demandEvents: number;
}

export class SeedRefused extends Error {}

const DEFAULT_COMMISSION_BPS = 500;

/**
 * Fills one store with demo sales and demand, marked `SEED`, then rebuilds its daily totals. Runs
 * again cleanly: earlier demo rows for the store are removed first, and real rows are never
 * touched.
 *
 * Everything is generated inside PostgreSQL with `generate_series`, so a year of orders costs the
 * API process almost no memory. `setseed` makes the output repeatable: every random draw reads
 * its rows in an explicit order (`ORDER BY ... OFFSET 0`), so the query plan cannot change it.
 */
export async function seedDemoData(
  tenantDb: TenantDb,
  options: SeedOptions,
  production: boolean,
): Promise<SeedResult> {
  if (production) throw new SeedRefused('Demo data is never generated in production.');
  if (!Number.isInteger(options.days) || options.days < 1 || options.days > 730) {
    throw new SeedRefused('Days must be a whole number from 1 to 730.');
  }
  if (options.seed < -1 || options.seed > 1) throw new SeedRefused('Seed must be from -1 to 1.');

  return tenantDb.system('analytics.seed-demo', async (tx) => {
    const store = await tx.$queryRaw<{ today: string; timezone: string; currency: string }[]>`
      SELECT to_char(now() AT TIME ZONE timezone, 'YYYY-MM-DD') AS today, timezone, currency
        FROM stores WHERE id = ${options.storeId}::uuid`;
    const clock = store[0];
    if (!clock) throw new SeedRefused('No such store.');
    const to = options.until ?? clock.today;
    const from = addDays(to, -(options.days - 1));

    await tx.$executeRaw`SET LOCAL max_parallel_workers_per_gather = 0`;
    await tx.$executeRaw`SELECT setseed(${options.seed}::float8)`;

    await clearSeed(tx, options.storeId);
    const variants = await stageVariants(tx, options.storeId);
    if (variants === 0) {
      throw new SeedRefused('Add at least one product with a price before generating demo data.');
    }

    const pool = Math.min(400, Math.max(15, Math.round(options.days * 0.8)));
    await stageCustomers(tx, pool);
    await stageOrders(tx, from, to, clock.timezone, pool);
    await stageItems(tx, variants);
    const counts = await writeSales(tx, options.storeId, clock.currency);
    const refunds = await writeRefunds(tx, options.storeId, to, clock.timezone);
    const demandEvents = await writeDemand(tx, options.storeId, from, to, clock.timezone);

    // Refunds can land after `to`, but never after today, so rebuild up to whichever is later.
    const rebuildTo = clock.today > to ? clock.today : to;
    await rebuildRollups(tx, options.storeId, from, rebuildTo);

    return { from, to, ...counts, refunds, demandEvents };
  });
}

async function clearSeed(tx: TenantTx, storeId: string): Promise<void> {
  // Removing the whole orders cascades to their store orders, items, refunds and payments. Demo
  // orders are always for a single store, so nothing of another store's goes with them.
  await tx.$executeRaw`
    DELETE FROM orders WHERE id IN (
      SELECT order_id FROM store_orders WHERE store_id = ${storeId}::uuid AND data_source = 'SEED')`;
  await tx.$executeRaw`
    DELETE FROM demand_events WHERE store_id = ${storeId}::uuid AND data_source = 'SEED'`;
  await tx.$executeRaw`
    DELETE FROM store_daily_metrics WHERE store_id = ${storeId}::uuid AND data_source = 'SEED'`;
  await tx.$executeRaw`
    DELETE FROM product_daily_metrics WHERE store_id = ${storeId}::uuid AND data_source = 'SEED'`;
  await tx.$executeRaw`
    DELETE FROM customers c WHERE c.data_source = 'SEED'
       AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id)`;
}

/** Priced variants, numbered, each product with a popularity so some sell far more than others. */
async function stageVariants(tx: TenantTx, storeId: string): Promise<number> {
  await tx.$executeRaw`
    CREATE TEMP TABLE seed_products ON COMMIT DROP AS
    SELECT product_id, power(random(), 1.6) AS popularity
      FROM (
        SELECT p.id AS product_id
          FROM products p
         WHERE p.store_id = ${storeId}::uuid AND p.status <> 'ARCHIVED'
           AND EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.price_minor > 0)
         ORDER BY p.id OFFSET 0
      ) ordered`;
  await tx.$executeRaw`
    CREATE TEMP TABLE seed_variants ON COMMIT DROP AS
    SELECT row_number() OVER (ORDER BY sp.popularity DESC, v.id) AS n,
           v.id AS variant_id, v.product_id, v.sku, p.title_en, p.title_ur, v.price_minor
      FROM product_variants v
      JOIN products p ON p.id = v.product_id
      JOIN seed_products sp ON sp.product_id = v.product_id
     WHERE v.price_minor > 0`;
  const [row] = await tx.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM seed_variants`;
  return Number(row?.n ?? 0);
}

async function stageCustomers(tx: TenantTx, count: number): Promise<void> {
  await tx.$executeRaw`
    CREATE TEMP TABLE seed_customers ON COMMIT DROP AS
    SELECT g AS n, uuidv7() AS id FROM generate_series(1, ${count}::int) AS g`;
}

/**
 * Orders per day grow over the range, with busier weekends and the wedding season (November to
 * February). Frequent customers are picked more often, so some return and most buy once.
 */
async function stageOrders(
  tx: TenantTx,
  from: string,
  to: string,
  timezone: string,
  customers: number,
): Promise<void> {
  await tx.$executeRaw`
    CREATE TEMP TABLE seed_orders ON COMMIT DROP AS
    WITH days AS (
      SELECT d::date AS day,
             floor(random() * 2 * (1.5 + 2.5 * (d::date - ${from}::date)::float8 / GREATEST(1, ${to}::date - ${from}::date))
               * CASE WHEN extract(isodow FROM d) IN (6, 7) THEN 1.35 ELSE 1 END
               * CASE WHEN extract(month FROM d) IN (11, 12, 1, 2) THEN 1.3 ELSE 1 END)::int AS n
        FROM generate_series(${from}::date, ${to}::date, interval '1 day') AS d
    ),
    raw AS (
      SELECT uuidv7() AS order_id, uuidv7() AS store_order_id, days.day,
             1 + floor(${customers}::int * power(random(), 1.8))::int AS customer_n,
             ((days.day + time '10:00' + random() * interval '12 hours')::timestamp
               AT TIME ZONE ${timezone}::text) AS placed_at,
             random() AS fate,
             1 + (random() < 0.35)::int + (random() < 0.1)::int AS lines
        FROM days CROSS JOIN LATERAL generate_series(1, days.n)
    )
    SELECT raw.*, c.id AS customer_id,
           CASE
             WHEN raw.fate < 0.04 THEN 'CANCELLED'
             WHEN raw.day >= ${to}::date - 1 AND raw.fate < 0.3 THEN 'PENDING'
             WHEN raw.day >= ${to}::date - 3 THEN 'PAID'
             WHEN raw.day >= ${to}::date - 9 THEN 'SHIPPED'
             ELSE 'DELIVERED'
           END::"StoreOrderStatus" AS status
      FROM raw JOIN seed_customers c ON c.n = raw.customer_n`;
  await tx.$executeRaw`
    ALTER TABLE seed_orders ADD COLUMN paid_at timestamptz`;
  await tx.$executeRaw`
    UPDATE seed_orders SET paid_at = placed_at + random() * interval '20 minutes'
     WHERE status NOT IN ('PENDING', 'CANCELLED')`;
  // Nothing in the future: today only has the orders placed so far.
  await tx.$executeRaw`DELETE FROM seed_orders WHERE COALESCE(paid_at, placed_at) > now()`;
}

async function stageItems(tx: TenantTx, variants: number): Promise<void> {
  await tx.$executeRaw`
    CREATE TEMP TABLE seed_items ON COMMIT DROP AS
    WITH picks AS (
      SELECT o.store_order_id,
             1 + floor(${variants}::int * power(random(), 1.5))::int AS variant_n,
             1 + (random() < 0.15)::int AS quantity
        FROM seed_orders o CROSS JOIN LATERAL generate_series(1, o.lines)
    )
    SELECT picks.store_order_id, v.product_id, v.variant_id, v.sku, v.title_en, v.title_ur,
           v.price_minor AS unit_price_minor, picks.quantity,
           v.price_minor * picks.quantity AS line_total_minor
      FROM picks JOIN seed_variants v ON v.n = picks.variant_n`;
}

async function writeSales(
  tx: TenantTx,
  storeId: string,
  currency: string,
): Promise<{ customers: number; orders: number; items: number }> {
  // Only the customers some order picked.
  const customers = await tx.$executeRaw`
    INSERT INTO customers (id, data_source, display_name)
    SELECT id, 'SEED', 'Demo customer ' || lpad(n::text, 3, '0') FROM seed_customers c
     WHERE EXISTS (SELECT 1 FROM seed_orders o WHERE o.customer_id = c.id)`;
  await tx.$executeRaw`
    CREATE TEMP TABLE seed_totals ON COMMIT DROP AS
    SELECT store_order_id, SUM(line_total_minor)::bigint AS subtotal
      FROM seed_items GROUP BY store_order_id`;
  await tx.$executeRaw`
    INSERT INTO orders (id, customer_id, data_source, currency, total_minor, placed_at)
    SELECT o.order_id, o.customer_id, 'SEED', ${currency}::text, t.subtotal, o.placed_at
      FROM seed_orders o JOIN seed_totals t USING (store_order_id)`;
  await tx.$executeRaw`
    INSERT INTO payments (order_id, data_source, status, provider, amount_minor, currency, created_at, paid_at)
    SELECT o.order_id, 'SEED', 'SUCCEEDED', 'demo', t.subtotal, ${currency}::text, o.placed_at, o.paid_at
      FROM seed_orders o JOIN seed_totals t USING (store_order_id) WHERE o.paid_at IS NOT NULL`;
  const orders = await tx.$executeRaw`
    INSERT INTO store_orders
      (id, order_id, store_id, customer_id, data_source, status, currency, subtotal_minor,
       commission_bps, commission_minor, placed_at, paid_at)
    SELECT o.store_order_id, o.order_id, ${storeId}::uuid, o.customer_id, 'SEED', o.status,
           ${currency}::text, t.subtotal, ${DEFAULT_COMMISSION_BPS}::int,
           round(t.subtotal * ${DEFAULT_COMMISSION_BPS}::int / 10000.0)::bigint, o.placed_at, o.paid_at
      FROM seed_orders o JOIN seed_totals t USING (store_order_id)`;
  const items = await tx.$executeRaw`
    INSERT INTO store_order_items
      (store_order_id, store_id, product_id, variant_id, sku, title_en, title_ur,
       unit_price_minor, quantity, line_total_minor)
    SELECT store_order_id, ${storeId}::uuid, product_id, variant_id, sku, title_en, title_ur,
           unit_price_minor, quantity, line_total_minor
      FROM seed_items`;
  return { customers, orders, items };
}

/**
 * About one delivered order in twenty gets a refund a few days later: most in full (the order
 * becomes REFUNDED), some for half. A refund never lands after today.
 */
async function writeRefunds(
  tx: TenantTx,
  storeId: string,
  to: string,
  timezone: string,
): Promise<number> {
  await tx.$executeRaw`
    CREATE TEMP TABLE seed_refunds ON COMMIT DROP AS
    SELECT so.id AS store_order_id,
           CASE WHEN random() < 0.7 THEN so.subtotal_minor ELSE GREATEST(1, so.subtotal_minor / 2) END AS amount,
           so.paid_at + (2 + floor(random() * 9)) * interval '1 day' AS refunded_at
      FROM (
        SELECT id, subtotal_minor, paid_at FROM store_orders
         WHERE store_id = ${storeId}::uuid AND data_source = 'SEED' AND status = 'DELIVERED'
           AND subtotal_minor > 0
         ORDER BY placed_at, id OFFSET 0
      ) so
     WHERE random() < 0.05`;
  await tx.$executeRaw`
    DELETE FROM seed_refunds
     WHERE refunded_at >= LEAST(now(), (${to}::date + 1)::timestamp AT TIME ZONE ${timezone}::text)`;
  const refunds = await tx.$executeRaw`
    INSERT INTO refunds (store_order_id, store_id, data_source, amount_minor, reason, refunded_at)
    SELECT store_order_id, ${storeId}::uuid, 'SEED', amount, 'Demo refund', refunded_at
      FROM seed_refunds`;
  await tx.$executeRaw`
    UPDATE store_orders so SET status = 'REFUNDED'
      FROM seed_refunds r
     WHERE so.id = r.store_order_id AND so.store_id = ${storeId}::uuid AND r.amount = so.subtotal_minor`;
  return refunds;
}

/** Views every day, wishlists now and then, enquiries rarely, all led by popularity. */
async function writeDemand(
  tx: TenantTx,
  storeId: string,
  from: string,
  to: string,
  timezone: string,
): Promise<number> {
  return tx.$executeRaw`
    WITH per_day AS (
      SELECT product_id, day,
             floor(random() * (1 + 14 * popularity))::int AS views,
             floor(random() * random() * (1 + 4 * popularity))::int AS wishlists,
             (random() < 0.03 + 0.12 * popularity)::int AS enquiries
        FROM (
          SELECT p.product_id, p.popularity, d::date AS day
            FROM seed_products p
           CROSS JOIN generate_series(${from}::date, ${to}::date, interval '1 day') AS d
           ORDER BY p.product_id, d OFFSET 0
        ) grid
    ),
    events AS (
      SELECT product_id, day, 'VIEW'::"DemandKind" AS kind FROM per_day, generate_series(1, views)
      UNION ALL
      SELECT product_id, day, 'WISHLIST' FROM per_day, generate_series(1, wishlists)
      UNION ALL
      SELECT product_id, day, 'ENQUIRY' FROM per_day, generate_series(1, enquiries)
    )
    INSERT INTO demand_events (store_id, product_id, kind, data_source, occurred_at)
    SELECT ${storeId}::uuid, product_id, kind, 'SEED', occurred_at
      FROM (
        SELECT product_id, kind,
               (day + random() * interval '24 hours')::timestamp AT TIME ZONE ${timezone}::text AS occurred_at
          FROM events
      ) timed
     WHERE occurred_at < now()`;
}
