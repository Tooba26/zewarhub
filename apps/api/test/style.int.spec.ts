import type { INestApplicationContext } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Product, StyleProfile } from '@zewarhub/contracts';
import type pg from 'pg';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mediaKey } from '../src/modules/media/media-view.js';
import { StyleProfileRunner } from '../src/modules/style/style-profile.runner.js';
import { StorageService } from '../src/platform/storage/storage.service.js';
import { TenantDb } from '../src/platform/tenancy/tenant-db.js';
import { WorkerModule } from '../src/worker.module.js';
import { createTestApp } from './helpers.js';
import { readyPhoto } from './media-kit.js';
import { reviewKit } from './review-kit.js';
import { createUser, ORIGIN, ownerDb, type TestUser } from './users.js';

describe('style profiles', () => {
  let app: NestExpressApplication;
  let worker: INestApplicationContext;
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

  let owner: TestUser;
  let storeId: string;
  let productId: string;
  let setsCategoryId: string;

  async function approvedStore(label: string) {
    const ready = await kit.readyStore(label);
    await kit.submit(ready.owner, ready.storeId, ready.application.version);
    const admin = await kit.staff(`${label}-admin`, 'ADMIN');
    await kit.move(admin, ready.storeId, { to: 'UNDER_REVIEW' }).expect(200);
    await kit.move(admin, ready.storeId, { to: 'APPROVED', reason: 'Checked.' }).expect(200);
    return ready;
  }

  /** A real photo in storage: gold metal set with an emerald, on a white background. */
  async function photo(product: string) {
    const mediaId = await readyPhoto(db, storeId, product);
    const square = (size: number, r: number, g: number, b: number) =>
      sharp({ create: { width: size, height: size, channels: 3, background: { r, g, b } } })
        .png()
        .toBuffer();
    const bytes = await sharp(await square(1000, 252, 252, 252))
      .composite([
        { input: await square(600, 212, 175, 55), top: 200, left: 200 },
        { input: await square(200, 0, 155, 90), top: 400, left: 400 },
      ])
      .webp()
      .toBuffer();
    const key = mediaKey(storeId, mediaId, 'medium');
    await app.get(StorageService).write('private', key, bytes, 'image/webp');
    await db.query(
      `INSERT INTO media_renditions (media_id, store_id, name, storage_key, content_type, width, height, size_bytes)
       VALUES ($1, $2, 'medium', $3, 'image/webp', 1000, 1000, $4)`,
      [mediaId, storeId, key, bytes.length],
    );
  }

  const profileOf = async (user: TestUser, id = productId) =>
    (await as(user).get(`/v1/stores/${storeId}/products/${id}/style-profile`).expect(200))
      .body as StyleProfile;

  /** Waits for the worker to finish a draft that matches. */
  async function settle(check: (p: StyleProfile) => boolean): Promise<StyleProfile> {
    const deadline = Date.now() + 30_000;
    for (;;) {
      const profile = await profileOf(owner);
      if (check(profile)) return profile;
      if (Date.now() > deadline) {
        throw new Error(`Profile never settled: ${JSON.stringify(profile)}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  beforeAll(async () => {
    app = await createTestApp({}, { AUTH_RATE_LIMIT: 'off', AI_PROVIDER: 'mock' });
    worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    await worker.init();
    db = await ownerDb();
    const { rows } = await db.query<{ id: string }>(
      `SELECT id FROM categories WHERE slug = 'sets'`,
    );
    setsCategoryId = rows[0]?.id ?? '';

    ({ owner, storeId } = await approvedStore('style'));
    const created = (
      await as(owner)
        .post(`/v1/stores/${storeId}/products`, {
          productType: 'FINE_JEWELLERY',
          titleEn: 'Kundan bridal set',
        })
        .expect(201)
    ).body as Product;
    productId = created.id;
    await photo(productId);
    const saved = (
      await as(owner)
        .patch(`/v1/stores/${storeId}/products/${productId}`, {
          version: created.version,
          descriptionEn: 'Necklace and earrings in 22K gold, made in Lahore.',
          categoryId: setsCategoryId,
          jewellery: { metal: 'GOLD', fineness: 916, hallmark: 'PSQCA 916' },
          variants: [
            {
              id: created.variants[0]?.id,
              label: 'Set',
              size: null,
              sku: 'STYLE-1',
              priceMinor: 95_000_000,
              grossWeightMg: 48_000,
              netWeightMg: 45_500,
            },
          ],
        })
        .expect(200)
    ).body as Product;
    // Drafts are made for live pieces: nothing is queued before publishing.
    expect((await profileOf(owner)).status).toBe('PENDING');
    await as(owner)
      .post(`/v1/stores/${storeId}/products/${productId}/publish`, { version: saved.version })
      .expect(200);
  });

  afterAll(async () => {
    await db.end();
    await worker.close();
    await app.close();
  });

  it('drafts a profile on publishing, from the details, the model and measured colours', async () => {
    const profile = await settle((p) => p.status === 'DRAFTED');
    expect(profile.pieceTypes).toEqual(['NECKLACE', 'EARRINGS']);
    expect(profile.sources.pieceTypes).toBe('RULES');
    expect(profile.metalTone).toBe('YELLOW');
    expect(profile.sources.metalTone).toBe('RULES');
    expect(profile.styleFamily).toBe('KUNDAN');
    expect(profile.sources.styleFamily).toBe('AI');
    expect(profile.confidence.styleFamily).toBe(0.9);
    expect(profile.heaviness).toBe('BRIDAL');
    expect(profile.occasions).toEqual(['BARAT', 'WALIMA']);

    // Colours come from the pixels: gold metal and an emerald, the white background left out.
    expect(profile.photosMeasured).toBe(1);
    expect(profile.measuredColours.map((c) => c.family)).toEqual(['GOLD', 'GREEN']);
    expect(profile.measuredColours[0]?.metallic).toBe(true);
    expect(profile.stoneColours).toEqual(['GREEN']);
    expect(profile.sources.stoneColours).toBe('MEASURED');

    const usage = await db.query<{ feature: string }>(
      `SELECT feature FROM ai_usage WHERE store_id = $1`,
      [storeId],
    );
    expect(usage.rows.map((r) => r.feature)).toEqual(['style_profile']);
  });

  it('does not draft an unchanged product again', async () => {
    const runner = worker.get(StyleProfileRunner);
    expect(await runner.draft(storeId, productId, false)).toEqual({ status: 'unchanged' });
  });

  it('keeps the seller’s corrections through later drafts', async () => {
    const before = await profileOf(owner);
    const corrected = (
      await put(owner, `/v1/stores/${storeId}/products/${productId}/style-profile`, {
        version: before.version,
        styleFamily: 'POLKI',
        stoneColours: ['RED', 'GREEN'],
      }).expect(200)
    ).body as StyleProfile;
    expect(corrected).toMatchObject({
      styleFamily: 'POLKI',
      stoneColours: ['RED', 'GREEN'],
      sellerFields: ['styleFamily', 'stoneColours'],
      version: before.version + 1,
    });
    expect(corrected.sources).toMatchObject({ styleFamily: 'SELLER', stoneColours: 'SELLER' });
    expect(corrected.reviewedAt).not.toBeNull();

    // An editor open on the old version cannot overwrite the correction.
    await put(owner, `/v1/stores/${storeId}/products/${productId}/style-profile`, {
      version: before.version,
      styleFamily: 'TEMPLE',
    }).expect(409);

    const queued = (
      await as(owner)
        .post(`/v1/stores/${storeId}/products/${productId}/style-profile/redraft`, {})
        .expect(202)
    ).body as StyleProfile;
    expect(queued.status).toBe('PENDING');
    // A second request while one is on its way is refused.
    await as(owner)
      .post(`/v1/stores/${storeId}/products/${productId}/style-profile/redraft`, {})
      .expect(409);

    const redrafted = await settle((p) => p.status === 'DRAFTED' && p.version > queued.version);
    expect(redrafted.styleFamily).toBe('POLKI');
    expect(redrafted.stoneColours).toEqual(['RED', 'GREEN']);
    expect(redrafted.sources).toMatchObject({ styleFamily: 'SELLER', stoneColours: 'SELLER' });
    expect(redrafted.sellerFields).toEqual(['styleFamily', 'stoneColours']);
  });

  it('gives a released field back to the AI', async () => {
    const before = await profileOf(owner);
    const released = (
      await put(owner, `/v1/stores/${storeId}/products/${productId}/style-profile`, {
        version: before.version,
        release: ['styleFamily'],
      }).expect(200)
    ).body as StyleProfile;
    expect(released.sellerFields).toEqual(['stoneColours']);
    const refilled = await settle((p) => p.styleFamily === 'KUNDAN');
    expect(refilled.sources.styleFamily).toBe('AI');
    expect(refilled.stoneColours).toEqual(['RED', 'GREEN']);
  });

  it('drafts again when a live product changes', async () => {
    const product = (await as(owner).get(`/v1/stores/${storeId}/products/${productId}`).expect(200))
      .body as Product;
    await as(owner)
      .patch(`/v1/stores/${storeId}/products/${productId}`, {
        version: product.version,
        descriptionEn: 'Necklace and jhumkay in 22K gold, made in Lahore.',
      })
      .expect(200);
    const profile = await settle((p) => p.earringType === 'JHUMKAY');
    expect(profile.sources.earringType).toBe('AI');
  });

  it('refuses values outside the vocabularies and mixed set-and-release', async () => {
    const { version } = await profileOf(owner);
    const path = `/v1/stores/${storeId}/products/${productId}/style-profile`;
    await put(owner, path, { version, styleFamily: 'BAROQUE' }).expect(400);
    await put(owner, path, { version, occasions: ['EID', 'EID'] }).expect(400);
    await put(owner, path, { version, styleFamily: 'POLKI', release: ['styleFamily'] }).expect(400);
  });

  it('is private to the store', async () => {
    const stranger = await createUser(app, db, 'style-stranger');
    await as(stranger)
      .get(`/v1/stores/${storeId}/products/${productId}/style-profile`)
      .expect((res) => {
        expect([403, 404]).toContain(res.status);
      });
    await put(stranger, `/v1/stores/${storeId}/products/${productId}/style-profile`, {
      version: 0,
      styleFamily: 'POLKI',
    }).expect((res) => {
      expect([403, 404]).toContain(res.status);
    });
    // Row-level security: in another store's scope the profile does not exist.
    const other = await kit.readyStore('style-other');
    const tenantDb = app.get(TenantDb);
    const seen = await tenantDb.run({ storeId: other.storeId }, (tx) =>
      tx.productStyleProfile.findMany({ where: { productId } }),
    );
    expect(seen).toEqual([]);
    const own = await tenantDb.run({ storeId }, (tx) =>
      tx.productStyleProfile.findMany({ where: { productId } }),
    );
    expect(own).toHaveLength(1);
    const changed = await tenantDb.run({ storeId: other.storeId }, (tx) =>
      tx.productStyleProfile.updateMany({ where: { productId }, data: { styleFamily: 'TEMPLE' } }),
    );
    expect(changed.count).toBe(0);
  });
});
