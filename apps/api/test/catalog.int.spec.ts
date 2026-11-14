import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Product, ProductPage, Stock, StockMovement } from '@zewarhub/contracts';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers.js';
import { readyPhoto } from './media-kit.js';
import { reviewKit } from './review-kit.js';
import { createUser, ORIGIN, ownerDb, type TestUser } from './users.js';

describe('catalog', () => {
  let app: NestExpressApplication;
  let db: pg.Client;
  const kit = reviewKit(
    () => app,
    () => db,
  );
  const { as } = kit;
  const put = (user: TestUser, path: string, body: object) =>
    request(app.getHttpServer())
      .put(path)
      .set('origin', ORIGIN)
      .set('Cookie', user.cookies)
      .send(body);
  const del = (user: TestUser, path: string) =>
    request(app.getHttpServer()).delete(path).set('origin', ORIGIN).set('Cookie', user.cookies);

  let categoryId: string;
  let artCategoryId: string;

  /** A store that has been through review and approved by an admin. */
  async function approvedStore(label: string, storeTypes = ['FINE_JEWELLERY']) {
    const ready = await kit.readyStore(label);
    let version = ready.application.version;
    if (storeTypes.join() !== 'FINE_JEWELLERY') {
      const saved = await as(ready.owner)
        .patch(`/v1/stores/${ready.storeId}/application`, { version, storeTypes })
        .expect(200);
      version = (saved.body as { version: number }).version;
    }
    await kit.submit(ready.owner, ready.storeId, version);
    const admin = await kit.staff(`${label}-admin`, 'ADMIN');
    await kit.move(admin, ready.storeId, { to: 'UNDER_REVIEW' }).expect(200);
    await kit.move(admin, ready.storeId, { to: 'APPROVED', reason: 'Checked.' }).expect(200);
    return ready;
  }

  const create = async (owner: TestUser, storeId: string, body: object) =>
    (await as(owner).post(`/v1/stores/${storeId}/products`, body).expect(201)).body as Product;

  const complete = (product: Product, sku: string) => ({
    version: product.version,
    descriptionEn: 'Hand-finished 22K gold ring with a polki centre, made in Lahore.',
    categoryId,
    jewellery: { metal: 'GOLD', fineness: 916, hallmark: 'PSQCA 916' },
    variants: [
      {
        id: product.variants[0]?.id,
        label: 'Size 7',
        sku,
        priceMinor: 41_200_000,
        size: '7',
        grossWeightMg: 4_500,
        netWeightMg: 4_210,
      },
    ],
  });

  beforeAll(async () => {
    app = await createTestApp({}, { AUTH_RATE_LIMIT: 'off' });
    db = await ownerDb();
    const { rows } = await db.query<{ id: string; slug: string }>(
      `SELECT id, slug FROM categories WHERE slug IN ('rings', 'wall-art')`,
    );
    categoryId = rows.find((r) => r.slug === 'rings')?.id ?? '';
    artCategoryId = rows.find((r) => r.slug === 'wall-art')?.id ?? '';
  });

  afterAll(async () => {
    await db.end();
    await app.close();
  });

  it('lists categories in both languages, with the types each suits', async () => {
    const user = await createUser(app, db, 'categories');
    const response = await as(user).get('/v1/catalog/categories').expect(200);
    const categories = response.body as { slug: string; nameUr: string; productTypes: string[] }[];
    expect(categories.length).toBeGreaterThanOrEqual(17);
    const wallArt = categories.find((c) => c.slug === 'wall-art');
    expect(wallArt?.nameUr).toBe('دیواری فن اور خطاطی');
    expect(wallArt?.productTypes).toEqual(['HANDMADE_ART']);
  });

  describe('drafts', () => {
    it('start with one empty variant, and save with the version they were read at', async () => {
      const { owner, storeId } = await kit.readyStore('draft');
      const product = await create(owner, storeId, {
        productType: 'FINE_JEWELLERY',
        titleEn: 'Polki ring',
      });
      expect(product).toMatchObject({
        status: 'DRAFT',
        version: 0,
        actions: ['publish', 'archive'],
      });
      expect(product.variants).toHaveLength(1);
      expect(product.variants[0]?.stock).toEqual({
        onHand: 0,
        reserved: 0,
        lowThreshold: null,
        low: false,
      });

      const saved = await as(owner)
        .patch(`/v1/stores/${storeId}/products/${product.id}`, {
          version: 0,
          titleUr: 'پولکی انگوٹھی',
          tags: ['Bridal', ' bridal', 'Polki'],
        })
        .expect(200);
      expect(saved.body).toMatchObject({
        version: 1,
        titleUr: 'پولکی انگوٹھی',
        tags: ['bridal', 'polki'],
      });

      // A second editor still holding version 0 cannot overwrite the first.
      const stale = await as(owner)
        .patch(`/v1/stores/${storeId}/products/${product.id}`, { version: 0, titleEn: 'Other' })
        .expect(409);
      expect(stale.body).toMatchObject({ code: 'CONFLICT' });
    });

    it('accept only product types the store sells, and only details for the product type', async () => {
      const { owner, storeId } = await kit.readyStore('types');
      const wrongType = await as(owner)
        .post(`/v1/stores/${storeId}/products`, { productType: 'HANDMADE_ART', titleEn: 'Tray' })
        .expect(400);
      expect(wrongType.body).toMatchObject({ code: 'VALIDATION_FAILED' });

      const ring = await create(owner, storeId, { productType: 'FINE_JEWELLERY', titleEn: 'Ring' });
      const response = await as(owner)
        .patch(`/v1/stores/${storeId}/products/${ring.id}`, {
          version: 0,
          artificial: { baseMaterial: 'BRASS', plating: 'GOLD', stones: null },
        })
        .expect(400);
      expect(JSON.stringify(response.body)).toContain('artificial');
      const category = await as(owner)
        .patch(`/v1/stores/${storeId}/products/${ring.id}`, {
          version: 0,
          categoryId: artCategoryId,
        })
        .expect(400);
      expect(JSON.stringify(category.body)).toContain('categoryId');
    });

    it('keep SKUs unique in a store, whatever their case', async () => {
      const { owner, storeId } = await kit.readyStore('skus');
      const first = await create(owner, storeId, { productType: 'FINE_JEWELLERY', titleEn: 'One' });
      const second = await create(owner, storeId, {
        productType: 'FINE_JEWELLERY',
        titleEn: 'Two',
      });
      const saved = await as(owner)
        .patch(`/v1/stores/${storeId}/products/${first.id}`, complete(first, 'rng-0142'))
        .expect(200);
      expect((saved.body as Product).variants[0]?.sku).toBe('RNG-0142');
      const clash = await as(owner)
        .patch(`/v1/stores/${storeId}/products/${second.id}`, complete(second, 'RNG-0142'))
        .expect(409);
      expect(clash.body).toMatchObject({ code: 'CONFLICT' });

      // Another store may use the same SKU.
      const other = await kit.readyStore('skus-other');
      const theirs = await create(other.owner, other.storeId, {
        productType: 'FINE_JEWELLERY',
        titleEn: 'Theirs',
      });
      await as(other.owner)
        .patch(`/v1/stores/${other.storeId}/products/${theirs.id}`, complete(theirs, 'RNG-0142'))
        .expect(200);
    });

    it('can be deleted until they have stock history', async () => {
      const { owner, storeId } = await kit.readyStore('delete');
      const product = await create(owner, storeId, {
        productType: 'FINE_JEWELLERY',
        titleEn: 'Gone',
      });
      await del(owner, `/v1/stores/${storeId}/products/${product.id}`).expect(204);
      await as(owner).get(`/v1/stores/${storeId}/products/${product.id}`).expect(404);

      const kept = await create(owner, storeId, { productType: 'FINE_JEWELLERY', titleEn: 'Kept' });
      const variantId = kept.variants[0]?.id ?? '';
      await as(owner)
        .post(`/v1/stores/${storeId}/variants/${variantId}/stock-movements`, {
          delta: 2,
          reason: 'RECEIVED',
        })
        .expect(201);
      await del(owner, `/v1/stores/${storeId}/products/${kept.id}`).expect(409);
      const removeVariant = await as(owner)
        .patch(`/v1/stores/${storeId}/products/${kept.id}`, {
          version: kept.version,
          variants: [
            {
              label: 'New',
              sku: null,
              priceMinor: 0,
              size: null,
              grossWeightMg: null,
              netWeightMg: null,
            },
          ],
        })
        .expect(400);
      expect(JSON.stringify(removeVariant.body)).toContain('stock history');
    });
  });

  describe('publishing', () => {
    it('is blocked until the store is approved, by the API and by the database', async () => {
      const { owner, storeId } = await kit.readyStore('unapproved');
      const product = await create(owner, storeId, {
        productType: 'FINE_JEWELLERY',
        titleEn: 'Ring',
      });
      await readyPhoto(db, storeId, product.id);
      const saved = (
        await as(owner)
          .patch(`/v1/stores/${storeId}/products/${product.id}`, complete(product, 'UN-1'))
          .expect(200)
      ).body as Product;
      expect(saved.checks.filter((c) => !c.ok).map((c) => c.key)).toEqual(['STORE_APPROVED']);

      const refused = await as(owner)
        .post(`/v1/stores/${storeId}/products/${product.id}/publish`, { version: saved.version })
        .expect(422);
      expect(refused.body).toMatchObject({
        code: 'PUBLISH_BLOCKED',
        errors: [{ path: 'STORE_APPROVED' }],
      });

      // Even code that skipped the checks could not publish: the trigger refuses it.
      await expect(
        db.query(`UPDATE products SET status = 'PUBLISHED' WHERE id = $1`, [product.id]),
      ).rejects.toThrow(/only an approved store can publish/);
    });

    it('lists what is missing, then publishes a complete product in an approved store', async () => {
      const { owner, storeId } = await approvedStore('publisher');
      const product = await create(owner, storeId, {
        productType: 'FINE_JEWELLERY',
        titleEn: 'Ring',
      });
      const early = await as(owner)
        .post(`/v1/stores/${storeId}/products/${product.id}/publish`, { version: 0 })
        .expect(422);
      expect((early.body as { errors: { path: string }[] }).errors.map((e) => e.path)).toEqual([
        'DESCRIPTION',
        'CATEGORY',
        'VARIANTS',
        'DETAILS',
        'IMAGES',
      ]);

      await readyPhoto(db, storeId, product.id);
      const saved = (
        await as(owner)
          .patch(`/v1/stores/${storeId}/products/${product.id}`, complete(product, 'PUB-1'))
          .expect(200)
      ).body as Product;
      expect(saved.checks.every((c) => c.ok)).toBe(true);
      const published = (
        await as(owner)
          .post(`/v1/stores/${storeId}/products/${product.id}/publish`, { version: saved.version })
          .expect(200)
      ).body as Product;
      expect(published).toMatchObject({ status: 'PUBLISHED', actions: ['unpublish', 'archive'] });
      expect(published.publishedAt).not.toBeNull();

      // A live product must stay complete.
      const broken = await as(owner)
        .patch(`/v1/stores/${storeId}/products/${product.id}`, {
          version: published.version,
          descriptionEn: 'Short',
        })
        .expect(422);
      expect(broken.body).toMatchObject({
        code: 'PUBLISH_BLOCKED',
        errors: [{ path: 'DESCRIPTION' }],
      });

      // Then through the rest of the lifecycle, refusing changes that are not allowed.
      const unpublished = (
        await as(owner)
          .post(`/v1/stores/${storeId}/products/${product.id}/unpublish`, {
            version: published.version,
          })
          .expect(200)
      ).body as Product;
      await as(owner)
        .post(`/v1/stores/${storeId}/products/${product.id}/restore`, {
          version: unpublished.version,
        })
        .expect(409);
      const archived = (
        await as(owner)
          .post(`/v1/stores/${storeId}/products/${product.id}/archive`, {
            version: unpublished.version,
          })
          .expect(200)
      ).body as Product;
      await as(owner)
        .patch(`/v1/stores/${storeId}/products/${product.id}`, {
          version: archived.version,
          titleEn: 'Edited',
        })
        .expect(409);
      const restored = (
        await as(owner)
          .post(`/v1/stores/${storeId}/products/${product.id}/restore`, {
            version: archived.version,
          })
          .expect(200)
      ).body as Product;
      expect(restored.status).toBe('DRAFT');

      const audit = await db.query<{ action: string }>(
        `SELECT action FROM audit_logs WHERE metadata->>'productId' = $1 ORDER BY id`,
        [product.id],
      );
      expect(audit.rows.map((r) => r.action)).toEqual([
        'catalog.product.create',
        'catalog.product.update',
        'catalog.product.publish',
        'catalog.product.unpublish',
        'catalog.product.archive',
        'catalog.product.restore',
      ]);
    });

    it('warns about misleading words without blocking', async () => {
      const { owner, storeId } = await approvedStore('warnings', ['ARTIFICIAL_JEWELLERY']);
      const product = await create(owner, storeId, {
        productType: 'ARTIFICIAL_JEWELLERY',
        titleEn: '22K bridal set',
      });
      const saved = (
        await as(owner)
          .patch(`/v1/stores/${storeId}/products/${product.id}`, {
            version: 0,
            descriptionEn: 'Brass set with a mirror finish, made for mehndi and baraat.',
            categoryId,
            artificial: { baseMaterial: 'BRASS', plating: 'GOLD', stones: 'Zircon' },
            variants: [
              {
                id: product.variants[0]?.id,
                label: null,
                sku: 'SET-22',
                priceMinor: 650_000,
                size: null,
                grossWeightMg: null,
                netWeightMg: null,
              },
            ],
          })
          .expect(200)
      ).body as Product;
      expect(saved.warnings).toEqual([{ code: 'PRECIOUS_METAL_CLAIM', phrase: '22K' }]);
      await readyPhoto(db, storeId, product.id);
      await as(owner)
        .post(`/v1/stores/${storeId}/products/${product.id}/publish`, { version: saved.version })
        .expect(200);
    });
  });

  describe('stock', () => {
    it('moves only through the ledger, and never below zero', async () => {
      const { owner, storeId } = await kit.readyStore('stock');
      const product = await create(owner, storeId, {
        productType: 'FINE_JEWELLERY',
        titleEn: 'Bangle',
      });
      const variantId = product.variants[0]?.id ?? '';
      const path = `/v1/stores/${storeId}/variants/${variantId}/stock-movements`;
      const received = await as(owner).post(path, { delta: 5, reason: 'RECEIVED' }).expect(201);
      expect((received.body as { stock: Stock }).stock.onHand).toBe(5);
      const tooMany = await as(owner).post(path, { delta: -6, reason: 'SOLD' }).expect(409);
      expect(tooMany.body).toMatchObject({ code: 'STOCK_INSUFFICIENT' });
      await as(owner).post(path, { delta: 2, reason: 'SOLD' }).expect(400);

      // Ten people recording at once all count.
      await Promise.all(
        Array.from({ length: 10 }, () => as(owner).post(path, { delta: 1, reason: 'RECEIVED' })),
      );
      const history = (
        await as(owner)
          .get(`/v1/stores/${storeId}/products/${product.id}/stock-movements`)
          .expect(200)
      ).body as StockMovement[];
      expect(history).toHaveLength(11);
      expect(history[0]?.onHandAfter).toBe(15);
      expect(history[0]?.actorName).toBe('Test stock');

      // The database keeps the ledger honest whatever the code does.
      await expect(
        db.query(`UPDATE inventory_levels SET on_hand = 99 WHERE variant_id = $1`, [variantId]),
      ).rejects.toThrow(/matching entry in the ledger/);
      await db.query('BEGIN');
      try {
        await db.query(`SET LOCAL ROLE zewar_app`);
        await db.query(`SELECT set_config('app.store_id', $1, true)`, [storeId]);
        await expect(
          db.query(`UPDATE inventory_movements SET delta = 100 WHERE variant_id = $1`, [variantId]),
        ).rejects.toThrow(/permission denied/);
      } finally {
        await db.query('ROLLBACK');
      }
    });

    it('alerts owners once each time stock falls to the low-stock level', async () => {
      const { owner, storeId } = await kit.readyStore('low');
      const product = await create(owner, storeId, {
        productType: 'FINE_JEWELLERY',
        titleEn: 'Jhumka',
      });
      const variantId = product.variants[0]?.id ?? '';
      const path = `/v1/stores/${storeId}/variants/${variantId}/stock-movements`;
      await as(owner).post(path, { delta: 6, reason: 'RECEIVED' }).expect(201);
      const threshold = await put(
        owner,
        `/v1/stores/${storeId}/variants/${variantId}/low-threshold`,
        {
          lowThreshold: 3,
        },
      ).expect(200);
      expect(threshold.body).toMatchObject({ onHand: 6, lowThreshold: 3, low: false });

      const alerts = async () =>
        (
          await db.query(
            `SELECT payload FROM outbox_events WHERE type = 'inventory.low-stock' AND payload->>'url' LIKE $1`,
            [`%${storeId}%`],
          )
        ).rows.length;

      await as(owner).post(path, { delta: -3, reason: 'SOLD' }).expect(201); // 3: falls to the level
      await as(owner).post(path, { delta: -1, reason: 'SOLD' }).expect(201); // 2: still low, no repeat
      expect(await alerts()).toBe(1);
      await as(owner).post(path, { delta: 5, reason: 'RECEIVED' }).expect(201); // 7: recovered
      await as(owner).post(path, { delta: -5, reason: 'DAMAGED' }).expect(201); // 2: falls again
      expect(await alerts()).toBe(2);

      const low = await as(owner).get(`/v1/stores/${storeId}/inventory/low-stock`).expect(200);
      expect(low.body).toEqual([
        expect.objectContaining({ variantId, onHand: 2, lowThreshold: 3, titleEn: 'Jhumka' }),
      ]);
    });

    it('cannot touch another store, even with a correct variant ID', async () => {
      const alice = await kit.readyStore('stock-alice');
      const bob = await kit.readyStore('stock-bob');
      const product = await create(alice.owner, alice.storeId, {
        productType: 'FINE_JEWELLERY',
        titleEn: 'Alice ring',
      });
      const variantId = product.variants[0]?.id ?? '';
      await as(bob.owner)
        .post(`/v1/stores/${bob.storeId}/variants/${variantId}/stock-movements`, {
          delta: 1,
          reason: 'RECEIVED',
        })
        .expect(404);
      await as(bob.owner).get(`/v1/stores/${bob.storeId}/products/${product.id}`).expect(404);
    });
  });

  describe('collections and listing', () => {
    it('group products, keep names unique, and leave products when removed', async () => {
      const { owner, storeId } = await kit.readyStore('collections');
      const bridal = await as(owner)
        .post(`/v1/stores/${storeId}/collections`, { name: 'Bridal 2026' })
        .expect(201);
      await as(owner)
        .post(`/v1/stores/${storeId}/collections`, { name: 'Bridal 2026' })
        .expect(409);
      const collectionId = (bridal.body as { id: string }).id;
      const product = await create(owner, storeId, {
        productType: 'FINE_JEWELLERY',
        titleEn: 'Set',
      });
      await as(owner)
        .patch(`/v1/stores/${storeId}/products/${product.id}`, {
          version: 0,
          collectionIds: [collectionId],
        })
        .expect(200);
      const listed = await as(owner).get(`/v1/stores/${storeId}/collections`).expect(200);
      expect(listed.body).toEqual([{ id: collectionId, name: 'Bridal 2026', productCount: 1 }]);
      await del(owner, `/v1/stores/${storeId}/collections/${collectionId}`).expect(204);
      const after = (
        await as(owner).get(`/v1/stores/${storeId}/products/${product.id}`).expect(200)
      ).body as Product;
      expect(after.collectionIds).toEqual([]);
    });

    it('filters by status, searches titles and SKUs, and counts each status', async () => {
      const { owner, storeId } = await kit.readyStore('listing');
      const ring = await create(owner, storeId, {
        productType: 'FINE_JEWELLERY',
        titleEn: 'Emerald ring',
      });
      await create(owner, storeId, { productType: 'FINE_JEWELLERY', titleEn: 'Ruby pendant' });
      await as(owner)
        .patch(`/v1/stores/${storeId}/products/${ring.id}`, complete(ring, 'EMR-77'))
        .expect(200);
      const all = (await as(owner).get(`/v1/stores/${storeId}/products`).expect(200))
        .body as ProductPage;
      expect(all.items.map((p) => p.titleEn)).toEqual(['Ruby pendant', 'Emerald ring']);
      expect(all.counts).toEqual({ DRAFT: 2, PUBLISHED: 0, UNPUBLISHED: 0, ARCHIVED: 0 });
      const bySku = (await as(owner).get(`/v1/stores/${storeId}/products?q=emr-77`).expect(200))
        .body as ProductPage;
      expect(bySku.items.map((p) => p.titleEn)).toEqual(['Emerald ring']);
      expect(bySku.items[0]).toMatchObject({ priceMinMinor: 41_200_000, variantCount: 1 });
    });
  });

  it('keeps row-level security on every table that holds store data', async () => {
    const { rows } = await db.query<{ table_name: string; rls: boolean }>(`
      SELECT c.table_name, cls.relrowsecurity AS rls
      FROM information_schema.columns c
      JOIN pg_class cls ON cls.relname = c.table_name AND cls.relkind = 'r'
      JOIN pg_namespace n ON n.oid = cls.relnamespace AND n.nspname = c.table_schema
      WHERE c.table_schema = 'public' AND c.column_name = 'store_id'`);
    expect(rows.length).toBeGreaterThan(20);
    expect(rows.filter((r) => !r.rls).map((r) => r.table_name)).toEqual([]);
  });
});
