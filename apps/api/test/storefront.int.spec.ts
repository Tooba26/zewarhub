import type { INestApplicationContext } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type {
  AnalyticsSummary,
  Enquiry,
  PublicProduct,
  PublicProductList,
  PublicStoreDetail,
} from '@zewarhub/contracts';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ExportsProcessor } from '../src/modules/analytics/exports.processor.js';
import { MOCK_CAPTCHA_TOKEN } from '../src/modules/reports/captcha.js';
import { WorkerModule } from '../src/worker.module.js';
import { createTestApp } from './helpers.js';
import { readyPhoto } from './media-kit.js';
import { reviewKit } from './review-kit.js';
import { createStore, createUser, ORIGIN, ownerDb, type TestUser } from './users.js';

describe('public store and product pages', () => {
  let app: NestExpressApplication;
  let worker: INestApplicationContext;
  let db: pg.Client;
  const kit = reviewKit(
    () => app,
    () => db,
  );
  const { as } = kit;
  const anon = () => request(app.getHttpServer());

  let admin: TestUser;
  let owner: TestUser;
  let storeId: string;
  let productId: string;
  let variantId: string;
  let draftId: string;

  async function product(store: string, userId: string, title: string, status = 'PUBLISHED') {
    // Every product starts as a draft; publishing is a change of status.
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO products (store_id, product_type, title_en, created_by, updated_by, updated_at)
       VALUES ($1, 'FINE_JEWELLERY', $2, $3, $3, now()) RETURNING id`,
      [store, title, userId],
    );
    const id = rows[0]?.id ?? '';
    if (status !== 'DRAFT') {
      await db.query(`UPDATE products SET status = $2, published_at = now() WHERE id = $1`, [
        id,
        status,
      ]);
    }
    const variant = await db.query<{ id: string }>(
      `INSERT INTO product_variants (product_id, store_id, price_minor, position) VALUES ($1, $2, 8500000, 0) RETURNING id`,
      [id, store],
    );
    // Stock grows only through the ledger: a received movement, then the level, in one transaction.
    const variantId = variant.rows[0]?.id ?? '';
    await db.query(
      `INSERT INTO inventory_levels (variant_id, store_id, updated_at) VALUES ($1, $2, now())`,
      [variantId, store],
    );
    await db.query('BEGIN');
    await db.query(
      `INSERT INTO inventory_movements (id, variant_id, store_id, delta, reason, on_hand_after, actor_user_id)
       VALUES (uuidv7(), $1, $2, 3, 'RECEIVED', 3, $3)`,
      [variantId, store, userId],
    );
    await db.query(`UPDATE inventory_levels SET on_hand = 3 WHERE variant_id = $1`, [variantId]);
    await db.query('COMMIT');
    return { id, variant: variant.rows[0]?.id ?? '' };
  }

  beforeAll(async () => {
    app = await createTestApp({}, { AUTH_RATE_LIMIT: 'off' });
    worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    await worker.init();
    db = await ownerDb();
    admin = await kit.staff('front-admin', 'ADMIN');
    const ready = await kit.readyStore('front');
    await kit.submit(ready.owner, ready.storeId, ready.application.version);
    await kit.move(admin, ready.storeId, { to: 'UNDER_REVIEW' }).expect(200);
    await kit.move(admin, ready.storeId, { to: 'APPROVED', reason: 'Checked.' }).expect(200);
    owner = ready.owner;
    storeId = ready.storeId;

    ({ id: productId, variant: variantId } = await product(storeId, owner.id, 'Polki ring'));
    const photo = await readyPhoto(db, storeId, productId, 'AI_EDITED');
    for (const name of ['thumb', 'medium', 'large']) {
      await db.query(
        `INSERT INTO media_renditions (media_id, store_id, name, storage_key, content_type, width, height, size_bytes)
         VALUES ($1, $2, $3, $4, 'image/webp', 400, 300, 1000)`,
        [photo, storeId, name, `media/${storeId}/${photo}/${name}.webp`],
      );
    }
    await db.query(
      `INSERT INTO product_verifications (store_id, product_id, kind, issuer, number, created_by)
       VALUES ($1, $2, 'CERTIFICATE', 'PGTL Lahore', 'C-1', $3)`,
      [storeId, productId, owner.id],
    );
    await db.query(
      `INSERT INTO product_verifications (store_id, product_id, kind, issuer, number, created_by, rejected_note, reviewed_by, reviewed_at)
       VALUES ($1, $2, 'HALLMARK', 'Unknown', 'H-0', $3, 'Unreadable', $3, now())`,
      [storeId, productId, owner.id],
    );
    for (let i = 0; i < 25; i += 1) await product(storeId, owner.id, `Bangle ${String(i)}`);
    draftId = (await product(storeId, owner.id, 'Unfinished draft', 'DRAFT')).id;
  });

  afterAll(async () => {
    await db.end();
    await worker.close();
    await app.close();
  });

  describe('pages', () => {
    it('shows an approved store with its trust score, and hides stores that are not', async () => {
      const store = (await anon().get(`/v1/public/stores/${storeId}/detail`).expect(200))
        .body as PublicStoreDetail;
      expect(store).toMatchObject({ available: true, productCount: 26, policies: null });
      expect(store.trust?.criteria.find((c) => c.key === 'approved')?.met).toBe(true);

      const user = await createUser(app, db, 'front-draft');
      const draft = await createStore(app, user, 'Draft Front');
      await anon().get(`/v1/public/stores/${draft}/detail`).expect(404);
      await anon().get(`/v1/public/stores/${draft}/products`).expect(404);
    });

    it('lists only published products, a page at a time', async () => {
      const first = (await anon().get(`/v1/public/stores/${storeId}/products`).expect(200))
        .body as PublicProductList;
      expect(first.items).toHaveLength(24);
      expect(first.nextCursor).not.toBeNull();
      const second = (
        await anon()
          .get(`/v1/public/stores/${storeId}/products?cursor=${first.nextCursor ?? ''}`)
          .expect(200)
      ).body as PublicProductList;
      expect(second.items).toHaveLength(2);
      expect(second.nextCursor).toBeNull();
      const all = [...first.items, ...second.items];
      expect(all.map((p) => p.id)).not.toContain(draftId);
      const ring = all.find((p) => p.id === productId);
      expect(ring?.image?.url).toMatch(/^http/);
      expect(ring?.fromPriceMinor).toBe(8_500_000);
    });

    it('shows a product with its AI disclosure, stock and accepted certificates only', async () => {
      const page = (
        await anon().get(`/v1/public/stores/${storeId}/products/${productId}`).expect(200)
      ).body as PublicProduct;
      expect(page.media).toHaveLength(1);
      expect(page.media[0]).toMatchObject({ kind: 'IMAGE', aiDisclosure: 'AI_EDITED' });
      expect(page.media[0]?.url).toMatch(/large\.webp/);
      expect(page.variants[0]).toMatchObject({
        priceMinor: 8_500_000,
        inStock: true,
        ratePriced: false,
      });
      expect(page.verifications).toEqual([
        {
          kind: 'CERTIFICATE',
          issuer: 'PGTL Lahore',
          number: 'C-1',
          issuedOn: null,
          level: 'SELLER_DECLARED',
        },
      ]);
      // Drafts, and other stores' products under this store's address, do not exist.
      await anon().get(`/v1/public/stores/${storeId}/products/${draftId}`).expect(404);
      const user = await createUser(app, db, 'front-other');
      const other = await createStore(app, user, 'Other Front');
      await anon().get(`/v1/public/stores/${other}/products/${productId}`).expect(404);
    });
  });

  describe('demand', () => {
    it('counts one view per visitor per day and feeds the reports', async () => {
      const view = (agent: string) =>
        anon()
          .get(`/v1/public/stores/${storeId}/products/${productId}`)
          .set('user-agent', agent)
          .expect(200);
      await view('browser-a');
      await view('browser-a');
      await view('browser-b');
      // Earlier tests viewed it once too, with the default agent.
      const { events } = await worker.get(ExportsProcessor).flushDemand();
      expect(events).toBe(3);
      const { rows } = await db.query<{ n: string }>(
        `SELECT COUNT(*) AS n FROM demand_events WHERE product_id = $1 AND kind = 'VIEW' AND data_source = 'CHECKOUT'`,
        [productId],
      );
      expect(rows[0]?.n).toBe('3');
      const summary = (await as(owner).get(`/v1/stores/${storeId}/analytics?preset=7d`).expect(200))
        .body as AnalyticsSummary;
      expect(summary.dataSource).toBe('CHECKOUT');
      expect(summary.mostDemanded[0]).toMatchObject({ productId, views: 3 });
      // Flushing again finds nothing new.
      expect((await worker.get(ExportsProcessor).flushDemand()).events).toBe(0);
    });
  });

  describe('enquiries', () => {
    const ask = (body: object) =>
      anon()
        .post(`/v1/public/stores/${storeId}/products/${productId}/enquiries`)
        .set('origin', ORIGIN)
        .send(body);
    const valid = {
      name: 'Sana',
      email: 'sana@example.com',
      message: 'Is this ring available in size 7, and can you deliver to Karachi?',
      captcha: MOCK_CAPTCHA_TOKEN,
    };

    it('takes a question for the store and tells its managers without copying the details', async () => {
      await ask({ ...valid, email: undefined }).expect(400);
      await ask({ ...valid, variantId }).expect(202);
      const list = (await as(owner).get(`/v1/stores/${storeId}/enquiries`).expect(200))
        .body as Enquiry[];
      expect(list[0]).toMatchObject({
        productId,
        productTitle: 'Polki ring',
        name: 'Sana',
        email: 'sana@example.com',
        status: 'NEW',
      });
      const { rows } = await db.query<{ payload: Record<string, unknown> }>(
        `SELECT payload FROM outbox_events WHERE type = 'store.enquiry' ORDER BY created_at DESC LIMIT 1`,
      );
      expect(JSON.stringify(rows[0]?.payload)).not.toContain('sana@example.com');
      expect(JSON.stringify(rows[0]?.payload)).not.toContain('Karachi');
    });

    it('refuses a failed check and a variant of another product', async () => {
      await ask({ ...valid, captcha: 'wrong' }).expect(400);
      await ask({ ...valid, variantId: '00000000-0000-0000-0000-000000000001' }).expect(400);
    });

    it('limits enquiries from one address', async () => {
      let status = 202;
      for (let i = 0; i < 6 && status !== 429; i += 1) status = (await ask(valid)).status;
      expect(status).toBe(429);
    });

    it('lets managers mark enquiries handled, and keeps them inside the store', async () => {
      const [first] = (await as(owner).get(`/v1/stores/${storeId}/enquiries`).expect(200))
        .body as Enquiry[];
      if (!first) throw new Error('No enquiry');
      await request(app.getHttpServer())
        .put(`/v1/stores/${storeId}/enquiries/${first.id}`)
        .set('origin', ORIGIN)
        .set('Cookie', owner.cookies)
        .send({ status: 'HANDLED' })
        .expect(204);
      const after = (await as(owner).get(`/v1/stores/${storeId}/enquiries`).expect(200))
        .body as Enquiry[];
      expect(after.find((e) => e.id === first.id)?.status).toBe('HANDLED');

      const analyst = await createUser(app, db, 'front-analyst');
      await db.query(
        `INSERT INTO store_memberships (store_id, user_id, role) VALUES ($1, $2, 'ANALYST')`,
        [storeId, analyst.id],
      );
      await as(analyst).get(`/v1/stores/${storeId}/enquiries`).expect(200);
      await request(app.getHttpServer())
        .put(`/v1/stores/${storeId}/enquiries/${first.id}`)
        .set('origin', ORIGIN)
        .set('Cookie', analyst.cookies)
        .send({ status: 'NEW' })
        .expect(403);

      const outsider = await createUser(app, db, 'front-outsider');
      const theirs = await createStore(app, outsider, 'Outsider Front');
      expect((await as(outsider).get(`/v1/stores/${theirs}/enquiries`).expect(200)).body).toEqual(
        [],
      );
    });
  });
});
