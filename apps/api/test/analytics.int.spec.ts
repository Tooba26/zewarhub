import type { INestApplicationContext } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import {
  addDays,
  type AnalyticsSummary,
  type DownloadLink,
  type ReportExport,
} from '@zewarhub/contracts';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SeedRefused, seedDemoData } from '../src/modules/analytics/demo-seed.js';
import { ExportsProcessor } from '../src/modules/analytics/exports.processor.js';
import { chooseSource } from '../src/modules/analytics/report-data.js';
import { rebuildRollups } from '../src/modules/analytics/rollups.js';
import { StorageService } from '../src/platform/storage/storage.service.js';
import { TenantDb } from '../src/platform/tenancy/tenant-db.js';
import { WorkerModule } from '../src/worker.module.js';
import { createTestApp } from './helpers.js';
import { createStore, createUser, ORIGIN, ownerDb, type TestUser } from './users.js';

/**
 * Figures are checked against a small set of orders worked out by hand (plan section 8). Karachi is
 * five hours ahead of UTC, so 19:00 UTC is already the next day in the store.
 */
describe('orders, analytics and exports', () => {
  let app: NestExpressApplication;
  let worker: INestApplicationContext;
  let db: pg.Client;
  let tenantDb: TenantDb;

  const get = (user: TestUser, path: string) =>
    request(app.getHttpServer()).get(path).set('Cookie', user.cookies);
  const post = (user: TestUser, path: string, body: object = {}) =>
    request(app.getHttpServer())
      .post(path)
      .set('origin', ORIGIN)
      .set('Cookie', user.cookies)
      .send(body);

  async function product(storeId: string, userId: string, title: string, priceMinor: number) {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO products (store_id, product_type, title_en, created_by, updated_by, updated_at)
       VALUES ($1, 'FINE_JEWELLERY', $2, $3, $3, now()) RETURNING id`,
      [storeId, title, userId],
    );
    const id = rows[0]?.id ?? '';
    await db.query(
      `INSERT INTO product_variants (product_id, store_id, sku, price_minor, position)
       VALUES ($1, $2, $3, $4, 0)`,
      [id, storeId, `SKU-${id.slice(-8)}`.toUpperCase(), priceMinor],
    );
    return id;
  }

  async function customer(source: 'SEED' | 'CHECKOUT' = 'CHECKOUT') {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO customers (data_source, display_name) VALUES ($1, 'Fixture') RETURNING id`,
      [source],
    );
    return rows[0]?.id ?? '';
  }

  interface Line {
    productId: string;
    title: string;
    quantity: number;
    unitMinor: number;
  }

  /** One single-store order, written directly as checkout would. */
  async function sale(
    storeId: string,
    customerId: string,
    lines: Line[],
    options: { paidAt?: string; placedAt?: string; status?: string; source?: 'SEED' | 'CHECKOUT' },
  ) {
    const source = options.source ?? 'CHECKOUT';
    const status = options.status ?? 'DELIVERED';
    const placedAt = options.placedAt ?? options.paidAt ?? '';
    const subtotal = lines.reduce((sum, l) => sum + l.quantity * l.unitMinor, 0);
    const order = await db.query<{ id: string }>(
      `INSERT INTO orders (customer_id, data_source, total_minor, placed_at)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [customerId, source, subtotal, placedAt],
    );
    const sub = await db.query<{ id: string }>(
      `INSERT INTO store_orders (order_id, store_id, customer_id, data_source, status,
         subtotal_minor, commission_bps, commission_minor, placed_at, paid_at)
       VALUES ($1, $2, $3, $4, $5, $6, 500, $7, $8, $9) RETURNING id`,
      [
        order.rows[0]?.id,
        storeId,
        customerId,
        source,
        status,
        subtotal,
        Math.round(subtotal * 0.05),
        placedAt,
        options.paidAt ?? null,
      ],
    );
    const id = sub.rows[0]?.id ?? '';
    for (const l of lines) {
      await db.query(
        `INSERT INTO store_order_items (store_order_id, store_id, product_id, title_en,
           unit_price_minor, quantity, line_total_minor)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [id, storeId, l.productId, l.title, l.unitMinor, l.quantity, l.unitMinor * l.quantity],
      );
    }
    return id;
  }

  async function refund(storeId: string, storeOrderId: string, amount: number, at: string) {
    await db.query(
      `INSERT INTO refunds (store_order_id, store_id, data_source, amount_minor, refunded_at)
       VALUES ($1, $2, 'CHECKOUT', $3, $4)`,
      [storeOrderId, storeId, amount, at],
    );
  }

  async function demand(storeId: string, productId: string, kind: string, at: string, n = 1) {
    await db.query(
      `INSERT INTO demand_events (store_id, product_id, kind, data_source, occurred_at)
       SELECT $1, $2, $3, 'CHECKOUT', $4 FROM generate_series(1, $5)`,
      [storeId, productId, kind, at, n],
    );
  }

  const rebuild = (storeId: string, from = '2026-01-01', to = '2026-04-30') =>
    tenantDb.system('test.rebuild', (tx) => rebuildRollups(tx, storeId, from, to));

  async function settle(user: TestUser, storeId: string, id: string): Promise<ReportExport> {
    const deadline = Date.now() + 30_000;
    for (;;) {
      const item = (await get(user, `/v1/stores/${storeId}/analytics/exports/${id}`).expect(200))
        .body as ReportExport;
      if (!['QUEUED', 'RUNNING'].includes(item.status) || Date.now() > deadline) return item;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }

  async function download(user: TestUser, storeId: string, id: string): Promise<Buffer> {
    const link = (
      await post(user, `/v1/stores/${storeId}/analytics/exports/${id}/link`).expect(200)
    ).body as DownloadLink;
    const response = await fetch(link.url);
    expect(response.status).toBe(200);
    return Buffer.from(await response.arrayBuffer());
  }

  /** People may own only a few stores, so each extra store gets its own owner. */
  async function anotherStore(name: string): Promise<{ user: TestUser; id: string }> {
    const user = await createUser(
      app,
      db,
      `analytics-${name.toLowerCase().replace(/[^a-z]+/g, '-')}`,
    );
    return { user, id: await createStore(app, user, name) };
  }

  let owner: TestUser;
  let storeId: string;
  let ring: string;
  let jhumka: string;

  beforeAll(async () => {
    app = await createTestApp({}, { AUTH_RATE_LIMIT: 'off' });
    worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    await worker.init();
    db = await ownerDb();
    tenantDb = app.get(TenantDb);

    owner = await createUser(app, db, 'analytics-owner');
    storeId = await createStore(app, owner, 'Noor Analytics');
    ring = await product(storeId, owner.id, 'Polki ring', 1_000_000);
    // A title that a spreadsheet would run as a formula.
    jhumka = await product(storeId, owner.id, '=HYPERLINK("x")', 100_000);

    const a = await customer();
    const b = await customer();
    const c = await customer();
    const d = await customer();
    const R = (quantity: number): Line => ({
      productId: ring,
      title: 'Polki ring',
      quantity,
      unitMinor: 1_000_000,
    });
    const J = (quantity: number): Line => ({
      productId: jhumka,
      title: '=HYPERLINK("x")',
      quantity,
      unitMinor: 100_000,
    });

    // Previous period (29 Jan to 28 Feb): A's first order.
    const o1 = await sale(storeId, a, [R(1)], { paidAt: '2026-02-20T10:00:00Z' });
    // March: A returns.
    const o2 = await sale(storeId, a, [R(2)], { paidAt: '2026-03-05T06:00:00Z' });
    // 28 Feb 20:30 UTC is 1 March 01:30 in Karachi, so this is B's first March order.
    await sale(storeId, b, [J(3)], { paidAt: '2026-02-28T20:30:00Z' });
    // 31 March 23:30 in Karachi: still March.
    await sale(storeId, b, [J(2), R(1)], { paidAt: '2026-03-31T18:30:00Z' });
    // 1 April 00:30 in Karachi: outside the range.
    await sale(storeId, c, [R(4)], { paidAt: '2026-03-31T19:30:00Z' });
    // Never paid: not sales.
    await sale(storeId, d, [R(5)], { placedAt: '2026-03-10T08:00:00Z', status: 'CANCELLED' });
    await sale(storeId, d, [R(1)], { placedAt: '2026-03-11T08:00:00Z', status: 'PENDING' });
    // Refunds count on the day they happen, whenever the order was paid.
    await refund(storeId, o2, 300_000, '2026-03-07T05:00:00Z');
    await refund(storeId, o1, 100_000, '2026-03-02T05:00:00Z');
    // Demo rows for the same store, which must never be added in.
    await sale(storeId, await customer('SEED'), [R(10)], {
      paidAt: '2026-03-15T08:00:00Z',
      source: 'SEED',
    });

    await demand(storeId, ring, 'VIEW', '2026-03-10T08:00:00Z', 9);
    await demand(storeId, ring, 'VIEW', '2026-02-28T19:30:00Z'); // 1 March in Karachi
    await demand(storeId, ring, 'WISHLIST', '2026-03-12T08:00:00Z');
    await demand(storeId, jhumka, 'VIEW', '2026-03-12T08:00:00Z', 2);
    await demand(storeId, jhumka, 'ENQUIRY', '2026-03-20T08:00:00Z', 2);
    await demand(storeId, jhumka, 'ENQUIRY', '2026-03-31T19:30:00Z'); // 1 April in Karachi

    await rebuild(storeId);
  });

  afterAll(async () => {
    await db.end();
    await worker.close();
    await app.close();
  });

  const march = `/v1/stores/__/analytics?from=2026-03-01&to=2026-03-31`;
  const marchOf = (id: string) => march.replace('__', id);

  it('matches the hand-calculated figures for March', async () => {
    const res = await get(owner, marchOf(storeId)).expect(200);
    const s = res.body as AnalyticsSummary;

    expect(s.dataSource).toBe('CHECKOUT');
    expect(s.timezone).toBe('Asia/Karachi');
    expect(s.previous).toEqual({ from: '2026-01-29', to: '2026-02-28' });
    expect(s.granularity).toBe('day');
    // Gross: 2,000,000 + 300,000 + 1,200,000. Refunds: 300,000 + 100,000.
    expect(s.kpis).toEqual({
      grossMinor: 3_500_000,
      refundsMinor: 400_000,
      revenueMinor: 3_100_000,
      orders: 3,
      averageOrderMinor: 1_033_333,
      itemsSold: 8,
      newCustomers: 1,
      returningCustomers: 1,
    });
    expect(s.previousKpis).toMatchObject({
      revenueMinor: 1_000_000,
      orders: 1,
      newCustomers: 1,
      returningCustomers: 0,
    });

    expect(s.series).toHaveLength(31);
    const day = (d: string) => s.series.find((p) => p.start === d);
    expect(day('2026-03-01')).toEqual({ start: '2026-03-01', revenueMinor: 300_000, orders: 1 });
    expect(day('2026-03-02')?.revenueMinor).toBe(-100_000);
    expect(day('2026-03-05')?.revenueMinor).toBe(2_000_000);
    expect(day('2026-03-07')?.revenueMinor).toBe(-300_000);
    expect(day('2026-03-31')).toEqual({ start: '2026-03-31', revenueMinor: 1_200_000, orders: 1 });
    expect(s.series.reduce((sum, p) => sum + p.revenueMinor, 0)).toBe(3_100_000);

    // The jhumka sells more pieces; the ring brings in more money.
    expect(s.bestSellers.byUnits.map((p) => [p.productId, p.units, p.salesMinor])).toEqual([
      [jhumka, 5, 500_000],
      [ring, 3, 3_000_000],
    ]);
    expect(s.bestSellers.bySales.map((p) => p.productId)).toEqual([ring, jhumka]);
    expect(s.bestSellers.byUnits[1]?.titleEn).toBe('Polki ring');

    // Ring: 10 views + 1 wishlist × 3 = 13. Jhumka: 2 views + 2 enquiries × 5 = 12.
    expect(s.mostDemanded.map((p) => [p.productId, p.score])).toEqual([
      [ring, 13],
      [jhumka, 12],
    ]);
    expect(s.weights).toEqual({ views: 1, wishlists: 3, enquiries: 5 });
  });

  it('groups long ranges into weeks and months', async () => {
    const weeks = (
      await get(owner, `/v1/stores/${storeId}/analytics?from=2026-01-01&to=2026-04-30`).expect(200)
    ).body as AnalyticsSummary;
    expect(weeks.granularity).toBe('week');
    expect(weeks.series[0]?.start).toBe('2026-01-01');
    // Every order paid in the range, in whichever week it fell.
    expect(weeks.series.reduce((sum, p) => sum + p.orders, 0)).toBe(5);

    const months = (
      await get(owner, `/v1/stores/${storeId}/analytics?from=2025-06-01&to=2026-05-31`).expect(200)
    ).body as AnalyticsSummary;
    expect(months.granularity).toBe('month');
    expect(months.series).toHaveLength(12);
  });

  it('gives the same totals when rebuilt again', async () => {
    const before = (await get(owner, marchOf(storeId)).expect(200)).body as AnalyticsSummary;
    await rebuild(storeId);
    await rebuild(storeId, '2026-03-01', '2026-03-31');
    const after = (await get(owner, marchOf(storeId)).expect(200)).body as AnalyticsSummary;
    expect(after.kpis).toEqual(before.kpis);
    expect(after.series).toEqual(before.series);
  });

  it('never adds demo rows to real ones, and hides demo rows in production', async () => {
    const { user: demoOwner, id: demoOnly } = await anotherStore('Demo Only');
    const p = await product(demoOnly, demoOwner.id, 'Demo bangle', 200_000);
    await sale(
      demoOnly,
      await customer('SEED'),
      [{ productId: p, title: 'Demo bangle', quantity: 1, unitMinor: 200_000 }],
      { paidAt: '2026-03-15T08:00:00Z', source: 'SEED' },
    );
    await rebuild(demoOnly);

    const s = (await get(demoOwner, marchOf(demoOnly)).expect(200)).body as AnalyticsSummary;
    expect(s.dataSource).toBe('SEED');
    expect(s.kpis.revenueMinor).toBe(200_000);

    const production = await tenantDb.run({ storeId: demoOnly }, (tx) =>
      chooseSource(tx, demoOnly, false),
    );
    expect(production).toBeNull();
  });

  it('shows an empty, labelled report for a store with no data', async () => {
    const { user: quiet, id: empty } = await anotherStore('Quiet');
    const s = (await get(quiet, `/v1/stores/${empty}/analytics`).expect(200))
      .body as AnalyticsSummary;
    expect(s.dataSource).toBeNull();
    expect(s.kpis.orders).toBe(0);
    expect(s.series).toEqual([]);
    // Without a range: the last 30 days in the store's own dates.
    expect(s.range.to).toBe(s.today);
    expect(s.range.from).toBe(addDays(s.today, -29));
    const week = (await get(quiet, `/v1/stores/${empty}/analytics?preset=7d`).expect(200))
      .body as AnalyticsSummary;
    expect(week.range).toEqual({ from: addDays(week.today, -6), to: week.today });
    await get(quiet, `/v1/stores/${empty}/analytics?preset=2y`).expect(400);
  });

  it('refuses a backwards or overlong range', async () => {
    await get(owner, `/v1/stores/${storeId}/analytics?from=2026-03-10&to=2026-03-01`).expect(400);
    await get(owner, `/v1/stores/${storeId}/analytics?from=2020-01-01&to=2026-03-01`).expect(400);
    await get(owner, `/v1/stores/${storeId}/analytics?from=2026-13-01&to=2026-03-01`).expect(400);
  });

  it('shows figures only to people with analytics access in that store', async () => {
    // Someone outside the store is told it does not exist, as everywhere else.
    const { user: outsider } = await anotherStore('Other');
    await get(outsider, marchOf(storeId)).expect(404);

    const cataloguer = await createUser(app, db, 'analytics-catalog');
    await db.query(
      `INSERT INTO store_memberships (store_id, user_id, role) VALUES ($1, $2, 'CATALOG_STAFF')`,
      [storeId, cataloguer.id],
    );
    await get(cataloguer, marchOf(storeId)).expect(403);
    await post(cataloguer, `/v1/stores/${storeId}/analytics/exports`, {
      kind: 'DAILY_CSV',
      from: '2026-03-01',
      to: '2026-03-31',
    }).expect(403);

    const analyst = await createUser(app, db, 'analytics-analyst');
    await db.query(
      `INSERT INTO store_memberships (store_id, user_id, role) VALUES ($1, $2, 'ANALYST')`,
      [storeId, analyst.id],
    );
    await get(analyst, marchOf(storeId)).expect(200);
  });

  it('keeps sales rows inside their store, and out of store hands entirely for writes', async () => {
    const { id: other } = await anotherStore('Neighbour');
    const seen = await tenantDb.run(
      { storeId: other },
      (tx) =>
        tx.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM store_orders
                                     WHERE store_id = ${storeId}::uuid`,
    );
    expect(Number(seen[0]?.n)).toBe(0);
    const customers = await tenantDb.run(
      { storeId },
      (tx) => tx.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM customers`,
    );
    expect(Number(customers[0]?.n)).toBe(0);

    // A store cannot write its own figures or sales; only the platform path can.
    await expect(
      tenantDb.run(
        { storeId },
        (tx) =>
          tx.$executeRaw`UPDATE store_daily_metrics SET gross_minor = 1 WHERE store_id = ${storeId}::uuid`,
      ),
    ).resolves.toBe(0);
    await expect(
      tenantDb.run(
        { storeId },
        (tx) =>
          tx.$executeRaw`INSERT INTO demand_events (store_id, product_id, kind, data_source, occurred_at)
                       VALUES (${storeId}::uuid, ${ring}::uuid, 'VIEW', 'CHECKOUT', now())`,
      ),
    ).rejects.toThrow();
  });

  it('refuses refunds above the amount paid, or on unpaid orders', async () => {
    const e = await customer();
    const paid = await sale(
      storeId,
      e,
      [{ productId: ring, title: 'Polki ring', quantity: 1, unitMinor: 1_000_000 }],
      { paidAt: '2026-04-10T08:00:00Z' },
    );
    await refund(storeId, paid, 600_000, '2026-04-11T08:00:00Z');
    await expect(refund(storeId, paid, 500_000, '2026-04-12T08:00:00Z')).rejects.toThrow(
      /cannot exceed/,
    );
    const pending = await sale(
      storeId,
      e,
      [{ productId: ring, title: 'Polki ring', quantity: 1, unitMinor: 1_000_000 }],
      { placedAt: '2026-04-10T08:00:00Z', status: 'PENDING' },
    );
    await expect(refund(storeId, pending, 1, '2026-04-11T08:00:00Z')).rejects.toThrow(
      /only a paid order/,
    );
    // Removed again so the other tests keep their hand-worked totals.
    await db.query(
      `DELETE FROM orders WHERE id IN (SELECT order_id FROM store_orders WHERE id = ANY($1))`,
      [[paid, pending]],
    );
  });

  describe('exports', () => {
    const exportsPath = () => `/v1/stores/${storeId}/analytics/exports`;
    const ask = (kind: string, locale = 'en') =>
      post(owner, exportsPath(), { kind, from: '2026-03-01', to: '2026-03-31', locale }).expect(
        202,
      );

    it('streams every order line of the period to CSV, with formulas made harmless', async () => {
      const asked = (await ask('ORDERS_CSV')).body as ReportExport;
      expect(asked.status).toBe('QUEUED');
      const done = await settle(owner, storeId, asked.id);
      expect(done.status).toBe('READY');
      expect(done.dataSource).toBe('CHECKOUT');
      expect(done.fileName).toBe('orders-2026-03-01-to-2026-03-31.csv');

      const text = (await download(owner, storeId, done.id)).toString('utf8');
      expect(text.startsWith('\uFEFForder_id,placed_at,paid_at,status,customer_ref')).toBe(true);
      const lines = text.trim().split('\r\n');
      // Orders placed in March (Karachi days): o2, B's two, the cancelled and the pending one.
      // B's last order has two lines, so six item lines in all; C's order is in April.
      expect(lines).toHaveLength(1 + 6);
      expect(done.rowCount).toBe(6);
      expect(text).toContain(`"'=HYPERLINK(""x"")"`);
      expect(text).not.toContain('Fixture');
      expect(text).toContain('20000.00');
      expect(text).toContain('CANCELLED');
      expect(text).not.toContain('demo');
    });

    it('writes one row per day, and an Urdu PDF', async () => {
      const daily = await settle(
        owner,
        storeId,
        ((await ask('DAILY_CSV')).body as ReportExport).id,
      );
      expect(daily.rowCount).toBe(31);
      const csv = (await download(owner, storeId, daily.id)).toString('utf8');
      expect(csv).toContain('2026-03-05,20000.00,20000.00,0.00,1,2,0');

      const pdf = await settle(
        owner,
        storeId,
        ((await ask('SUMMARY_PDF', 'ur')).body as ReportExport).id,
      );
      expect(pdf.status).toBe('READY');
      expect(pdf.fileName).toBe('sales-summary-2026-03-01-to-2026-03-31-ur.pdf');
      const bytes = await download(owner, storeId, pdf.id);
      expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    });

    it('limits exports in progress per store', async () => {
      const { user: busyOwner, id: busy } = await anotherStore('Busy');
      for (let i = 0; i < 3; i += 1) {
        await db.query(
          `INSERT INTO report_exports (store_id, requested_by, kind, range_from, range_to)
           VALUES ($1, $2, 'DAILY_CSV', '2026-03-01', '2026-03-31')`,
          [busy, busyOwner.id],
        );
      }
      const res = await post(busyOwner, `/v1/stores/${busy}/analytics/exports`, {
        kind: 'DAILY_CSV',
        from: '2026-03-01',
        to: '2026-03-31',
      }).expect(429);
      expect((res.body as { code: string }).code).toBe('RATE_LIMITED');
    });

    it('stops serving an expired export and then deletes its file', async () => {
      const done = await settle(owner, storeId, ((await ask('DAILY_CSV')).body as ReportExport).id);
      const { rows } = await db.query<{ storage_key: string }>(
        `UPDATE report_exports SET expires_at = now() - interval '1 minute'
          WHERE id = $1 RETURNING storage_key`,
        [done.id],
      );
      const key = rows[0]?.storage_key ?? '';
      const refused = await post(owner, `${exportsPath()}/${done.id}/link`).expect(410);
      expect((refused.body as { code: string }).code).toBe('EXPORT_EXPIRED');

      await worker.get(ExportsProcessor).cleanup();
      const after = (await get(owner, `${exportsPath()}/${done.id}`).expect(200))
        .body as ReportExport;
      expect(after.status).toBe('EXPIRED');
      expect(await worker.get(StorageService).size('private', key)).toBeNull();
    });

    it('lists the newest exports first and hides other stores’ exports', async () => {
      const list = (await get(owner, exportsPath()).expect(200)).body as ReportExport[];
      expect(list.length).toBeGreaterThan(0);
      const times = list.map((e) => e.createdAt);
      expect([...times].sort().reverse()).toEqual(times);

      const { user: outsider, id: theirs } = await anotherStore('Theirs');
      await get(outsider, `/v1/stores/${theirs}/analytics/exports/${list[0]?.id ?? ''}`).expect(
        404,
      );
    });
  });

  describe('demo seed', () => {
    it('fills a store repeatably, without touching real rows', async () => {
      const { user: seller, id: shop } = await anotherStore('Seeded');
      for (const [title, price] of [
        ['Kundan set', 4_500_000],
        ['Silver payal', 350_000],
        ['Glass bangles', 80_000],
      ] as const) {
        await product(shop, seller.id, title, price);
      }
      const real = await sale(
        shop,
        await customer(),
        [{ productId: ring, title: 'Real sale', quantity: 1, unitMinor: 123_400 }],
        { paidAt: '2026-02-10T08:00:00Z' },
      );

      const options = { storeId: shop, days: 60, until: '2026-03-31', seed: 0.25 };
      const first = await seedDemoData(tenantDb, options, false);
      const second = await seedDemoData(tenantDb, options, false);
      expect(first.orders).toBeGreaterThan(30);
      expect(first.demandEvents).toBeGreaterThan(100);
      expect(second).toEqual(first);
      expect(first).toMatchObject({ from: '2026-01-31', to: '2026-03-31' });

      const { rows } = await db.query<{ source: string; n: string }>(
        `SELECT data_source AS source, COUNT(*) AS n FROM store_orders WHERE store_id = $1
          GROUP BY data_source ORDER BY data_source`,
        [shop],
      );
      expect(rows).toEqual([
        { source: 'SEED', n: String(first.orders) },
        { source: 'CHECKOUT', n: '1' },
      ]);
      const kept = await db.query(`SELECT 1 FROM store_orders WHERE id = $1`, [real]);
      expect(kept.rowCount).toBe(1);

      // The daily totals agree with the rows they were built from.
      const totals = await db.query<{ rolled: string; raw: string }>(
        `SELECT (SELECT SUM(gross_minor - refunds_minor) FROM store_daily_metrics
                  WHERE store_id = $1 AND data_source = 'SEED') AS rolled,
                (SELECT SUM(subtotal_minor) FROM store_orders
                  WHERE store_id = $1 AND data_source = 'SEED' AND paid_at IS NOT NULL)
                - (SELECT COALESCE(SUM(amount_minor), 0) FROM refunds
                  WHERE store_id = $1 AND data_source = 'SEED') AS raw`,
        [shop],
      );
      expect(totals.rows[0]?.rolled).toBe(totals.rows[0]?.raw);
    });

    it('refuses production and stores without priced products', async () => {
      await expect(
        seedDemoData(tenantDb, { storeId, days: 30, seed: 0 }, true),
      ).rejects.toBeInstanceOf(SeedRefused);
      const { id: bare } = await anotherStore('Bare');
      await expect(
        seedDemoData(tenantDb, { storeId: bare, days: 30, seed: 0 }, false),
      ).rejects.toThrow(/Add at least one product/);
    });
  });
});
