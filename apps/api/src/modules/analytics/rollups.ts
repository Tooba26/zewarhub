import type { TenantTx } from '../../platform/tenancy/tenant-db.js';

/**
 * Rebuilds the daily totals for one store over a range of its local days, from the order, refund
 * and demand rows. Reports read only these totals, so a dashboard costs one row per day however
 * many orders there are.
 *
 * Everything happens in PostgreSQL: no order rows are loaded into Node. The work is proportional
 * to the rows inside the range (plus one index probe per customer for "new or returning"), never
 * to the store's whole history, so checkout can later refresh just the days it touched.
 *
 * Must run on the platform path: stores cannot write totals.
 */
export async function rebuildRollups(
  tx: TenantTx,
  storeId: string,
  from: string,
  to: string,
): Promise<void> {
  // Two rebuilds of one store at once would both delete and then both insert.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('rollup:' || ${storeId}))`;

  await tx.$executeRaw`
    DELETE FROM store_daily_metrics
     WHERE store_id = ${storeId}::uuid AND day BETWEEN ${from}::date AND ${to}::date`;
  await tx.$executeRaw`
    DELETE FROM product_daily_metrics
     WHERE store_id = ${storeId}::uuid AND day BETWEEN ${from}::date AND ${to}::date`;

  await tx.$executeRaw`
    WITH b AS (
      SELECT s.timezone AS z,
             (${from}::date)::timestamp AT TIME ZONE s.timezone AS lo,
             (${to}::date + 1)::timestamp AT TIME ZONE s.timezone AS hi
        FROM stores s WHERE s.id = ${storeId}::uuid
    ),
    sales AS (
      SELECT so.data_source, (so.paid_at AT TIME ZONE b.z)::date AS day,
             SUM(so.subtotal_minor) AS gross, COUNT(*) AS orders
        FROM store_orders so, b
       WHERE so.store_id = ${storeId}::uuid AND so.paid_at >= b.lo AND so.paid_at < b.hi
       GROUP BY 1, 2
    ),
    items AS (
      SELECT so.data_source, (so.paid_at AT TIME ZONE b.z)::date AS day, SUM(i.quantity) AS units
        FROM store_orders so
        JOIN store_order_items i ON i.store_order_id = so.id AND i.store_id = so.store_id, b
       WHERE so.store_id = ${storeId}::uuid AND so.paid_at >= b.lo AND so.paid_at < b.hi
       GROUP BY 1, 2
    ),
    refunded AS (
      SELECT r.data_source, (r.refunded_at AT TIME ZONE b.z)::date AS day, SUM(r.amount_minor) AS amount
        FROM refunds r, b
       WHERE r.store_id = ${storeId}::uuid AND r.refunded_at >= b.lo AND r.refunded_at < b.hi
       GROUP BY 1, 2
    ),
    -- A customer is new on the day of their first paid order at this store: the first in the
    -- range, with nothing paid before it.
    firsts AS (
      SELECT f.data_source, (f.first_paid AT TIME ZONE b.z)::date AS day, COUNT(*) AS customers
        FROM (
          SELECT so.data_source, so.customer_id, MIN(so.paid_at) AS first_paid
            FROM store_orders so, b
           WHERE so.store_id = ${storeId}::uuid AND so.paid_at >= b.lo AND so.paid_at < b.hi
           GROUP BY 1, 2
        ) f, b
       WHERE NOT EXISTS (
         SELECT 1 FROM store_orders e
          WHERE e.store_id = ${storeId}::uuid AND e.data_source = f.data_source
            AND e.customer_id = f.customer_id AND e.paid_at IS NOT NULL AND e.paid_at < b.lo
       )
       GROUP BY 1, 2
    ),
    demand AS (
      SELECT d.data_source, (d.occurred_at AT TIME ZONE b.z)::date AS day,
             COUNT(*) FILTER (WHERE d.kind = 'VIEW') AS views,
             COUNT(*) FILTER (WHERE d.kind = 'WISHLIST') AS wishlists,
             COUNT(*) FILTER (WHERE d.kind = 'ENQUIRY') AS enquiries
        FROM demand_events d, b
       WHERE d.store_id = ${storeId}::uuid AND d.occurred_at >= b.lo AND d.occurred_at < b.hi
       GROUP BY 1, 2
    )
    INSERT INTO store_daily_metrics
      (store_id, data_source, day, gross_minor, refunds_minor, orders, items_sold, new_customers,
       views, wishlists, enquiries)
    SELECT ${storeId}::uuid, data_source, day, SUM(gross), SUM(refunds), SUM(orders), SUM(units),
           SUM(customers), SUM(views), SUM(wishlists), SUM(enquiries)
      FROM (
        SELECT data_source, day, gross, 0 AS refunds, orders, 0 AS units, 0 AS customers,
               0 AS views, 0 AS wishlists, 0 AS enquiries FROM sales
        UNION ALL SELECT data_source, day, 0, 0, 0, units, 0, 0, 0, 0 FROM items
        UNION ALL SELECT data_source, day, 0, amount, 0, 0, 0, 0, 0, 0 FROM refunded
        UNION ALL SELECT data_source, day, 0, 0, 0, 0, customers, 0, 0, 0 FROM firsts
        UNION ALL SELECT data_source, day, 0, 0, 0, 0, 0, views, wishlists, enquiries FROM demand
      ) parts
     GROUP BY data_source, day`;

  await tx.$executeRaw`
    WITH b AS (
      SELECT s.timezone AS z,
             (${from}::date)::timestamp AT TIME ZONE s.timezone AS lo,
             (${to}::date + 1)::timestamp AT TIME ZONE s.timezone AS hi
        FROM stores s WHERE s.id = ${storeId}::uuid
    ),
    sold AS (
      SELECT so.data_source, (so.paid_at AT TIME ZONE b.z)::date AS day, i.product_id,
             SUM(i.quantity) AS units, SUM(i.line_total_minor) AS sales
        FROM store_orders so
        JOIN store_order_items i ON i.store_order_id = so.id AND i.store_id = so.store_id, b
       WHERE so.store_id = ${storeId}::uuid AND so.paid_at >= b.lo AND so.paid_at < b.hi
         AND i.product_id IS NOT NULL
       GROUP BY 1, 2, 3
    ),
    demand AS (
      SELECT d.data_source, (d.occurred_at AT TIME ZONE b.z)::date AS day, d.product_id,
             COUNT(*) FILTER (WHERE d.kind = 'VIEW') AS views,
             COUNT(*) FILTER (WHERE d.kind = 'WISHLIST') AS wishlists,
             COUNT(*) FILTER (WHERE d.kind = 'ENQUIRY') AS enquiries
        FROM demand_events d, b
       WHERE d.store_id = ${storeId}::uuid AND d.occurred_at >= b.lo AND d.occurred_at < b.hi
       GROUP BY 1, 2, 3
    )
    INSERT INTO product_daily_metrics
      (store_id, data_source, day, product_id, units, sales_minor, views, wishlists, enquiries)
    SELECT ${storeId}::uuid, data_source, day, product_id, SUM(units), SUM(sales), SUM(views),
           SUM(wishlists), SUM(enquiries)
      FROM (
        SELECT data_source, day, product_id, units, sales, 0 AS views, 0 AS wishlists,
               0 AS enquiries FROM sold
        UNION ALL SELECT data_source, day, product_id, 0, 0, views, wishlists, enquiries FROM demand
      ) parts
     GROUP BY data_source, day, product_id`;
}
