import type { INestApplicationContext } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { PublicProduct, TryOnAsset, TryOnTicket } from '@zewarhub/contracts';
import type pg from 'pg';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { tryOnKey, tryOnQuarantineKey } from '../src/modules/try-on/try-on-keys.js';
import { StorageService } from '../src/platform/storage/storage.service.js';
import { TenantDb } from '../src/platform/tenancy/tenant-db.js';
import { WorkerModule } from '../src/worker.module.js';
import { createTestApp } from './helpers.js';
import { reviewKit } from './review-kit.js';
import { ORIGIN, ownerDb, type TestUser } from './users.js';

const clear = { r: 0, g: 0, b: 0, alpha: 0 };

/** A gold drop 200 by 400 pixels on a transparent canvas, as the seller's tool would make. */
const earring = async () =>
  sharp({ create: { width: 800, height: 800, channels: 4, background: clear } })
    .composite([
      {
        input: Buffer.from(
          `<svg width="200" height="400"><ellipse cx="100" cy="200" rx="100" ry="200" fill="#d4af37"/></svg>`,
        ),
        left: 300,
        top: 200,
      },
    ])
    .png()
    .toBuffer();

describe('try-on images', () => {
  let app: NestExpressApplication;
  let worker: INestApplicationContext;
  let db: pg.Client;
  const kit = reviewKit(
    () => app,
    () => db,
  );
  let owner: TestUser;
  let storeId: string;
  let productId: string;
  let other: { owner: TestUser; storeId: string };

  const as = (user: TestUser) => ({
    ...kit.as(user),
    delete: (path: string) =>
      request(app.getHttpServer()).delete(path).set('origin', ORIGIN).set('Cookie', user.cookies),
  });
  const base = () => `/v1/stores/${storeId}/products/${productId}/try-on`;
  const shown = async () =>
    (
      (
        await request(app.getHttpServer())
          .get(`/v1/public/stores/${storeId}/products/${productId}`)
          .expect(200)
      ).body as PublicProduct
    ).tryOn;

  async function send(bytes: Uint8Array, body: object = {}): Promise<TryOnAsset> {
    const started = await as(owner).post(`${base()}/uploads`, {
      kind: 'EARRING',
      longSideMm: 40,
      sizeBytes: bytes.length,
      ...body,
    });
    expect(started.body, JSON.stringify(started.body)).toHaveProperty('url');
    const ticket = started.body as TryOnTicket;
    const form = new FormData();
    for (const [name, value] of Object.entries(ticket.fields)) form.append(name, value);
    form.append('file', new Blob([Buffer.from(bytes)], { type: 'image/png' }));
    expect((await fetch(ticket.url, { method: 'POST', body: form })).status).toBeLessThan(300);
    await as(owner).post(`${base()}/complete`).expect(202);
    const deadline = Date.now() + 30_000;
    for (;;) {
      const { tryOn } = (await as(owner).get(base()).expect(200)).body as {
        tryOn: TryOnAsset | null;
      };
      if (tryOn && tryOn.status !== 'PROCESSING') return tryOn;
      if (Date.now() > deadline) throw new Error('The try-on image never settled');
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  beforeAll(async () => {
    app = await createTestApp({}, { AUTH_RATE_LIMIT: 'off' });
    worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    await worker.init();
    db = await ownerDb();
    const admin = await kit.staff('tryon-admin', 'ADMIN');
    const ready = await kit.readyStore('tryon');
    await kit.submit(ready.owner, ready.storeId, ready.application.version);
    await kit.move(admin, ready.storeId, { to: 'UNDER_REVIEW' }).expect(200);
    await kit.move(admin, ready.storeId, { to: 'APPROVED', reason: 'Checked.' }).expect(200);
    ({ owner, storeId } = ready);
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO products (store_id, product_type, title_en, created_by, updated_by, updated_at)
       VALUES ($1, 'FINE_JEWELLERY', 'Kundan jhumkay', $2, $2, now()) RETURNING id`,
      [storeId, owner.id],
    );
    productId = rows[0]?.id ?? '';
    await db.query(`UPDATE products SET status = 'PUBLISHED', published_at = now() WHERE id = $1`, [
      productId,
    ]);
    await db.query(
      `INSERT INTO product_variants (product_id, store_id, price_minor, position) VALUES ($1, $2, 8500000, 0)`,
      [productId, storeId],
    );
    const second = await kit.readyStore('tryon-other');
    other = { owner: second.owner, storeId: second.storeId };
  });

  afterAll(async () => {
    await db.end();
    await worker.close();
    await app.close();
  });

  it('has none to begin with, and the product page offers no try-on', async () => {
    expect(((await as(owner).get(base()).expect(200)).body as { tryOn: unknown }).tryOn).toBeNull();
    expect(await shown()).toBeNull();
    await as(owner).post(`${base()}/complete`).expect(404);
  });

  it('checks a cut-out, trims it and gives it a real size for customers to try on', async () => {
    const asset = await send(await earring());
    expect(asset).toMatchObject({
      kind: 'EARRING',
      status: 'READY',
      rejectReason: null,
      longSideMm: 40,
      widthMm: 20,
      heightMm: 40,
    });
    const tryOn = await shown();
    expect(tryOn).toMatchObject({ kind: 'EARRING', widthMm: 20, heightMm: 40 });
    const image = await fetch(tryOn?.url ?? '', { headers: { origin: ORIGIN } });
    // The browser may read the image, so a finished try-on picture can be saved.
    expect(image.headers.get('access-control-allow-origin')).toBeTruthy();
    expect(image.status).toBe(200);
    expect(image.headers.get('content-type')).toBe('image/webp');
    // The margin is gone: the image is exactly the piece.
    const meta = await sharp(Buffer.from(await image.arrayBuffer())).metadata();
    expect([meta.width, meta.height, meta.hasAlpha]).toEqual([200, 400, true]);
    const storage = app.get(StorageService);
    expect(await storage.size('quarantine', tryOnQuarantineKey(storeId, productId))).toBeNull();
  });

  it('turns away a photo that was not cut out, and stops showing the old image', async () => {
    const photo = await sharp({
      create: { width: 600, height: 600, channels: 3, background: { r: 250, g: 250, b: 250 } },
    })
      .png()
      .toBuffer();
    const asset = await send(photo);
    expect(asset).toMatchObject({ status: 'REJECTED', rejectReason: 'NOT_CUT_OUT', url: null });
    expect(await shown()).toBeNull();
    const storage = app.get(StorageService);
    expect(await storage.size('private', tryOnKey(storeId, productId))).toBeNull();
    expect(await storage.size('quarantine', tryOnQuarantineKey(storeId, productId))).toBeNull();
  });

  it('refuses sizes no jewellery has, and an upload that never arrived', async () => {
    await as(owner)
      .post(`${base()}/uploads`, { kind: 'EARRING', longSideMm: 2, sizeBytes: 100 })
      .expect(400);
    await as(owner)
      .post(`${base()}/uploads`, { kind: 'CROWN', longSideMm: 40, sizeBytes: 100 })
      .expect(400);
    await as(owner)
      .post(`${base()}/uploads`, { kind: 'TIKKA', longSideMm: 60, sizeBytes: 100 })
      .expect(201);
    await as(owner).post(`${base()}/complete`).expect(409);
  });

  it('belongs to its store alone', async () => {
    await send(await earring(), { kind: 'NECKLACE', longSideMm: 180 });
    const theirs = `/v1/stores/${other.storeId}/products/${productId}/try-on`;
    await as(other.owner).get(theirs).expect(404);
    await as(other.owner)
      .post(`${theirs}/uploads`, { kind: 'EARRING', longSideMm: 40, sizeBytes: 100 })
      .expect(404);
    await as(other.owner).delete(theirs).expect(404);
    expect([401, 403, 404]).toContain((await as(other.owner).get(base())).status);
    expect([401, 403, 404]).toContain((await as(other.owner).delete(base())).status);
    await request(app.getHttpServer()).get(base()).expect(401);

    // Row-level security: another store's scope, a customer's, and no scope at all see nothing.
    const tenantDb = app.get(TenantDb);
    const count = (scope: Parameters<TenantDb['run']>[0]) =>
      tenantDb.run(scope, (tx) => tx.tryOnAsset.count({ where: { productId } }));
    expect(await count({ storeId })).toBe(1);
    expect(await count({ storeId: other.storeId })).toBe(0);
    expect(await count({ userId: other.owner.id })).toBe(0);
    expect(await count({})).toBe(0);
    expect((await shown())?.kind).toBe('NECKLACE');
  });

  it('is not shown for a piece that is not on sale, and goes when removed', async () => {
    await db.query(`UPDATE products SET status = 'UNPUBLISHED' WHERE id = $1`, [productId]);
    await request(app.getHttpServer())
      .get(`/v1/public/stores/${storeId}/products/${productId}`)
      .expect(404);
    await db.query(`UPDATE products SET status = 'PUBLISHED' WHERE id = $1`, [productId]);

    await as(owner).delete(base()).expect(204);
    expect(await shown()).toBeNull();
    expect(await app.get(StorageService).size('private', tryOnKey(storeId, productId))).toBeNull();
    await as(owner).delete(base()).expect(404);
  });
});
