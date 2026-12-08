import type { INestApplicationContext } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import {
  OUTFIT_GUEST_DAILY,
  OUTFIT_KEY_HEADER,
  type CustomerDataExport,
  type OutfitTicket,
  type OutfitView,
  type SavedLook,
} from '@zewarhub/contracts';
import type { Redis } from 'ioredis';
import type pg from 'pg';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashOutfitKey, outfitPhotoKey } from '../src/modules/outfits/outfit-keys.js';
import { OutfitRunner } from '../src/modules/outfits/outfit.runner.js';
import { MOCK_CAPTCHA_TOKEN } from '../src/modules/reports/captcha.js';
import { AUTH_VALKEY } from '../src/platform/auth/auth.tokens.js';
import { StorageService } from '../src/platform/storage/storage.service.js';
import { TenantDb } from '../src/platform/tenancy/tenant-db.js';
import { WorkerModule } from '../src/worker.module.js';
import { createTestApp } from './helpers.js';
import { reviewKit } from './review-kit.js';
import { createUser, ORIGIN, ownerDb, type TestUser } from './users.js';

const DESCRIPTION = 'Maroon lehenga with heavy gold zari for my barat';
const CONFIRM = {
  dressType: 'LEHENGA_CHOLI',
  colours: {
    base: { family: 'MAROON' },
    accent: { family: 'GREEN' },
    embroidery: null,
    dupatta: null,
  },
  metallicWork: 'GOLD',
  workDensity: 'HEAVY',
  neckline: 'ROUND',
  occasion: 'BARAT',
  undertone: 'WARM',
  budgetMinor: null,
  slots: ['NECK', 'EARS'],
};

