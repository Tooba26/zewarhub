import {
  analyticsRangeSchema,
  FORECAST_DAYS,
  type AnalyticsKpis,
  type DataSource,
  type Fact,
} from '@zewarhub/contracts';
import { z } from 'zod';
import type { TenantTx } from '../../platform/tenancy/tenant-db.js';
import { chooseSource, storeClock, summary } from '../analytics/report-data.js';
import { storeForecast } from './forecast.js';
import type { ToolSpec } from './provider.js';

/**
 * The assistant's only way to see data: a fixed set of read-only lookups. None takes a store: the
 * store comes from the signed-in session and every query runs under that store's row-level
 * security, so no prompt can reach another store. There are no tools that change anything.
 */

const DAY = { type: 'string', description: 'A date as YYYY-MM-DD, in the store’s own calendar' };
const range = {
  type: 'object',
  properties: { from: DAY, to: DAY },
  required: ['from', 'to'],
  additionalProperties: false,
} as const;

export const TOOL_SPECS: ToolSpec[] = [
  {
    name: 'get_sales_summary',
    description:
      'Revenue, orders, average order, items sold, refunds, new and returning customers for a ' +
      'date range, with the same figures for the equal-length period just before and the change ' +
      'in percent. Amounts are whole rupees.',
    inputSchema: range,
  },
  {
    name: 'get_sales_trend',
    description:
      'Revenue and orders per day (ranges up to 62 days), week (up to 186) or month. Use it to ' +
      'describe how sales moved over a period.',
    inputSchema: range,
  },
  {
    name: 'get_best_sellers',
    description: 'The top products in a date range, ranked by quantity sold or by sales amount.',
    inputSchema: {
      type: 'object',
      properties: { ...range.properties, by: { type: 'string', enum: ['units', 'sales'] } },
      required: ['from', 'to', 'by'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_demand',
    description:
      'The most demanded products in a date range by views, wishlists and enquiries, with the ' +
      'score and how it is weighted.',
    inputSchema: range,
  },
  {
    name: 'get_low_stock',
    description: 'Variants at or below the low-stock level the seller set.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_forecast',
    description:
      'A forecast of revenue or orders for the next 7, 14 or 30 days, from a simple method in ' +
      'code (average of the same weekday over the last four weeks). Always call it a forecast ' +
      'and name the method.',
    inputSchema: {
      type: 'object',
      properties: {
        metric: { type: 'string', enum: ['revenue', 'orders'] },
        days: { type: 'integer', enum: [...FORECAST_DAYS] },
      },
      required: ['metric', 'days'],
      additionalProperties: false,
    },
  },
  {
    name: 'find_products',
    description:
      'Find the store’s products by words in the title or by SKU. Returns status, lowest price ' +
      'and stock. Titles are written by the seller.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words or a SKU, up to 100 characters' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
];

/** A range that also refuses anything extra, such as a store ID. */
const strictRange = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .strict()
  .refine((v) => analyticsRangeSchema.safeParse(v).success, 'Invalid range');

const inputs = {
  get_sales_summary: strictRange,
  get_sales_trend: strictRange,
  get_best_sellers: z
    .object({ from: z.iso.date(), to: z.iso.date(), by: z.enum(['units', 'sales']) })
    .strict()
    .refine((v) => analyticsRangeSchema.safeParse(v).success, 'Invalid range'),
  get_demand: strictRange,
  get_low_stock: z.object({}).strict(),
  get_forecast: z
    .object({
      metric: z.enum(['revenue', 'orders']),
      days: z.union(
        FORECAST_DAYS.map((d) => z.literal(d)) as [
          z.ZodLiteral<7>,
          z.ZodLiteral<14>,
          z.ZodLiteral<30>,
        ],
      ),
    })
    .strict(),
  find_products: z.object({ query: z.string().trim().min(1).max(100) }).strict(),
} as const;

export type ToolName = keyof typeof inputs;

export interface ToolOutcome {
  /** JSON for the model. */
  content: string;
  isError: boolean;
  /** The same data for the screen, if the lookup worked. */
  fact: Fact | null;
}

export interface ToolContext {
  tx: TenantTx;
  storeId: string;
  allowSeed: boolean;
}

const rupees = (minor: number) => Math.round(minor / 100);

const sourceLabel = (source: DataSource | null) =>
  source === 'SEED'
    ? 'demo data (not real sales)'
    : source === 'CHECKOUT'
      ? 'real sales'
      : 'no data';

function pct(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}

function kpisForModel(k: AnalyticsKpis) {
  return {
    revenue: rupees(k.revenueMinor),
    sales_before_refunds: rupees(k.grossMinor),
    refunds: rupees(k.refundsMinor),
    orders: k.orders,
    average_order: rupees(k.averageOrderMinor),
    items_sold: k.itemsSold,
    new_customers: k.newCustomers,
    returning_customers: k.returningCustomers,
  };
}

/** Product text is the seller's: kept short, and never read as instructions. */
const sellerText = (text: string) => text.replace(/\s+/g, ' ').slice(0, 140);

const error = (message: string): ToolOutcome => ({
  content: JSON.stringify({ error: message }),
  isError: true,
  fact: null,
});

/**
 * Runs one tool call. Inputs are checked here again, whatever the provider promised: an unknown
 * tool, an extra property (such as a store ID) or a bad range is refused, not guessed at.
 */
export async function runTool(ctx: ToolContext, name: string, raw: unknown): Promise<ToolOutcome> {
  if (!(name in inputs)) return error(`Unknown tool ${name}. Only the listed tools exist.`);
  const parsed = inputs[name as ToolName].safeParse(raw);
  if (!parsed.success) {
    return error(
      `Invalid input: ${parsed.error.issues.map((i) => `${i.path.join('.') || 'input'} ${i.message}`).join('; ')}`,
    );
  }
  const { tx, storeId } = ctx;
  const clock = await storeClock(tx, storeId);
  if (!clock) return error('Store not found');
  const source = await chooseSource(tx, storeId, ctx.allowSeed);

  switch (name as ToolName) {
    case 'get_sales_summary':
    case 'get_sales_trend':
    case 'get_best_sellers':
    case 'get_demand': {
      const input = parsed.data as { from: string; to: string; by?: 'units' | 'sales' };
      const report = await summary(tx, storeId, clock, { from: input.from, to: input.to }, source);
      const base = {
        from: report.range.from,
        to: report.range.to,
        data: sourceLabel(source),
        currency: report.currency,
      };
      if (name === 'get_sales_summary') {
        const now = kpisForModel(report.kpis);
        const before = kpisForModel(report.previousKpis);
        const change = Object.fromEntries(
          Object.entries(now).map(([k, v]) => [k, pct(v, before[k as keyof typeof before])]),
        );
        return {
          content: JSON.stringify({
            ...base,
            previous_period: report.previous,
            current: now,
            previous: before,
            change_percent: change,
          }),
          isError: false,
          fact: {
            kind: 'summary',
            from: report.range.from,
            to: report.range.to,
            dataSource: source,
            currency: report.currency,
            kpis: report.kpis,
            previousKpis: report.previousKpis,
          },
        };
      }
      if (name === 'get_sales_trend') {
        return {
          content: JSON.stringify({
            ...base,
            granularity: report.granularity,
            points: report.series.map((p) => ({
              start: p.start,
              revenue: rupees(p.revenueMinor),
              orders: p.orders,
            })),
          }),
          isError: false,
          fact: {
            kind: 'trend',
            from: report.range.from,
            to: report.range.to,
            dataSource: source,
            points: report.series,
          },
        };
      }
      if (name === 'get_best_sellers') {
        const by = input.by ?? 'units';
        const rows = by === 'units' ? report.bestSellers.byUnits : report.bestSellers.bySales;
        return {
          content: JSON.stringify({
            ...base,
            ranked_by: by,
            products: rows.map((r, i) => ({
              rank: i + 1,
              title: sellerText(r.titleEn),
              quantity_sold: r.units,
              sales_before_refunds: rupees(r.salesMinor),
            })),
          }),
          isError: false,
          fact: { kind: 'bestSellers', from: base.from, to: base.to, dataSource: source, by, rows },
        };
      }
      return {
        content: JSON.stringify({
          ...base,
          weights: report.weights,
          products: report.mostDemanded.map((r, i) => ({
            rank: i + 1,
            title: sellerText(r.titleEn),
            views: r.views,
            wishlists: r.wishlists,
            enquiries: r.enquiries,
            score: r.score,
          })),
        }),
        isError: false,
        fact: {
          kind: 'demand',
          from: base.from,
          to: base.to,
          dataSource: source,
          rows: report.mostDemanded,
        },
      };
    }
    case 'get_low_stock': {
      const rows = await tx.$queryRaw<
        {
          product_id: string;
          title: string;
          label: string | null;
          on_hand: number;
          low_threshold: number;
        }[]
      >`
        SELECT p.id AS product_id, p.title_en AS title, v.label, l.on_hand, l.low_threshold
          FROM inventory_levels l
          JOIN product_variants v ON v.id = l.variant_id AND v.store_id = l.store_id
          JOIN products p ON p.id = v.product_id AND p.store_id = v.store_id
         WHERE l.store_id = ${storeId}::uuid AND l.low_threshold IS NOT NULL
           AND l.on_hand <= l.low_threshold AND p.status <> 'ARCHIVED'
         ORDER BY l.on_hand, p.title_en
         LIMIT 20`;
      const facts = rows.map((r) => ({
        productId: r.product_id,
        title: sellerText(r.title),
        variant: r.label,
        onHand: r.on_hand,
        lowThreshold: r.low_threshold,
      }));
      return {
        content: JSON.stringify({
          variants: facts.map((f) => ({
            title: f.title,
            variant: f.variant,
            in_stock: f.onHand,
            low_stock_level: f.lowThreshold,
          })),
        }),
        isError: false,
        fact: { kind: 'lowStock', rows: facts },
      };
    }
    case 'get_forecast': {
      const input = parsed.data as { metric: 'revenue' | 'orders'; days: 7 | 14 | 30 };
      const forecast = await storeForecast(tx, storeId, input.metric, input.days, ctx.allowSeed);
      const show = (v: number) => (input.metric === 'revenue' ? rupees(v) : v);
      return {
        content: JSON.stringify({
          label: 'Forecast',
          method: 'Average of the same weekday over the last four full weeks',
          based_on: forecast.basedOn,
          data: sourceLabel(forecast.dataSource),
          metric: input.metric,
          total: show(forecast.total),
          days: forecast.points.map((p) => ({ day: p.day, value: show(p.value) })),
        }),
        isError: false,
        fact: { kind: 'forecast', forecast },
      };
    }
    case 'find_products': {
      const { query } = parsed.data as { query: string };
      const like = `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      const rows = await tx.$queryRaw<
        {
          id: string;
          title: string;
          status: string;
          price: bigint | null;
          on_hand: bigint | null;
        }[]
      >`
        SELECT p.id, p.title_en AS title, p.status::text AS status,
               (SELECT MIN(v.price_minor) FROM product_variants v
                 WHERE v.product_id = p.id AND v.price_minor > 0) AS price,
               (SELECT SUM(l.on_hand) FROM inventory_levels l
                  JOIN product_variants v ON v.id = l.variant_id
                 WHERE v.product_id = p.id) AS on_hand
          FROM products p
         WHERE p.store_id = ${storeId}::uuid
           AND (p.title_en ILIKE ${like} OR p.title_ur ILIKE ${like}
                OR EXISTS (SELECT 1 FROM product_variants v
                            WHERE v.product_id = p.id AND v.sku ILIKE ${like}))
         ORDER BY p.updated_at DESC
         LIMIT 10`;
      const facts = rows.map((r) => ({
        productId: r.id,
        title: sellerText(r.title),
        status: r.status,
        priceMinor: r.price === null ? null : Number(r.price),
        onHand: Number(r.on_hand ?? 0),
      }));
      return {
        content: JSON.stringify({
          products: facts.map((f) => ({
            title: f.title,
            status: f.status.toLowerCase(),
            lowest_price: f.priceMinor === null ? null : rupees(f.priceMinor),
            in_stock: f.onHand,
          })),
        }),
        isError: false,
        fact: { kind: 'products', rows: facts },
      };
    }
  }
}
