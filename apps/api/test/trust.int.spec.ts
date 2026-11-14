import type { INestApplicationContext } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type {
  FileSummary,
  MetalRate,
  Product,
  TrustScore,
  UploadTicket,
  VariantPricing,
  VerificationRecord,
} from '@zewarhub/contracts';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TrustProcessor } from '../src/modules/trust/trust.processor.js';
import { WorkerModule } from '../src/worker.module.js';
import { createTestApp } from './helpers.js';
import { reviewKit } from './review-kit.js';
import { createStore, createUser, ORIGIN, ownerDb, type TestUser } from './users.js';

const PDF = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\ntrailer\n%%EOF\n');

/** Rs 25,000 a gram of pure gold, entered as Rs 291,600 a tola of 11.664 g. */
const GOLD_PER_TOLA = 29_160_000;
const RULE = {
  enabled: true,
  makingChargeMinor: 500_000,
  makingPerGramMinor: 100_000,
  gemstoneValueMinor: 2_000_000,
  markupBps: 500,
};

describe('trust and pricing', () => {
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

  let admin: TestUser;
  let reviewer: TestUser;
  let owner: TestUser;
  let storeId: string;
  let productId: string;
  let variantId: string;

  async function approvedStore(label: string) {
    const ready = await kit.readyStore(label);
    await kit.submit(ready.owner, ready.storeId, ready.application.version);
    await kit.move(admin, ready.storeId, { to: 'UNDER_REVIEW' }).expect(200);
    await kit.move(admin, ready.storeId, { to: 'APPROVED', reason: 'Checked.' }).expect(200);
    return ready;
  }

  /** A 22K ring weighing 10 g net, written directly: the catalogue has its own tests. */
  async function ring(store: string, userId: string, type = 'FINE_JEWELLERY') {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO products (store_id, product_type, title_en, created_by, updated_by, updated_at)
       VALUES ($1, $2, 'Polki ring', $3, $3, now()) RETURNING id`,
      [store, type, userId],
    );
    const product = rows[0]?.id ?? '';
    if (type === 'FINE_JEWELLERY') {
      await db.query(
        `INSERT INTO product_jewellery_details (product_id, store_id, metal, fineness)
         VALUES ($1, $2, 'GOLD', 916)`,
        [product, store],
      );
    }
    const variant = await db.query<{ id: string }>(
      `INSERT INTO product_variants (product_id, store_id, price_minor, net_weight_mg, position)
       VALUES ($1, $2, 100, 10000, 0) RETURNING id`,
      [product, store],
    );
    const id = variant.rows[0]?.id ?? '';
    await db.query(
      `INSERT INTO inventory_levels (variant_id, store_id, updated_at) VALUES ($1, $2, now())`,
      [id, store],
    );
    return { product, variant: id };
  }

  const priceOf = async (id: string) =>
    Number(
      (
        await db.query<{ price_minor: string }>(
          `SELECT price_minor FROM product_variants WHERE id = $1`,
          [id],
        )
      ).rows[0]?.price_minor,
    );

  beforeAll(async () => {
    app = await createTestApp({}, { AUTH_RATE_LIMIT: 'off' });
    worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    await worker.init();
    db = await ownerDb();
    admin = await kit.staff('trust-admin', 'ADMIN');
    reviewer = await kit.staff('trust-reviewer', 'REVIEWER');
    const ready = await approvedStore('trust');
    owner = ready.owner;
    storeId = ready.storeId;
    ({ product: productId, variant: variantId } = await ring(storeId, owner.id));
  });

  afterAll(async () => {
    await db.end();
    await worker.close();
    await app.close();
  });

  describe('rates and settings', () => {
    it('lets only admins enter rates, converting tola prices with the tola setting', async () => {
      // Staff routes answer 404 to anyone without the role, as everywhere else.
      await as(reviewer)
        .post('/v1/admin/pricing/rates', { metal: 'GOLD', unit: 'TOLA', priceMinor: GOLD_PER_TOLA })
        .expect(404);
      await as(owner)
        .post('/v1/admin/pricing/rates', { metal: 'GOLD', unit: 'TOLA', priceMinor: GOLD_PER_TOLA })
        .expect(404);
      const rates = (
        await as(admin)
          .post('/v1/admin/pricing/rates', {
            metal: 'GOLD',
            unit: 'TOLA',
            priceMinor: GOLD_PER_TOLA,
          })
          .expect(201)
      ).body as MetalRate[];
      expect(rates[0]).toMatchObject({
        metal: 'GOLD',
        perGramMinor: 2_500_000,
        perTolaMinor: GOLD_PER_TOLA,
        enteredUnit: 'TOLA',
        stale: false,
      });
      // Reviewers can read them.
      await as(reviewer).get('/v1/admin/pricing/rates').expect(200);
      // Rates are a history: the application cannot change one.
      await expect(
        db.query(`SET ROLE zewar_app; UPDATE metal_rates SET per_gram_minor = 1; RESET ROLE`),
      ).rejects.toThrow();
      await db.query('RESET ROLE');
    });

    it('keeps the tola and the allowed rate age as audited settings', async () => {
      const current = (await as(reviewer).get('/v1/admin/pricing/settings').expect(200))
        .body as object;
      expect(current).toEqual({ tolaMg: 11_664, rateMaxAgeHours: 24 });
      await put(reviewer, '/v1/admin/pricing/settings', {
        tolaMg: 11_664,
        rateMaxAgeHours: 48,
      }).expect(404);
      await put(admin, '/v1/admin/pricing/settings', { tolaMg: 10, rateMaxAgeHours: 48 }).expect(
        400,
      );
      await put(admin, '/v1/admin/pricing/settings', {
        tolaMg: 11_664,
        rateMaxAgeHours: 48,
      }).expect(200);
      const { rows } = await db.query(
        `SELECT 1 FROM audit_logs WHERE action = 'platform.settings_changed' AND actor_user_id = $1`,
        [admin.id],
      );
      expect(rows).toHaveLength(1);
      await put(admin, '/v1/admin/pricing/settings', {
        tolaMg: 11_664,
        rateMaxAgeHours: 24,
      }).expect(200);
    });
  });

  describe('formula pricing', () => {
    const rulePath = () =>
      `/v1/stores/${storeId}/pricing/products/${productId}/variants/${variantId}`;

    it('prices a variant from the rate, matching the hand calculation', async () => {
      const pricing = (await put(owner, rulePath(), RULE).expect(200)).body as VariantPricing[];
      // 10 g × 0.916 × Rs 25,000 = Rs 229,000; making Rs 15,000; stones Rs 20,000; 5% markup.
      expect(pricing[0]?.priceMinor).toBe(27_720_000);
      expect(pricing[0]?.quote).toMatchObject({
        status: 'APPLIED',
        breakdown: {
          metalValueMinor: 22_900_000,
          makingMinor: 1_500_000,
          markupMinor: 1_320_000,
          totalMinor: 27_720_000,
        },
      });
      expect(await priceOf(variantId)).toBe(27_720_000);
    });

    it('keeps the rule price when the editor saves, and recalculates when the weight changes', async () => {
      const product = (
        await as(owner).get(`/v1/stores/${storeId}/products/${productId}`).expect(200)
      ).body as Product;
      const variant = product.variants[0];
      if (!variant) throw new Error('No variant');
      const base = { id: variant.id, label: null, sku: null, size: null, grossWeightMg: null };
      await as(owner)
        .patch(`/v1/stores/${storeId}/products/${productId}`, {
          version: product.version,
          variants: [{ ...base, priceMinor: 1, netWeightMg: 10_000 }],
        })
        .expect(200);
      expect(await priceOf(variantId)).toBe(27_720_000);

      const again = (await as(owner).get(`/v1/stores/${storeId}/products/${productId}`).expect(200))
        .body as Product;
      await as(owner)
        .patch(`/v1/stores/${storeId}/products/${productId}`, {
          version: again.version,
          variants: [{ ...base, priceMinor: 1, netWeightMg: 20_000 }],
        })
        .expect(200);
      // 20 g: metal Rs 458,000; making Rs 25,000; stones Rs 20,000; subtotal Rs 503,000; +5%.
      expect(await priceOf(variantId)).toBe(52_815_000);
    });

    it('follows a new rate in the background', async () => {
      await as(admin)
        .post('/v1/admin/pricing/rates', { metal: 'GOLD', unit: 'GRAM', priceMinor: 2_600_000 })
        .expect(201);
      await worker.get(TrustProcessor).reprice('GOLD');
      // 20 g × 0.916 × Rs 26,000 = Rs 476,320; + Rs 45,000; = Rs 521,320; +5% = Rs 547,386.
      expect(await priceOf(variantId)).toBe(54_738_600);
      const { rows } = await db.query<{ status: string }>(
        `SELECT status FROM price_calculations WHERE variant_id = $1 ORDER BY created_at`,
        [variantId],
      );
      expect(rows.map((r) => r.status)).toEqual(['APPLIED', 'APPLIED', 'APPLIED']);
    });

    it('freezes prices on an out-of-date rate and tells the store once', async () => {
      await db.query(
        `UPDATE metal_rates SET effective_at = now() - interval '30 hours' WHERE metal = 'GOLD'`,
      );
      const before = await priceOf(variantId);
      const processor = worker.get(TrustProcessor);
      expect((await processor.staleCheck()).alerted).toBe(1);
      expect(await priceOf(variantId)).toBe(before);
      const pricing = (
        await as(owner).get(`/v1/stores/${storeId}/pricing/products/${productId}`).expect(200)
      ).body as VariantPricing[];
      expect(pricing[0]?.quote?.status).toBe('FROZEN');
      const emails = await db.query(
        `SELECT 1 FROM outbox_events WHERE type = 'pricing.rates-stale' AND payload->>'storeName' IS NOT NULL`,
      );
      expect(emails.rows.length).toBeGreaterThan(0);
      // Only once per rate.
      expect((await processor.staleCheck()).alerted).toBe(0);
      await db.query(`UPDATE metal_rates SET effective_at = now() WHERE metal = 'GOLD'`);
    });

    it('refuses a rule for jewellery that is not fine jewellery, or for another store', async () => {
      const other = await createUser(app, db, 'trust-other');
      const otherStore = await createStore(app, other, 'Other Trust');
      const plain = await ring(otherStore, other.id, 'ARTIFICIAL_JEWELLERY');
      await put(
        other,
        `/v1/stores/${otherStore}/pricing/products/${plain.product}/variants/${plain.variant}`,
        RULE,
      ).expect(400);
      // The owner of one store cannot set a rule on another store's variant.
      await put(
        owner,
        `/v1/stores/${storeId}/pricing/products/${plain.product}/variants/${plain.variant}`,
        RULE,
      ).expect(404);
    });
  });

  describe('trust score', () => {
    it('counts what was checked, and rises when policies are published', async () => {
      const first = (await as(owner).get(`/v1/stores/${storeId}/trust`).expect(200))
        .body as TrustScore;
      expect(first.criteria.find((c) => c.key === 'approved')?.met).toBe(true);
      expect(first.criteria.find((c) => c.key === 'policiesPublished')?.met).toBe(false);
      await put(owner, `/v1/stores/${storeId}/policies`, {
        returnsEn: 'Returns within 7 days in original condition, with the receipt and certificate.',
        returnsUr: null,
        deliveryEn: 'Insured delivery across Pakistan in 3 to 5 working days, tracked by courier.',
        deliveryUr: null,
      }).expect(200);
      const second = (await as(owner).get(`/v1/stores/${storeId}/trust`).expect(200))
        .body as TrustScore;
      expect(second.criteria.find((c) => c.key === 'policiesPublished')?.met).toBe(true);
      expect(second.score).toBeGreaterThan(first.score);
      // A snapshot is kept for each change, not each read.
      const count = async () =>
        (await db.query(`SELECT 1 FROM trust_snapshots WHERE store_id = $1`, [storeId])).rows
          .length;
      const before = await count();
      await as(owner).get(`/v1/stores/${storeId}/trust`).expect(200);
      expect(await count()).toBe(before);
    });

    it('is 0 for a store that is not approved', async () => {
      const user = await createUser(app, db, 'trust-draft');
      const draft = await createStore(app, user, 'Draft Trust');
      const score = (await as(user).get(`/v1/stores/${draft}/trust`).expect(200))
        .body as TrustScore;
      expect(score.score).toBe(0);
    });

    it('refreshes approved stores in the background', async () => {
      expect((await worker.get(TrustProcessor).refreshAll()).stores).toBeGreaterThan(0);
    });
  });

  describe('certificates and hallmarks', () => {
    async function uploadDocument(): Promise<string> {
      const ticket = (
        await as(owner)
          .post(`/v1/stores/${storeId}/verifications/uploads`, {
            fileName: 'certificate.pdf',
            contentType: 'application/pdf',
            sizeBytes: PDF.length,
          })
          .expect(201)
      ).body as UploadTicket;
      const form = new FormData();
      for (const [name, value] of Object.entries(ticket.fields)) form.append(name, value);
      form.append('file', new Blob([PDF], { type: 'application/pdf' }));
      expect((await fetch(ticket.url, { method: 'POST', body: form })).status).toBeLessThan(300);
      await as(owner)
        .post(`/v1/stores/${storeId}/verifications/uploads/${ticket.fileId}/complete`)
        .expect(202);
      const deadline = Date.now() + 30_000;
      for (;;) {
        const file = (
          await as(owner)
            .get(`/v1/stores/${storeId}/verifications/uploads/${ticket.fileId}`)
            .expect(200)
        ).body as FileSummary;
        if (file.status !== 'SCANNING' && file.status !== 'AWAITING_UPLOAD') {
          expect(file.status).toBe('CLEAN');
          return ticket.fileId;
        }
        if (Date.now() > deadline) throw new Error('Scan did not finish');
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    }

    const base = () => `/v1/stores/${storeId}/verifications/products/${productId}`;

    it('starts as declared by the seller and moves up only when staff review the document', async () => {
      const fileId = await uploadDocument();
      const record = (
        await as(owner)
          .post(base(), {
            kind: 'CERTIFICATE',
            issuer: 'PGTL Lahore',
            number: 'C-2231',
            issuedOn: '2026-01-05',
            fileId,
          })
          .expect(201)
      ).body as VerificationRecord;
      expect(record).toMatchObject({ level: 'SELLER_DECLARED', hasDocument: true });

      const queue = (await as(reviewer).get('/v1/admin/verifications').expect(200)).body as {
        id: string;
      }[];
      expect(queue.map((q) => q.id)).toContain(record.id);

      const reviewed = (
        await as(reviewer)
          .post(`/v1/admin/verifications/${record.id}/decision`, { decision: 'DOCUMENT_REVIEWED' })
          .expect(200)
      ).body as VerificationRecord;
      expect(reviewed.level).toBe('DOCUMENT_REVIEWED');
      // Issuer confirmation needs a note saying how.
      await as(reviewer)
        .post(`/v1/admin/verifications/${record.id}/decision`, { decision: 'ISSUER_CONFIRMED' })
        .expect(400);
      await as(reviewer)
        .post(`/v1/admin/verifications/${record.id}/decision`, {
          decision: 'ISSUER_CONFIRMED',
          note: 'Confirmed by phone with PGTL.',
        })
        .expect(200);
      // Sellers have no route to change a level, and the database refuses it from the store.
      await expect(
        db.query(
          `SET ROLE zewar_app; SELECT set_config('app.store_id', $1, false);
           UPDATE product_verifications SET level = 'ISSUER_CONFIRMED' WHERE id = $2`,
          [storeId, record.id],
        ),
      ).rejects.toThrow();
      await db.query('RESET ROLE');
    });

    it('cannot mark a record without a document as reviewed, and needs a reason to turn one down', async () => {
      const bare = (
        await as(owner)
          .post(base(), {
            kind: 'HALLMARK',
            issuer: 'Karachi assay office',
            number: 'H-9',
            issuedOn: null,
            fileId: null,
          })
          .expect(201)
      ).body as VerificationRecord;
      await as(reviewer)
        .post(`/v1/admin/verifications/${bare.id}/decision`, { decision: 'DOCUMENT_REVIEWED' })
        .expect(409);
      await as(reviewer)
        .post(`/v1/admin/verifications/${bare.id}/decision`, { decision: 'REJECTED' })
        .expect(400);
    });

    it('refuses a document from another store', async () => {
      const other = await createUser(app, db, 'trust-thief');
      const otherStore = await createStore(app, other, 'Thief');
      const theirs = await ring(otherStore, other.id);
      const fileId = await uploadDocument();
      await as(other)
        .post(`/v1/stores/${otherStore}/verifications/products/${theirs.product}`, {
          kind: 'CERTIFICATE',
          issuer: 'Somewhere',
          number: 'X-1',
          issuedOn: null,
          fileId,
        })
        .expect(400);
    });
  });
});
