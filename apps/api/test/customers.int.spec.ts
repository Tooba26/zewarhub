import type { NestExpressApplication } from '@nestjs/platform-express';
import type {
  Cart,
  CustomerAddress,
  MarketplaceFeed,
  CustomerDataExport,
  Me,
  SavedLook,
  Wishlist,
} from '@zewarhub/contracts';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createTestApp } from './helpers.js';
import { reviewKit } from './review-kit.js';
import { createUser, ORIGIN, ownerDb, type TestUser } from './users.js';

const HOME = {
  label: 'Home',
  recipientName: 'Ayesha Khan',
  phone: '+923001234567',
  line1: 'House 4, Street 9, F-7/2',
  city: 'Islamabad',
  province: 'ISLAMABAD',
  postalCode: '44000',
};

describe('customer accounts', () => {
  let app: NestExpressApplication;
  let db: pg.Client;
  const kit = reviewKit(
    () => app,
    () => db,
  );

  let owner: TestUser;
  let storeId: string;
  let ringId: string;
  let bangleId: string;
  let draftId: string;
  let customer: TestUser;
  let other: TestUser;

  const as = (user: TestUser) => {
    const server = () => request(app.getHttpServer());
    const write = (r: request.Test) => r.set('origin', ORIGIN).set('Cookie', user.cookies);
    return {
      get: (path: string) => server().get(path).set('Cookie', user.cookies),
      post: (path: string, body: object = {}) => write(server().post(path)).send(body),
      put: (path: string, body: object) => write(server().put(path)).send(body),
      patch: (path: string, body: object) => write(server().patch(path)).send(body),
      delete: (path: string) => write(server().delete(path)),
    };
  };

  async function product(title: string, status: 'PUBLISHED' | 'DRAFT' = 'PUBLISHED') {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO products (store_id, product_type, title_en, created_by, updated_by, updated_at)
       VALUES ($1, 'FINE_JEWELLERY', $2, $3, $3, now()) RETURNING id`,
      [storeId, title, owner.id],
    );
    const id = rows[0]?.id ?? '';
    if (status === 'PUBLISHED') {
      await db.query(
        `UPDATE products SET status = 'PUBLISHED', published_at = now() WHERE id = $1`,
        [id],
      );
    }
    await db.query(
      `INSERT INTO product_variants (product_id, store_id, price_minor, position) VALUES ($1, $2, 8500000, 0)`,
      [id, storeId],
    );
    return id;
  }

  beforeAll(async () => {
    app = await createTestApp({}, { AUTH_RATE_LIMIT: 'off' });
    db = await ownerDb();
    const admin = await kit.staff('cust-admin', 'ADMIN');
    const ready = await kit.readyStore('cust');
    await kit.submit(ready.owner, ready.storeId, ready.application.version);
    await kit.move(admin, ready.storeId, { to: 'UNDER_REVIEW' }).expect(200);
    await kit.move(admin, ready.storeId, { to: 'APPROVED', reason: 'Checked.' }).expect(200);
    owner = ready.owner;
    storeId = ready.storeId;
    ringId = await product('Polki ring');
    bangleId = await product('Kundan bangle');
    draftId = await product('Unfinished choker', 'DRAFT');
    customer = await createUser(app, db, 'customer');
    other = await createUser(app, db, 'other-customer');
  });

  afterAll(async () => {
    await db.end();
    await app.close();
  });

  it('tells a customer apart from a seller', async () => {
    const me = (await as(customer).get('/v1/me').expect(200)).body as Me;
    expect(me).toMatchObject({ hasStores: false, locale: 'en', platformRole: 'NONE' });
    const seller = (await as(owner).get('/v1/me').expect(200)).body as Me;
    expect(seller.hasStores).toBe(true);
  });

  it('changes the name and language', async () => {
    const me = (await as(customer).patch('/v1/me', { name: 'Ayesha', locale: 'ur' }).expect(200))
      .body as Me;
    expect(me).toMatchObject({ name: 'Ayesha', locale: 'ur' });
    expect(((await as(customer).get('/v1/me').expect(200)).body as Me).name).toBe('Ayesha');
    await as(customer).patch('/v1/me', { locale: 'fr' }).expect(400);
  });

  describe('addresses', () => {
    it('makes the first address the default and keeps exactly one default', async () => {
      const first = (await as(customer).post('/v1/me/addresses', HOME).expect(201))
        .body as CustomerAddress;
      expect(first.isDefault).toBe(true);
      const second = (
        await as(customer)
          .post('/v1/me/addresses', { ...HOME, label: 'Office', isDefault: true })
          .expect(201)
      ).body as CustomerAddress;
      expect(second.isDefault).toBe(true);

      let list = (await as(customer).get('/v1/me/addresses').expect(200)).body as CustomerAddress[];
      expect(list.map((a) => [a.label, a.isDefault])).toEqual([
        ['Office', true],
        ['Home', false],
      ]);

      // Unticking the default does not leave none.
      await as(customer)
        .put(`/v1/me/addresses/${second.id}`, { ...HOME, label: 'Work', isDefault: false })
        .expect(200);
      list = (await as(customer).get('/v1/me/addresses').expect(200)).body as CustomerAddress[];
      expect(list.find((a) => a.id === second.id)).toMatchObject({
        label: 'Work',
        isDefault: true,
      });

      // Removing the default passes it to the oldest one left.
      await as(customer).delete(`/v1/me/addresses/${second.id}`).expect(204);
      list = (await as(customer).get('/v1/me/addresses').expect(200)).body as CustomerAddress[];
      expect(list).toEqual([expect.objectContaining({ id: first.id, isDefault: true })]);
    });

    it('checks the fields', async () => {
      const response = await as(customer)
        .post('/v1/me/addresses', { ...HOME, phone: '0300 1234567', province: 'TEXAS' })
        .expect(400);
      expect((response.body as { code: string }).code).toBe('VALIDATION_FAILED');
    });

    it('stops at ten addresses', async () => {
      const have = ((await as(other).get('/v1/me/addresses').expect(200)).body as unknown[]).length;
      for (let i = have; i < 10; i += 1) {
        await as(other)
          .post('/v1/me/addresses', { ...HOME, label: `Place ${String(i)}` })
          .expect(201);
      }
      const refused = await as(other).post('/v1/me/addresses', HOME).expect(409);
      expect((refused.body as { code: string }).code).toBe('LIMIT_REACHED');
    });

    it("never shows or changes another customer's address", async () => {
      const mine = (await as(customer).get('/v1/me/addresses').expect(200))
        .body as CustomerAddress[];
      const id = mine[0]?.id ?? '';
      const theirs = (await as(other).get('/v1/me/addresses').expect(200))
        .body as CustomerAddress[];
      expect(theirs.map((a) => a.id)).not.toContain(id);
      await as(other).put(`/v1/me/addresses/${id}`, HOME).expect(404);
      await as(other).delete(`/v1/me/addresses/${id}`).expect(404);
    });
  });

  describe('wishlist and looks', () => {
    it('saves only pieces on sale, once each, and shows them as a visitor would', async () => {
      await as(customer).post('/v1/me/wishlist', { storeId, productId: ringId }).expect(204);
      await as(customer).post('/v1/me/wishlist', { storeId, productId: ringId }).expect(204);
      await as(customer).post('/v1/me/wishlist', { storeId, productId: bangleId }).expect(204);
      await as(customer).post('/v1/me/wishlist', { storeId, productId: draftId }).expect(404);
      // A real product named with the wrong store is not found either.
      await as(customer)
        .post('/v1/me/wishlist', { storeId: customer.id, productId: ringId })
        .expect(404);

      const list = (await as(customer).get('/v1/me/wishlist').expect(200)).body as Wishlist;
      expect(list.items.map((i) => i.productId)).toEqual([bangleId, ringId]);
      expect(list.items[1]).toMatchObject({
        storeId,
        product: { id: ringId, titleEn: 'Polki ring', fromPriceMinor: 8500000 },
      });
      expect(list.items[1]?.storeName).toBeTruthy();
    });

    it('keeps a saved piece that went off sale, without its details', async () => {
      await db.query(`UPDATE products SET status = 'UNPUBLISHED' WHERE id = $1`, [bangleId]);
      try {
        const list = (await as(customer).get('/v1/me/wishlist').expect(200)).body as Wishlist;
        expect(list.items.find((i) => i.productId === bangleId)?.product).toBeNull();
      } finally {
        await db.query(`UPDATE products SET status = 'PUBLISHED' WHERE id = $1`, [bangleId]);
      }
      await as(customer).delete(`/v1/me/wishlist/${bangleId}`).expect(204);
      const list = (await as(customer).get('/v1/me/wishlist').expect(200)).body as Wishlist;
      expect(list.items.map((i) => i.productId)).toEqual([ringId]);
    });

    it('saves, lists and removes looks', async () => {
      const created = await as(customer)
        .post('/v1/me/looks', {
          name: 'Mehndi',
          note: 'With the green gharara',
          items: [
            { storeId, productId: ringId },
            { storeId, productId: bangleId },
          ],
        })
        .expect(201);
      const lookId = (created.body as { id: string }).id;
      await as(customer)
        .post('/v1/me/looks', { name: 'Bad', items: [{ storeId, productId: draftId }] })
        .expect(404);

      const looks = (await as(customer).get('/v1/me/looks').expect(200)).body as SavedLook[];
      expect(looks).toHaveLength(1);
      expect(looks[0]).toMatchObject({ name: 'Mehndi', note: 'With the green gharara' });
      expect(looks[0]?.items.map((i) => i.product?.titleEn)).toEqual([
        'Polki ring',
        'Kundan bangle',
      ]);

      await as(other).delete(`/v1/me/looks/${lookId}`).expect(404);
      expect((await as(other).get('/v1/me/looks').expect(200)).body).toEqual([]);
      await as(customer).delete(`/v1/me/looks/${lookId}`).expect(204);
      expect((await as(customer).get('/v1/me/looks').expect(200)).body).toEqual([]);
    });
  });

  describe('buyer home page and cart', () => {
    const variantOf = async (productId: string) =>
      (
        await db.query<{ id: string }>(`SELECT id FROM product_variants WHERE product_id = $1`, [
          productId,
        ])
      ).rows[0]?.id ?? '';

    /** Stock arrives only through the ledger: a movement and the level, together. */
    async function stock(productId: string, quantity: number) {
      const variantId = await variantOf(productId);
      await db.query(
        `INSERT INTO inventory_levels (variant_id, store_id, updated_at) VALUES ($1, $2, now())
         ON CONFLICT DO NOTHING`,
        [variantId, storeId],
      );
      await db.query('BEGIN');
      await db.query(
        `INSERT INTO inventory_movements (id, variant_id, store_id, delta, reason, on_hand_after, actor_user_id)
         VALUES (uuidv7(), $1, $2, $3, 'RECEIVED', $3, $4)`,
        [variantId, storeId, quantity, owner.id],
      );
      await db.query(`UPDATE inventory_levels SET on_hand = $2 WHERE variant_id = $1`, [
        variantId,
        quantity,
      ]);
      await db.query('COMMIT');
      return variantId;
    }

    it('shows anyone the newest pieces on sale across stores, a page at a time', async () => {
      const anon = () => request(app.getHttpServer());
      const feed = (await anon().get('/v1/public/feed').expect(200)).body as MarketplaceFeed;
      const ids = feed.items.map((i) => i.id);
      expect(ids).toEqual(expect.arrayContaining([ringId, bangleId]));
      expect(ids).not.toContain(draftId);
      // Newest first.
      expect(ids.indexOf(bangleId)).toBeLessThan(ids.indexOf(ringId));
      expect(feed.items.find((i) => i.id === ringId)).toMatchObject({
        storeId,
        titleEn: 'Polki ring',
      });

      const after = (await anon().get(`/v1/public/feed?cursor=${bangleId}`).expect(200))
        .body as MarketplaceFeed;
      expect(after.items.map((i) => i.id)).toContain(ringId);
      expect(after.items.map((i) => i.id)).not.toContain(bangleId);

      const art = (await anon().get('/v1/public/feed?type=HANDMADE_ART').expect(200))
        .body as MarketplaceFeed;
      expect(art.items.map((i) => i.id)).not.toContain(ringId);
      await anon().get('/v1/public/feed?type=GOLD').expect(400);
    });

    it('needs an account to add to a cart', async () => {
      const ring = await variantOf(ringId);
      await request(app.getHttpServer())
        .post('/v1/me/cart')
        .set('origin', ORIGIN)
        .send({ storeId, productId: ringId, variantId: ring })
        .expect(401);
    });

    it('adds pieces in stock, raises the quantity, and totals by store', async () => {
      const ring = await stock(ringId, 3);
      const bangle = await variantOf(bangleId);
      await as(customer)
        .post('/v1/me/cart', { storeId, productId: ringId, variantId: ring })
        .expect(204);
      await as(customer)
        .post('/v1/me/cart', { storeId, productId: ringId, variantId: ring, quantity: 2 })
        .expect(204);
      // Sold out, a draft, and an option of a different product are all refused.
      const sold = await as(customer)
        .post('/v1/me/cart', { storeId, productId: bangleId, variantId: bangle })
        .expect(409);
      expect((sold.body as { code: string }).code).toBe('STOCK_INSUFFICIENT');
      await as(customer)
        .post('/v1/me/cart', { storeId, productId: draftId, variantId: await variantOf(draftId) })
        .expect(404);
      await as(customer)
        .post('/v1/me/cart', { storeId, productId: bangleId, variantId: ring })
        .expect(404);

      let cart = (await as(customer).get('/v1/me/cart').expect(200)).body as Cart;
      expect(cart.itemCount).toBe(3);
      expect(cart.totalMinor).toBe(3 * 8500000);
      expect(cart.stores).toHaveLength(1);
      expect(cart.stores[0]?.lines[0]).toMatchObject({
        variantId: ring,
        quantity: 3,
        unitPriceMinor: 8500000,
        inStock: true,
        available: true,
        product: { titleEn: 'Polki ring' },
      });

      await as(customer).put(`/v1/me/cart/${ring}`, { quantity: 11 }).expect(400);
      await as(customer).put(`/v1/me/cart/${ring}`, { quantity: 1 }).expect(204);
      await as(other).put(`/v1/me/cart/${ring}`, { quantity: 5 }).expect(404);
      expect(((await as(other).get('/v1/me/cart').expect(200)).body as Cart).stores).toEqual([]);
      cart = (await as(customer).get('/v1/me/cart').expect(200)).body as Cart;
      expect(cart.totalMinor).toBe(8500000);
    });
  });

  describe('separation from stores', () => {
    it("keeps a customer out of every store's data", async () => {
      for (const path of [
        `/v1/stores/${storeId}`,
        `/v1/stores/${storeId}/products`,
        `/v1/stores/${storeId}/enquiries`,
        `/v1/stores/${storeId}/application`,
      ]) {
        const response = await as(customer).get(path);
        expect([403, 404], path).toContain(response.status);
      }
    });

    it("hides customers' rows from stores and staff in PostgreSQL itself", async () => {
      const appDb = new pg.Client({ connectionString: inject('appDatabaseUrl') });
      await appDb.connect();
      const count = async (settings: Record<string, string>) => {
        await appDb.query('BEGIN');
        try {
          for (const [key, value] of Object.entries(settings)) {
            await appDb.query('SELECT set_config($1, $2, true)', [key, value]);
          }
          const tables = [
            'customer_addresses',
            'wishlist_items',
            'saved_looks',
            'saved_look_items',
            'cart_items',
          ];
          const counts: Record<string, number> = {};
          for (const t of tables) {
            const { rows } = await appDb.query<{ n: number }>(
              `SELECT COUNT(*)::int AS n FROM ${t}`,
            );
            counts[t] = rows[0]?.n ?? -1;
          }
          return counts;
        } finally {
          await appDb.query('ROLLBACK');
        }
      };
      try {
        const none = {
          customer_addresses: 0,
          wishlist_items: 0,
          saved_looks: 0,
          saved_look_items: 0,
          cart_items: 0,
        };
        expect(await count({})).toEqual(none);
        expect(await count({ 'app.user_id': owner.id, 'app.store_id': storeId })).toEqual(none);
        expect(await count({ 'app.platform_access': 'on' })).toEqual(none);
        const own = await count({ 'app.user_id': customer.id });
        expect(own['customer_addresses']).toBeGreaterThan(0);
        expect(own['wishlist_items']).toBeGreaterThan(0);
        expect(own['cart_items']).toBeGreaterThan(0);
      } finally {
        await appDb.end();
      }
    });
  });

  describe('data export', () => {
    it('downloads everything held about the customer, and nobody else', async () => {
      const response = await as(customer).get('/v1/me/export').expect(200);
      expect(response.headers['content-disposition']).toMatch(
        /attachment; filename="zewarhub-data-/,
      );
      expect(response.headers['cache-control']).toBe('no-store');
      const data = response.body as CustomerDataExport;
      expect(data.format).toBe('zewarhub.customer-export.v1');
      expect(data.account).toMatchObject({ id: customer.id, email: customer.email });
      expect(data.signIns.length).toBeGreaterThan(0);
      expect(data.addresses).toHaveLength(1);
      expect(data.wishlist.map((w) => w.productId)).toEqual([ringId]);
      expect(JSON.stringify(data)).not.toContain(other.email);

      const { rows } = await db.query(
        `SELECT 1 FROM audit_logs WHERE action = 'account.data_exported' AND actor_user_id = $1`,
        [customer.id],
      );
      expect(rows).toHaveLength(1);
    });
  });

  describe('deletion', () => {
    it('needs the typed confirmation and a recent sign-in', async () => {
      await as(customer).post('/v1/me/delete', { confirm: 'yes' }).expect(400);
      await db.query(
        `UPDATE sessions SET created_at = now() - interval '11 minutes' WHERE user_id = $1`,
        [customer.id],
      );
      const stale = await as(customer).post('/v1/me/delete', { confirm: 'DELETE' }).expect(403);
      expect((stale.body as { code: string }).code).toBe('REAUTHENTICATION_REQUIRED');
      await db.query(`UPDATE sessions SET created_at = now() WHERE user_id = $1`, [customer.id]);
    });

    it('refuses a store owner', async () => {
      const refused = await as(owner).post('/v1/me/delete', { confirm: 'DELETE' }).expect(409);
      expect((refused.body as { code: string }).code).toBe('ACCOUNT_HAS_STORES');
    });

    it('removes the account and its lists, and keeps orders without the person', async () => {
      const buyer = await db.query<{ id: string }>(
        `INSERT INTO customers (data_source, user_id, display_name) VALUES ('SEED', $1, 'Ayesha') RETURNING id`,
        [customer.id],
      );
      await as(customer).post('/v1/me/delete', { confirm: 'DELETE' }).expect(204);

      await as(customer).get('/v1/me').expect(401);
      const users = await db.query(`SELECT 1 FROM users WHERE id = $1`, [customer.id]);
      expect(users.rows).toHaveLength(0);
      for (const table of ['sessions', 'accounts', 'customer_addresses', 'wishlist_items']) {
        const { rows } = await db.query(`SELECT 1 FROM ${table} WHERE user_id = $1`, [customer.id]);
        expect(rows, table).toHaveLength(0);
      }
      const kept = await db.query<{ user_id: string | null; display_name: string }>(
        `SELECT user_id, display_name FROM customers WHERE id = $1`,
        [buyer.rows[0]?.id],
      );
      expect(kept.rows[0]).toEqual({ user_id: null, display_name: 'Deleted customer' });
      const audit = await db.query(
        `SELECT 1 FROM audit_logs WHERE action = 'account.deleted' AND actor_user_id = $1`,
        [customer.id],
      );
      expect(audit.rows).toHaveLength(1);

      // The address can sign up again as a new, empty account.
      const again = await request(app.getHttpServer())
        .post('/v1/auth/sign-up/email')
        .set('origin', ORIGIN)
        .send({ name: 'Ayesha', email: customer.email, password: 'another long passphrase 42' });
      expect(again.status).toBe(200);
    });
  });
});