describe('outfit matching', () => {
  let app: NestExpressApplication;
  let worker: INestApplicationContext;
  let db: pg.Client;
  const kit = reviewKit(
    () => app,
    () => db,
  );

  let owner: TestUser;
  let storeId: string;
  let customer: TestUser;
  let necklace: { productId: string; variantId: string };
  let earrings: { productId: string; variantId: string };
  let soldOut: { productId: string; variantId: string };
  let draft: { productId: string; variantId: string };

  const server = () => request(app.getHttpServer());
  /** A browser with no account: it sends the outfit's key, when it has one. */
  const guest = (key?: string | null) => {
    const withKey = (r: request.Test) => (key ? r.set(OUTFIT_KEY_HEADER, key) : r);
    return {
      get: (path: string) => withKey(server().get(path)),
      post: (path: string, body: object = {}) =>
        withKey(server().post(path).set('origin', ORIGIN)).send(body),
      put: (path: string, body: object) =>
        withKey(server().put(path).set('origin', ORIGIN)).send(body),
      delete: (path: string) => withKey(server().delete(path).set('origin', ORIGIN)),
    };
  };
  const as = (user: TestUser, key?: string | null) => {
    const signed = (r: request.Test) => {
      const withCookie = r.set('Cookie', user.cookies);
      return key ? withCookie.set(OUTFIT_KEY_HEADER, key) : withCookie;
    };
    return {
      get: (path: string) => signed(server().get(path)),
      post: (path: string, body: object = {}) =>
        signed(server().post(path).set('origin', ORIGIN)).send(body),
      put: (path: string, body: object) =>
        signed(server().put(path).set('origin', ORIGIN)).send(body),
      delete: (path: string) => signed(server().delete(path).set('origin', ORIGIN)),
    };
  };
  type Client = ReturnType<typeof guest>;

  /** A published piece with a drafted style profile, written directly. */
  async function piece(
    title: string,
    pieceTypes: string[],
    options: { stock?: number; status?: string; priceMinor?: number } = {},
  ) {
    const store = storeId;
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO products (store_id, product_type, title_en, created_by, updated_by, updated_at)
       VALUES ($1, 'FINE_JEWELLERY', $2, $3, $3, now()) RETURNING id`,
      [store, title, owner.id],
    );
    const productId = rows[0]?.id ?? '';
    if ((options.status ?? 'PUBLISHED') === 'PUBLISHED') {
      await db.query(
        `UPDATE products SET status = 'PUBLISHED', published_at = now() WHERE id = $1`,
        [productId],
      );
    }
    const variant = await db.query<{ id: string }>(
      `INSERT INTO product_variants (product_id, store_id, price_minor, position)
       VALUES ($1, $2, $3, 0) RETURNING id`,
      [productId, store, options.priceMinor ?? 8_500_000],
    );
    const variantId = variant.rows[0]?.id ?? '';
    // Stock only ever changes through the ledger, so it is received the way a seller would.
    await db.query(
      `INSERT INTO inventory_levels (variant_id, store_id, updated_at) VALUES ($1, $2, now())`,
      [variantId, store],
    );
    const stock = options.stock ?? 3;
    if (stock > 0) await moveStock(variantId, stock);
    await db.query(
      `INSERT INTO product_style_profiles
         (product_id, store_id, status, piece_types, metal_tone, style_family, heaviness,
          necklace_length, occasions, stone_colours)
       VALUES ($1, $2, 'DRAFTED', $3::"PieceType"[], 'YELLOW', 'KUNDAN', 'HEAVY', $4,
          ARRAY['BARAT']::"Occasion"[], ARRAY['GREEN']::"ColourFamily"[])`,
      [productId, store, pieceTypes, pieceTypes.includes('NECKLACE') ? 'CHOKER' : null],
    );
    return { productId, variantId };
  }

  const moveStock = (variantId: string, delta: number) =>
    kit
      .as(owner)
      .post(`/v1/stores/${storeId}/variants/${variantId}/stock-movements`, {
        delta,
        reason: delta > 0 ? 'RECEIVED' : 'DAMAGED',
      })
      .expect(201);

  async function settle(
    client: Client,
    id: string,
    done: (view: OutfitView) => boolean,
  ): Promise<OutfitView> {
    const deadline = Date.now() + 30_000;
    for (;;) {
      const view = (await client.get(`/v1/outfits/${id}`).expect(200)).body as OutfitView;
      if (done(view)) return view;
      if (Date.now() > deadline) throw new Error(`Outfit never settled: ${JSON.stringify(view)}`);
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  async function start(client: Client, body: object): Promise<OutfitTicket> {
    return (await client.post('/v1/outfits', body).expect(201)).body as OutfitTicket;
  }

  /** From a description to a finished match, as a browser without an account. */
  async function matched(description = DESCRIPTION) {
    const ticket = await start(guest(), { description, captcha: MOCK_CAPTCHA_TOKEN });
    const me = guest(ticket.key);
    await settle(me, ticket.id, (v) => v.status === 'READY');
    await me.put(`/v1/outfits/${ticket.id}/profile`, CONFIRM).expect(202);
    const view = await settle(me, ticket.id, (v) => v.status === 'MATCHED');
    return { ticket, me, view };
  }

  const shown = (view: OutfitView) =>
    new Set([
      ...(view.match?.looks ?? []).flatMap((l) => l.pieces.map((p) => p.productId)),
      ...(view.match?.singles ?? []).map((p) => p.productId),
    ]);

  const block = (w: number, h: number, r: number, g: number, b: number) =>
    sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } })
      .png()
      .toBuffer();
  /** A maroon dress with a mint dupatta at the right, on a pale wall. */
  const dressPhoto = async () =>
    sharp(await block(1000, 1000, 246, 246, 246))
      .composite([
        { input: await block(500, 600, 128, 0, 32), left: 200, top: 200 },
        { input: await block(200, 800, 60, 180, 120), left: 800, top: 100 },
      ])
      .jpeg()
      .toBuffer();

  async function upload(client: Client, bytes: Uint8Array, body: object = {}) {
    const ticket = await start(client, {
      photo: { contentType: 'image/jpeg', sizeBytes: bytes.length },
      ...body,
    });
    const form = new FormData();
    for (const [name, value] of Object.entries(ticket.upload?.fields ?? {})) {
      form.append(name, value);
    }
    form.append('file', new Blob([Buffer.from(bytes)], { type: 'image/jpeg' }));
    const sent = await fetch(ticket.upload?.url ?? '', { method: 'POST', body: form });
    expect(sent.status).toBeLessThan(300);
    return ticket;
  }

  beforeAll(async () => {
    app = await createTestApp({}, { AUTH_RATE_LIMIT: 'off', AI_PROVIDER: 'mock' });
    worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    await worker.init();
    db = await ownerDb();

    const ready = await kit.readyStore('outfit');
    await kit.submit(ready.owner, ready.storeId, ready.application.version);
    const admin = await kit.staff('outfit-admin', 'ADMIN');
    await kit.move(admin, ready.storeId, { to: 'UNDER_REVIEW' }).expect(200);
    await kit.move(admin, ready.storeId, { to: 'APPROVED', reason: 'Checked.' }).expect(200);
    ({ owner, storeId } = ready);

    necklace = await piece('Kundan choker', ['NECKLACE']);
    earrings = await piece('Kundan jhumkay', ['EARRINGS']);
    soldOut = await piece('Sold-out jhumkay', ['EARRINGS'], { stock: 0 });
    draft = await piece('Unpublished choker', ['NECKLACE'], { status: 'DRAFT' });
    customer = await createUser(app, db, 'outfit-customer');
  });

  // Every test starts with the day's allowance unused.
  beforeEach(async () => {
    const valkey = app.get<Redis>(AUTH_VALKEY);
    const keys = await valkey.keys('ratelimit:outfit:*');
    if (keys.length > 0) await valkey.del(...keys);
  });

  afterAll(async () => {
    await db.end();
    await worker.close();
    await app.close();
  });

  it('asks a browser without an account for the check, and for something to go on', async () => {
    const res = await guest().post('/v1/outfits', { description: DESCRIPTION }).expect(400);
    expect((res.body as { code: string }).code).toBe('CAPTCHA_FAILED');
    await guest().post('/v1/outfits', { captcha: MOCK_CAPTCHA_TOKEN }).expect(400);
    await guest()
      .post('/v1/outfits', { description: 'red', captcha: MOCK_CAPTCHA_TOKEN })
      .expect(400);
  });

  it('reads a description and shows what it understood before any matching', async () => {
    const ticket = await start(guest(), { description: DESCRIPTION, captcha: MOCK_CAPTCHA_TOKEN });
    expect(ticket.key).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(ticket.upload).toBeNull();
    const view = await settle(guest(ticket.key), ticket.id, (v) => v.status === 'READY');
    expect(view.analysis?.profile).toMatchObject({
      dressType: 'LEHENGA_CHOLI',
      metallicWork: 'GOLD',
      workDensity: 'HEAVY',
      occasion: 'BARAT',
      neckline: null,
    });
    expect(view.analysis?.profile.colours.base).toMatchObject({
      family: 'MAROON',
      source: 'DESCRIPTION',
    });
    expect(view.analysis).toMatchObject({ usedPhoto: false, usedAi: true });
    // Nothing is matched until the customer confirms.
    expect(view.match).toBeNull();
    expect(view.confirmed).toBeNull();
    const { rows } = await db.query(`SELECT 1 FROM outfit_matches WHERE outfit_id = $1`, [
      ticket.id,
    ]);
    expect(rows).toHaveLength(0);
  });

  it('matches the confirmed outfit with pieces that are on sale and in stock, and no others', async () => {
    const { view, ticket } = await matched();
    expect(view.confirmed).toMatchObject({
      dressType: 'LEHENGA_CHOLI',
      neckline: 'ROUND',
      undertone: 'WARM',
    });
    expect(view.confirmed?.colours.accent).toMatchObject({ family: 'GREEN', source: 'CUSTOMER' });
    expect(view.match).toMatchObject({ status: 'READY', usedAi: true });

    const ids = shown(view);
    expect(ids).toEqual(new Set([necklace.productId, earrings.productId]));
    expect(ids.has(soldOut.productId)).toBe(false);
    expect(ids.has(draft.productId)).toBe(false);

    const look = view.match?.looks[0];
    expect(look?.pieces.map((p) => p.slots)).toEqual(expect.arrayContaining([['NECK'], ['EARS']]));
    expect(look?.pieces).toHaveLength(2);
    expect(look?.totalMinor).toBe(17_000_000);
    const first = look?.pieces[0];
    expect(first?.priceMinor).toBe(8_500_000);
    expect(first?.storeName).toBeTruthy();
    // No seller has made a try-on image for it, so none is offered.
    expect(first?.tryOn).toBeNull();
    expect(first?.text).toBe('It goes with the colours of the dress.');
    expect(first?.reasons.map((r) => r.code)).toEqual(
      expect.arrayContaining(['ECHO_ACCENT', 'METAL_GOLD_WORK']),
    );

    // The stored match holds no prices: they are read fresh each time it is shown.
    const stored = await db.query<{ results: unknown }>(
      `SELECT results FROM outfit_matches WHERE outfit_id = $1`,
      [ticket.id],
    );
    expect(JSON.stringify(stored.rows[0]?.results)).not.toContain('8500000');
  });

  it('stops showing a piece the moment it sells out, and shows today’s price', async () => {
    const { me, ticket } = await matched();
    await moveStock(necklace.variantId, -3);
    await db.query(`UPDATE product_variants SET price_minor = 9000000 WHERE id = $1`, [
      earrings.variantId,
    ]);
    try {
      const view = (await me.get(`/v1/outfits/${ticket.id}`).expect(200)).body as OutfitView;
      expect(shown(view)).toEqual(new Set([earrings.productId]));
      // A look left with one piece of two is no longer a look.
      expect(view.match?.looks).toEqual([]);
      expect(view.match?.singles[0]?.priceMinor).toBe(9_000_000);
    } finally {
      await moveStock(necklace.variantId, 3);
      await db.query(`UPDATE product_variants SET price_minor = 8500000 WHERE id = $1`, [
        earrings.variantId,
      ]);
    }
  });

  it('keeps to the budget and the places asked for', async () => {
    const dear = await piece('Dear choker', ['NECKLACE'], { priceMinor: 90_000_000 });
    const ticket = await start(guest(), { description: DESCRIPTION, captcha: MOCK_CAPTCHA_TOKEN });
    const me = guest(ticket.key);
    await settle(me, ticket.id, (v) => v.status === 'READY');
    await me
      .put(`/v1/outfits/${ticket.id}/profile`, {
        ...CONFIRM,
        budgetMinor: 10_000_000,
        slots: ['NECK'],
      })
      .expect(202);
    const view = await settle(me, ticket.id, (v) => v.status === 'MATCHED');
    expect(shown(view)).toEqual(new Set([necklace.productId]));
    expect(shown(view).has(dear.productId)).toBe(false);
    await db.query(`UPDATE products SET status = 'ARCHIVED' WHERE id = $1`, [dear.productId]);
  });

  it('falls back to the rules, with their reasons, when AI is off', async () => {
    const runner = worker.get(OutfitRunner);
    const ticket = await start(guest(), { description: DESCRIPTION, captcha: MOCK_CAPTCHA_TOKEN });
    const me = guest(ticket.key);
    await settle(me, ticket.id, (v) => v.status === 'READY');
    // Queue nothing: the match row is made here and run without the model.
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO outfit_matches (outfit_id) VALUES ($1) RETURNING id`,
      [ticket.id],
    );
    await db.query(
      `UPDATE outfit_analyses SET status = 'MATCHING', slots = ARRAY['NECK','EARS'], confirmed = $2::jsonb WHERE id = $1`,
      [
        ticket.id,
        JSON.stringify({
          ...CONFIRM,
          colours: {
            base: { family: 'MAROON', hex: '#781428', source: 'CUSTOMER' },
            accent: { family: 'GREEN', hex: '#1e8c46', source: 'CUSTOMER' },
            embroidery: null,
            dupatta: null,
          },
          budgetMinor: undefined,
          slots: undefined,
        }),
      ],
    );
    const payload = {
      outfitId: ticket.id,
      matchId: rows[0]?.id ?? '',
      userId: null,
      guestKey: hashOutfitKey(ticket.key ?? ''),
    };
    expect(await runner.match(payload, false)).toEqual({ status: 'matched:rules' });
    const view = (await me.get(`/v1/outfits/${ticket.id}`).expect(200)).body as OutfitView;
    expect(view.match?.usedAi).toBe(false);
    expect(view.match?.looks[0]?.pieces).toHaveLength(2);
    expect(view.match?.looks[0]?.pieces[0]?.text).toBeNull();
    expect(view.match?.looks[0]?.pieces[0]?.reasons.length).toBeGreaterThan(0);
  });

  it('keeps an outfit to the browser or customer that made it', async () => {
    const { ticket } = await matched();
    const path = `/v1/outfits/${ticket.id}`;
    await guest().get(path).expect(404);
    await guest('a-key-that-belongs-to-nobody-at-all').get(path).expect(404);
    await as(customer).get(path).expect(404);
    const other = await start(guest(), { description: DESCRIPTION, captcha: MOCK_CAPTCHA_TOKEN });
    await guest(other.key).get(path).expect(404);
    await guest(other.key).put(`${path}/profile`, CONFIRM).expect(404);
    await guest(other.key).delete(path).expect(404);

    // Row-level security: without the key, or in a store's scope, the outfit does not exist.
    const tenantDb = app.get(TenantDb);
    const find = (scope: Parameters<TenantDb['run']>[0]) =>
      tenantDb.run(scope, async (tx) => ({
        outfits: await tx.outfitAnalysis.count({ where: { id: ticket.id } }),
        matches: await tx.outfitMatch.count({ where: { outfitId: ticket.id } }),
      }));
    expect(await find({})).toEqual({ outfits: 0, matches: 0 });
    expect(await find({ storeId })).toEqual({ outfits: 0, matches: 0 });
    expect(await find({ userId: customer.id })).toEqual({ outfits: 0, matches: 0 });
    expect(await find({ guestKey: hashOutfitKey(other.key ?? '') })).toEqual({
      outfits: 0,
      matches: 0,
    });
    expect(await find({ guestKey: hashOutfitKey(ticket.key ?? '') })).toEqual({
      outfits: 1,
      matches: 1,
    });
    // Staff on the audited platform path see nothing either, until the outfit has expired.
    const staff = await tenantDb.system('test', (tx) =>
      tx.outfitAnalysis.count({ where: { id: ticket.id } }),
    );
    expect(staff).toBe(0);
    // Only the key's hash is stored.
    const { rows } = await db.query<{ guest_key: string }>(
      `SELECT guest_key FROM outfit_analyses WHERE id = $1`,
      [ticket.id],
    );
    expect(rows[0]?.guest_key).toBe(hashOutfitKey(ticket.key ?? ''));
    expect(rows[0]?.guest_key).not.toBe(ticket.key);
  });

  it('lets a signed-in customer match without the check and save a look', async () => {
    const ticket = await start(as(customer), { description: DESCRIPTION });
    expect(ticket.key).toBeNull();
    const me = as(customer);
    await settle(me, ticket.id, (v) => v.status === 'READY');
    await me.put(`/v1/outfits/${ticket.id}/profile`, CONFIRM).expect(202);
    // A second request while one is on its way is refused.
    await me.put(`/v1/outfits/${ticket.id}/profile`, CONFIRM).expect(409);
    await settle(me, ticket.id, (v) => v.status === 'MATCHED');

    await guest().post(`/v1/outfits/${ticket.id}/looks`, { look: 0, name: 'Barat' }).expect(401);
    await me.post(`/v1/outfits/${ticket.id}/looks`, { look: 7, name: 'Barat' }).expect(409);
    const saved = (
      await me.post(`/v1/outfits/${ticket.id}/looks`, { look: 0, name: 'Barat look' }).expect(201)
    ).body as { id: string };
    const looks = (await me.get('/v1/me/looks').expect(200)).body as SavedLook[];
    const look = looks.find((l) => l.id === saved.id);
    expect(look?.name).toBe('Barat look');
    expect(look?.items.map((i) => i.productId).sort()).toEqual(
      [necklace.productId, earrings.productId].sort(),
    );

    const data = (await me.get('/v1/me/export').expect(200)).body as CustomerDataExport;
    expect(data.outfits.map((o) => o.id)).toContain(ticket.id);
    expect(data.outfits.find((o) => o.id === ticket.id)?.description).toBe(DESCRIPTION);

    // Another customer cannot reach it.
    const stranger = await createUser(app, db, 'outfit-stranger');
    await as(stranger).get(`/v1/outfits/${ticket.id}`).expect(404);
    await as(stranger)
      .post(`/v1/outfits/${ticket.id}/looks`, { look: 0, name: 'Mine now' })
      .expect(404);
  });

  it('moves a browser’s outfit into the account of the customer who signs in with its key', async () => {
    const { ticket } = await matched();
    const joiner = await createUser(app, db, 'outfit-joiner');
    await as(joiner)
      .post(`/v1/outfits/${ticket.id}/looks`, { look: 0, name: 'No key' })
      .expect(404);
    await as(joiner, ticket.key)
      .post(`/v1/outfits/${ticket.id}/looks`, { look: 0, name: 'After signing in' })
      .expect(201);
    // It is theirs now: the cookie alone reaches it, and the key alone no longer does.
    await as(joiner).get(`/v1/outfits/${ticket.id}`).expect(200);
    await guest(ticket.key).get(`/v1/outfits/${ticket.id}`).expect(404);
  });

  it('limits how many outfits one address can match in a day', async () => {
    for (let i = 0; i < OUTFIT_GUEST_DAILY; i++) {
      await start(guest(), { description: DESCRIPTION, captcha: MOCK_CAPTCHA_TOKEN });
    }
    const res = await guest()
      .post('/v1/outfits', { description: DESCRIPTION, captcha: MOCK_CAPTCHA_TOKEN })
      .expect(429);
    expect((res.body as { code: string }).code).toBe('AI_LIMIT_REACHED');
    // A signed-in customer has their own, larger allowance.
    await start(as(customer), { description: DESCRIPTION });
  });

  it('deletes an outfit at once when asked', async () => {
    const { ticket, me } = await matched();
    await me.delete(`/v1/outfits/${ticket.id}`).expect(204);
    await me.get(`/v1/outfits/${ticket.id}`).expect(404);
    const { rows } = await db.query(
      `SELECT 1 FROM outfit_analyses WHERE id = $1 UNION ALL SELECT 1 FROM outfit_matches WHERE outfit_id = $1`,
      [ticket.id],
    );
    expect(rows).toHaveLength(0);
  });

  describe('photos', () => {
    it('checks the photo, measures its colours by part and asks about a disagreement', async () => {
      const ticket = await upload(as(customer), await dressPhoto(), {
        description: 'Blue kameez with a dupatta',
      });
      const me = as(customer);
      await me.post(`/v1/outfits/${ticket.id}/photo`).expect(202);
      const view = await settle(me, ticket.id, (v) => v.status !== 'ANALYSING');
      expect(view.status).toBe('READY');
      expect(view.analysis?.usedPhoto).toBe(true);
      // Measured from the pixels, not taken from the description.
      expect(view.analysis?.profile.colours.base).toMatchObject({
        family: 'MAROON',
        source: 'MEASURED',
      });
      expect(view.analysis?.profile.colours.dupatta).toMatchObject({
        family: 'GREEN',
        source: 'MEASURED',
      });
      expect(view.analysis?.questions).toMatchObject([
        { role: 'base', kind: 'DESCRIPTION', said: 'BLUE' },
      ]);
      expect(view.analysis?.palette[0]?.family).toBe('MAROON');

      // The customer sees their own photo through a short-lived link; it was re-encoded.
      expect(view.photoDeletesAt).not.toBeNull();
      const photo = await fetch(view.photoUrl ?? '');
      expect(photo.status).toBe(200);
      expect(photo.headers.get('content-type')).toBe('image/webp');
      const storage = app.get(StorageService);
      expect(await storage.size('quarantine', `outfits/${ticket.id}`)).toBeNull();

      // Deleting the outfit deletes the photo.
      await me.delete(`/v1/outfits/${ticket.id}`).expect(204);
      expect(await storage.size('private', outfitPhotoKey(ticket.id))).toBeNull();
    });

    it('turns away a blurred photo with a tip, and keeps nothing of it', async () => {
      const blurred = await sharp(await dressPhoto())
        .blur(14)
        .jpeg()
        .toBuffer();
      const ticket = await upload(as(customer), blurred);
      const me = as(customer);
      await me.post(`/v1/outfits/${ticket.id}/photo`).expect(202);
      const view = await settle(me, ticket.id, (v) => v.status !== 'ANALYSING');
      expect(view).toMatchObject({
        status: 'NEEDS_RETAKE',
        retakeReason: 'BLURRY',
        photoUrl: null,
      });
      const storage = app.get(StorageService);
      expect(await storage.size('private', outfitPhotoKey(ticket.id))).toBeNull();
      expect(await storage.size('quarantine', `outfits/${ticket.id}`)).toBeNull();
      await me.put(`/v1/outfits/${ticket.id}/profile`, CONFIRM).expect(409);
    });

    it('turns away a photo with no clothes in it, and a file that is not a photo', async () => {
      const none = await upload(as(customer), await dressPhoto(), {
        description: 'A view of the hills [mock:no-garment]',
      });
      await as(customer).post(`/v1/outfits/${none.id}/photo`).expect(202);
      const view = await settle(as(customer), none.id, (v) => v.status !== 'ANALYSING');
      expect(view).toMatchObject({ status: 'NEEDS_RETAKE', retakeReason: 'NO_GARMENT' });

      const fake = await upload(as(customer), Buffer.from('%PDF-1.4 not a photo at all'));
      await as(customer).post(`/v1/outfits/${fake.id}/photo`).expect(202);
      const refused = await settle(as(customer), fake.id, (v) => v.status !== 'ANALYSING');
      expect(refused).toMatchObject({ status: 'NEEDS_RETAKE', retakeReason: 'UNREADABLE' });
    });

    it('refuses to read a photo that was never uploaded', async () => {
      const ticket = await start(as(customer), {
        photo: { contentType: 'image/jpeg', sizeBytes: 1000 },
      });
      await as(customer).post(`/v1/outfits/${ticket.id}/photo`).expect(409);
    });

    it('deletes photos after 24 hours, except one a saved look keeps', async () => {
      const storage = app.get(StorageService);
      const runner = worker.get(OutfitRunner);
      const me = as(customer);
      const ready = async (client: Client) => {
        const ticket = await upload(client, await dressPhoto(), {
          description: DESCRIPTION,
          ...(client === me ? {} : { captcha: MOCK_CAPTCHA_TOKEN }),
        });
        const mine = client === me ? me : guest(ticket.key);
        await mine.post(`/v1/outfits/${ticket.id}/photo`).expect(202);
        await settle(mine, ticket.id, (v) => v.status === 'READY');
        return ticket;
      };
      const plain = await ready(me);
      const keptOne = await ready(me);
      const fresh = await ready(me);
      const browser = await ready(guest());

      await me.put(`/v1/outfits/${keptOne.id}/profile`, CONFIRM).expect(202);
      await settle(me, keptOne.id, (v) => v.status === 'MATCHED');
      const look = (
        await me.post(`/v1/outfits/${keptOne.id}/looks`, { look: 0, name: 'Kept' }).expect(201)
      ).body as { id: string };
      const kept = (await me.get(`/v1/outfits/${keptOne.id}`).expect(200)).body as OutfitView;
      expect(kept.photoDeletesAt).toBeNull();
      expect(kept.photoUrl).not.toBeNull();

      // A day passes for all but the fresh one.
      await db.query(
        `UPDATE outfit_analyses SET expires_at = now() - interval '1 minute' WHERE id = ANY($1::uuid[])`,
        [[plain.id, keptOne.id, browser.id]],
      );
      const swept = await runner.sweep();
      expect(swept.photos).toBeGreaterThanOrEqual(2);

      const has = async (id: string) =>
        (await storage.size('private', outfitPhotoKey(id))) !== null;
      expect(await has(plain.id)).toBe(false);
      expect(await has(browser.id)).toBe(false);
      expect(await has(keptOne.id)).toBe(true);
      expect(await has(fresh.id)).toBe(true);

      // The customer keeps what was understood; only the photo is gone.
      const after = (await me.get(`/v1/outfits/${plain.id}`).expect(200)).body as OutfitView;
      expect(after).toMatchObject({ status: 'READY', photoUrl: null, photoDeletesAt: null });
      expect(after.analysis).not.toBeNull();
      // An outfit made without an account goes entirely.
      await guest(browser.key).get(`/v1/outfits/${browser.id}`).expect(404);

      // Removing the look frees the photo for the next clean-up.
      await me.delete(`/v1/me/looks/${look.id}`).expect(204);
      await runner.sweep();
      expect(await has(keptOne.id)).toBe(false);
      expect(await has(fresh.id)).toBe(true);
      await me.delete(`/v1/outfits/${fresh.id}`).expect(204);
    });
  });
});
