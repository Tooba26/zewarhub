import { Readable } from 'node:stream';
import { csvCell, type AnalyticsRange, type DataSource } from '@zewarhub/contracts';
import type { TenantDb } from '../../platform/tenancy/tenant-db.js';
import { reportCopy } from './pdf/report-copy.js';
import { dailyRows } from './report-data.js';

/** Sub-orders read per query. Each batch is its own short transaction. */
export const ORDER_BATCH = 500;

/** Excel needs the byte-order mark to read UTF-8, which Urdu titles require. */
const BOM = '\uFEFF';

const line = (cells: (string | number | null)[]) => `${cells.map(csvCell).join(',')}\r\n`;

/** Minor units as a plain decimal ("1250.00"), which every spreadsheet reads as a number. */
export const decimal = (minor: number | bigint) => {
  const value = BigInt(minor);
  const sign = value < 0n ? '-' : '';
  const abs = value < 0n ? -value : value;
  return `${sign}${String(abs / 100n)}.${String(abs % 100n).padStart(2, '0')}`;
};

interface OrderLine {
  id: string;
  placed_local: string;
  paid_local: string | null;
  status: string;
  customer_ref: string;
  placed_at: Date;
  sku: string | null;
  title_en: string;
  quantity: number;
  unit_price_minor: bigint;
  line_total_minor: bigint;
  subtotal_minor: bigint;
  refunds_minor: bigint;
  currency: string;
}

export interface CsvStream {
  stream: Readable;
  /** Data rows written, known once the stream has ended. */
  rows: () => number;
}

/**
 * Every item line of every order placed in the range, oldest first, for one data source. Orders
 * are read in keyset batches ordered by (placed_at, id), so memory stays flat however many there
 * are, and no transaction stays open while the file uploads. Customers appear as a short
 * pseudonymous reference, never by name.
 */
export function ordersCsv(
  tenantDb: TenantDb,
  storeId: string,
  range: AnalyticsRange,
  source: DataSource,
): CsvStream {
  const copy = reportCopy('en');
  let count = 0;
  async function* generate(): AsyncGenerator<string> {
    yield BOM + line(copy.ordersCsv);
    let after: { placedAt: Date; id: string } | null = null;
    for (;;) {
      const cursor = after;
      const batch: OrderLine[] = await tenantDb.run(
        { storeId },
        (tx) =>
          tx.$queryRaw<OrderLine[]>`
          WITH page AS (
            SELECT so.*, s.timezone
              FROM store_orders so JOIN stores s ON s.id = so.store_id
             WHERE so.store_id = ${storeId}::uuid AND so.data_source = ${source}::"DataSource"
               AND so.placed_at >= (${range.from}::date)::timestamp AT TIME ZONE s.timezone
               AND so.placed_at < (${range.to}::date + 1)::timestamp AT TIME ZONE s.timezone
               AND (${cursor === null}::boolean
                    OR (so.placed_at, so.id) > (${cursor?.placedAt ?? new Date(0)}::timestamptz, ${cursor?.id ?? '00000000-0000-0000-0000-000000000000'}::uuid))
             ORDER BY so.placed_at, so.id
             LIMIT ${ORDER_BATCH}::int
          )
          SELECT p.id, p.placed_at,
                 to_char(p.placed_at AT TIME ZONE p.timezone, 'YYYY-MM-DD HH24:MI') AS placed_local,
                 to_char(p.paid_at AT TIME ZONE p.timezone, 'YYYY-MM-DD HH24:MI') AS paid_local,
                 p.status::text AS status,
                 'C-' || left(md5(p.customer_id::text || p.store_id::text), 8) AS customer_ref,
                 i.sku, i.title_en, i.quantity, i.unit_price_minor, i.line_total_minor,
                 p.subtotal_minor, p.currency,
                 COALESCE((SELECT SUM(r.amount_minor) FROM refunds r
                            WHERE r.store_order_id = p.id AND r.store_id = p.store_id), 0)::bigint AS refunds_minor
            FROM page p
            JOIN store_order_items i ON i.store_order_id = p.id AND i.store_id = p.store_id
           ORDER BY p.placed_at, p.id, i.id`,
      );
      if (batch.length === 0) return;
      let chunk = '';
      for (const row of batch) {
        chunk += line([
          row.id,
          row.placed_local,
          row.paid_local,
          row.status,
          row.customer_ref,
          row.sku,
          row.title_en,
          row.quantity,
          decimal(row.unit_price_minor),
          decimal(row.line_total_minor),
          decimal(row.subtotal_minor),
          decimal(row.refunds_minor),
          row.currency,
          copy.sourceNames[source],
        ]);
        count += 1;
      }
      yield chunk;
      const last = batch.at(-1);
      if (!last) return;
      after = { placedAt: last.placed_at, id: last.id };
      // A page holds ORDER_BATCH orders but more item lines; distinct orders tell if it was full.
      if (new Set(batch.map((r) => r.id)).size < ORDER_BATCH) return;
    }
  }
  return { stream: Readable.from(generate(), { objectMode: false }), rows: () => count };
}

/** One row per day of the range, empty days included. At most 731 rows. */
export async function dailyCsv(
  tenantDb: TenantDb,
  storeId: string,
  range: AnalyticsRange,
  source: DataSource,
  currency: string,
): Promise<{ text: string; rows: number }> {
  const copy = reportCopy('en');
  const rows = await tenantDb.run({ storeId }, (tx) => dailyRows(tx, storeId, source, range));
  let text = BOM + line(copy.dailyCsv);
  for (const r of rows) {
    text += line([
      r.day,
      decimal(r.revenueMinor),
      decimal(r.grossMinor),
      decimal(r.refundsMinor),
      r.orders,
      r.itemsSold,
      r.newCustomers,
      r.views,
      r.wishlists,
      r.enquiries,
      currency,
      copy.sourceNames[source],
    ]);
  }
  return { text, rows: rows.length };
}
