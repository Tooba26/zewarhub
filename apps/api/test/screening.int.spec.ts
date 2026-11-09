import type { NestExpressApplication } from '@nestjs/platform-express';
import type {
  Application,
  PublicStore,
  ReviewCase,
  StaffAppeal,
  StoreReport,
} from '@zewarhub/contracts';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MOCK_CAPTCHA_TOKEN } from '../src/modules/reports/captcha.js';
import { createTestApp } from './helpers.js';
import { reviewKit, uniqueCnic, uniquePhone } from './review-kit.js';
import { createUser, ORIGIN, ownerDb, type TestUser } from './users.js';

describe('screening, reports and appeals', () => {
  let app: NestExpressApplication;
  let db: pg.Client;
  let reviewer: TestUser;
  let admin: TestUser;
  const kit = reviewKit(
    () => app,
    () => db,
  );
  const { as, readyStore, submit, move } = kit;

  /** Runs screening now, as a reviewer would, and returns the case with its latest assessment. */
  async function screened(storeId: string): Promise<ReviewCase> {
    await as(reviewer).post(`/v1/admin/stores/${storeId}/screening`).expect(200);
    return (await as(reviewer).get(`/v1/admin/stores/${storeId}/review`).expect(200))
      .body as ReviewCase;
  }

  const rules = (review: ReviewCase) => review.risk?.reasons.map((r) => r.rule) ?? [];

  async function submitted(label: string, options: Parameters<typeof readyStore>[1] = {}) {
    const store = await readyStore(label, options);
    await submit(store.owner, store.storeId, store.application.version);
    return store;
  }

  /** Takes a store all the way to a decision. */
  async function decided(storeId: string, to: 'APPROVED' | 'REJECTED') {
    await move(reviewer, storeId, { to: 'UNDER_REVIEW' }).expect(200);
    await move(admin, storeId, { to, reason: 'Decided in a test.' }).expect(200);
  }

  beforeAll(async () => {
    // One proxy hop, so each test report can come from its own address.
    app = await createTestApp({}, { AUTH_RATE_LIMIT: 'off', TRUST_PROXY_HOPS: '1' });
    db = await ownerDb();
    reviewer = await kit.staff('screen-reviewer', 'REVIEWER');
    admin = await kit.staff('screen-admin', 'ADMIN');
  });

  afterAll(async () => {
    await db.end();
    await app.close();
  });

  describe('screening', () => {
    it('queues screening on submission, and scores a clean store with no website at zero', async () => {
      const { storeId } = await submitted('clean');
      const { rows } = await db.query<{ count: string }>(
        `SELECT count(*) FROM outbox_events WHERE type = 'store.screen' AND payload->>'storeId' = $1`,
        [storeId],
      );
      expect(rows[0]?.count).toBe('1');
      const review = await screened(storeId);
      expect(review.risk).toMatchObject({ score: 0, band: 'LOW', reasons: [], website: null });
    });

    it('flags a CNIC already used by another store, naming the store but not its details', async () => {
      const cnic = uniqueCnic();
      const first = await submitted('cnic-first', { cnic });
      const second = await submitted('cnic-second', { cnic });
      const review = await screened(second.storeId);
      expect(rules(review)).toEqual(['IDENTITY_DOCUMENT_SHARED']);
      expect(review.risk).toMatchObject({ score: 40, band: 'HIGH' });
      expect(review.risk?.matches).toEqual([
        expect.objectContaining({ storeId: first.storeId, kinds: ['CNIC'] }),
      ]);
      expect(JSON.stringify(review.risk)).not.toContain(cnic);
    });

    it('flags the same document file on two stores', async () => {
      const sha256 = 'f'.repeat(64 - 8) + String(Date.now()).slice(-8);
      await submitted('file-first', { sha256 });
      const second = await submitted('file-second', { sha256 });
      const review = await screened(second.storeId);
      expect(review.risk?.matches[0]?.kinds).toContain('DOCUMENT_FILE');
      expect(rules(review)).toContain('IDENTITY_DOCUMENT_SHARED');
    });

    it('flags a near-identical identity photo through its perceptual hash', async () => {
      const first = await submitted('photo-first');
      const second = await submitted('photo-second');
      const ids = async (storeId: string) =>
        (
          await db.query<{ id: string }>(
            `SELECT id FROM stored_files WHERE store_id = $1 ORDER BY created_at LIMIT 1`,
            [storeId],
          )
        ).rows[0]?.id;
      // Three bits apart: the same picture re-saved.
      const base = 0x5a5a_1234_9876_0f0fn;
      await db.query(
        `INSERT INTO image_fingerprints (file_id, store_id, dhash) VALUES ($1, $2, $3), ($4, $5, $6)`,
        [
          await ids(first.storeId),
          first.storeId,
          BigInt.asIntN(64, base).toString(),
          await ids(second.storeId),
          second.storeId,
          BigInt.asIntN(64, base ^ 0b1011n).toString(),
        ],
      );
      const review = await screened(second.storeId);
      expect(review.risk?.matches[0]).toMatchObject({
        storeId: first.storeId,
        kinds: ['DOCUMENT_IMAGE'],
      });
    });

    it('links a store to a rejected one through a shared phone number', async () => {
      const phone = uniquePhone();
      const rejected = await submitted('rejected-first', { contactPhone: phone });
      await decided(rejected.storeId, 'REJECTED');
      const retry = await submitted('retry', { contactPhone: phone });
      const review = await screened(retry.storeId);
      expect(rules(review)).toEqual(['LINKED_TO_CLOSED_STORE', 'PHONE_SHARED']);
      expect(review.risk?.score).toBe(50);
    });

    it('does not count what one owner shares between their own stores, unless one was rejected', async () => {
      const first = await submitted('owner-one');
      // The same person opening a second store, with the same CNIC and phone: legitimate.
      const { rows } = await db.query<{ phone_number: string }>(
        `SELECT phone_number FROM users WHERE id = $1`,
        [first.owner.id],
      );
      const secondStore = await request(app.getHttpServer())
        .post('/v1/stores')
        .set('origin', ORIGIN)
        .set('Cookie', first.owner.cookies)
        .send({ name: 'Second branch', storeType: 'FINE_JEWELLERY' })
        .expect(201);
      const secondId = (secondStore.body as { id: string }).id;
      const docs = [
        { kind: 'CNIC_FRONT', fileId: await kit.cleanFile(secondId, first.owner.id) },
        { kind: 'CNIC_BACK', fileId: await kit.cleanFile(secondId, first.owner.id) },
        { kind: 'PROOF_OF_ADDRESS', fileId: await kit.cleanFile(secondId, first.owner.id) },
      ];
      const saved = await as(first.owner)
        .patch(`/v1/stores/${secondId}/application`, {
          version: 0,
          legalName: 'Second branch traders',
          businessKind: 'COMPANY',
          description: 'The second branch of a family business, in the same city.',
          province: 'PUNJAB',
          city: 'Lahore',
          addressLine: 'Shop 2, Liberty Market',
          hasPhysicalShop: true,
          contactPhone: rows[0]?.phone_number,
          contactEmail: 'branch@shop.example',
          cnic: '35202-0000000-1',
          documents: docs,
        })
        .expect(200);
      await submit(first.owner, secondId, (saved.body as Application).version);
      const review = await screened(secondId);
      expect(review.risk?.score).toBe(0);
      expect(review.risk?.matches[0]).toMatchObject({ storeId: first.storeId });

      await decided(first.storeId, 'REJECTED');
      expect(rules(await screened(secondId))).toEqual(['LINKED_TO_CLOSED_STORE']);
    });

    it('checks a submitted website: young and unproven domains are flagged, .pk age is unknown', async () => {
      const fresh = await submitted('fresh-site', { website: 'https://fresh-gold.example' });
      const review = await screened(fresh.storeId);
      expect(rules(review)).toEqual(['DOMAIN_NOT_PROVEN', 'DOMAIN_RECENTLY_REGISTERED']);
      expect(review.risk?.website).toMatchObject({ domain: 'fresh-gold.example', proven: false });

      const pk = await submitted('pk-site', { website: 'https://www.noorgold.com.pk' });
      const pkReview = await screened(pk.storeId);
      expect(rules(pkReview)).toEqual(['DOMAIN_NOT_PROVEN']);
      expect(pkReview.risk?.website?.age).toMatchObject({ state: 'unknown' });
    });

    it('lets the seller prove their domain, which clears that finding', async () => {
      const { owner, storeId, application } = await readyStore('proven-site', {
        website: 'https://proven-shop.example/about',
      });
      const before = await as(owner).get(`/v1/stores/${storeId}/domain-verification`).expect(200);
      expect(before.body).toMatchObject({
        domain: 'proven-shop.example',
        txtName: '_zewarhub.proven-shop.example',
        verifiedAt: null,
      });
      const checked = await as(owner)
        .post(`/v1/stores/${storeId}/domain-verification/check`)
        .expect(200);
      expect(checked.body).toMatchObject({
        method: 'DNS',
        verifiedAt: expect.any(String) as unknown,
      });
      await submit(owner, storeId, application.version);
      expect(rules(await screened(storeId))).toEqual([]);

      // Without a website there is nothing to prove.
      const none = await readyStore('no-site');
      const empty = await as(none.owner)
        .get(`/v1/stores/${none.storeId}/domain-verification`)
        .expect(200);
      expect(empty.body).toEqual({});
    });

    it('cannot decide: maximum risk changes no status and writes no status event', async () => {
      const cnic = uniqueCnic();
      const phone = uniquePhone();
      const closed = await submitted('max-closed', { cnic, contactPhone: phone });
      await decided(closed.storeId, 'REJECTED');
      const risky = await submitted('max-risky', {
        cnic,
        contactPhone: phone,
        website: 'https://fresh-nohttps.example',
      });
      const count = async () =>
        Number(
          (
            await db.query<{ count: string }>(
              `SELECT count(*) FROM store_status_events WHERE store_id = $1`,
              [risky.storeId],
            )
          ).rows[0]?.count,
        );
      const eventsBefore = await count();
      const review = await screened(risky.storeId);
      expect(review.risk?.score).toBe(100);
      expect(review.risk?.band).toBe('HIGH');
      expect(review.store.status).toBe('SUBMITTED');
      expect(await count()).toBe(eventsBefore);

      // High risk goes to the top of the queue.
      const queue = await as(reviewer).get('/v1/admin/review-queue?status=SUBMITTED').expect(200);
      const items = (queue.body as { items: { storeId: string; risk: { band: string } | null }[] })
        .items;
      expect(items[0]?.risk?.band).toBe('HIGH');
    });

    it('keeps findings from sellers, even through the database', async () => {
      const cnic = uniqueCnic();
      await submitted('hidden-first', { cnic });
      const second = await submitted('hidden-second', { cnic });
      await screened(second.storeId);
      const application = await as(second.owner)
        .get(`/v1/stores/${second.storeId}/application`)
        .expect(200);
      expect(JSON.stringify(application.body)).not.toMatch(/risk|IDENTITY_DOCUMENT/i);
      await as(second.owner).post(`/v1/admin/stores/${second.storeId}/screening`).expect(404);

      await db.query('BEGIN');
      try {
        await db.query(`SET LOCAL ROLE zewar_app`);
        await db.query(`SELECT set_config('app.store_id', $1, true)`, [second.storeId]);
        const { rows } = await db.query(`SELECT * FROM risk_assessments WHERE store_id = $1`, [
          second.storeId,
        ]);
        expect(rows).toEqual([]);
      } finally {
        await db.query('ROLLBACK');
      }
    });
  });

  describe('reports from the public', () => {
    const report = (
      storeId: string,
      body: object,
      ip = `203.0.113.${String(Math.floor(Math.random() * 200))}`,
    ) =>
      request(app.getHttpServer())
        .post(`/v1/public/stores/${storeId}/reports`)
        .set('origin', ORIGIN)
        .set('x-forwarded-for', ip)
        .send(body);

    const valid = {
      category: 'COUNTERFEIT',
      details: 'The 22K set I bought tested as gold-plated silver.',
      captcha: MOCK_CAPTCHA_TOKEN,
    };

    it('only shows approved stores publicly, and suspended ones as unavailable', async () => {
      const draft = await readyStore('public-draft');
      await request(app.getHttpServer()).get(`/v1/public/stores/${draft.storeId}`).expect(404);
      await report(draft.storeId, valid).expect(404);

      const store = await submitted('public-approved');
      await decided(store.storeId, 'APPROVED');
      const shown = await request(app.getHttpServer())
        .get(`/v1/public/stores/${store.storeId}`)
        .expect(200);
      expect(shown.body).toMatchObject({ available: true, city: 'Lahore' });

      await move(admin, store.storeId, { to: 'SUSPENDED', reason: 'Checking reports.' }).expect(
        200,
      );
      const hidden = (await request(app.getHttpServer()).get(`/v1/public/stores/${store.storeId}`))
        .body as PublicStore;
      expect(hidden).toEqual({
        id: store.storeId,
        name: expect.any(String) as unknown,
        storeTypes: [],
        city: null,
        available: false,
      });
    });

    it('takes a report into the staff queue without touching the store', async () => {
      const store = await submitted('reported');
      await decided(store.storeId, 'APPROVED');
      await report(store.storeId, { ...valid, captcha: 'wrong' }).expect(400);
      await report(store.storeId, { ...valid, details: 'short' }).expect(400);
      await report(store.storeId, { ...valid, reporterEmail: 'buyer@example.com' }).expect(202);

      const { rows } = await db.query<{ status: string }>(
        `SELECT status FROM stores WHERE id = $1`,
        [store.storeId],
      );
      expect(rows[0]?.status).toBe('APPROVED');

      // Sellers cannot see reports about their store; staff can.
      await as(store.owner).get('/v1/admin/reports').expect(404);
      const list = await as(reviewer).get('/v1/admin/reports?status=OPEN').expect(200);
      const found = (list.body as { items: StoreReport[] }).items.find(
        (r) => r.storeId === store.storeId,
      );
      expect(found).toMatchObject({ category: 'COUNTERFEIT', reporterEmail: 'buyer@example.com' });

      // Suspending with the report links them and closes it as actioned.
      await move(admin, store.storeId, {
        to: 'SUSPENDED',
        reason: 'Purity misrepresented, per a buyer report.',
        reportId: found?.id,
      }).expect(200);
      const review = (await as(admin).get(`/v1/admin/stores/${store.storeId}/review`))
        .body as ReviewCase;
      expect(review.reports[0]).toMatchObject({ status: 'ACTIONED' });
      const { rows: suspensions } = await db.query<{ report_id: string; lifted_at: Date | null }>(
        `SELECT report_id, lifted_at FROM suspensions WHERE store_id = $1`,
        [store.storeId],
      );
      expect(suspensions).toEqual([{ report_id: found?.id, lifted_at: null }]);

      await move(admin, store.storeId, {
        to: 'UNDER_REVIEW',
        reason: 'Reinstatement review.',
      }).expect(200);
      const { rows: lifted } = await db.query<{ lifted_at: Date | null }>(
        `SELECT lifted_at FROM suspensions WHERE store_id = $1`,
        [store.storeId],
      );
      expect(lifted[0]?.lifted_at).not.toBeNull();
    });

    it('limits reports from one address', async () => {
      const store = await submitted('flooded');
      await decided(store.storeId, 'APPROVED');
      const ip = '198.51.100.77';
      for (let i = 0; i < 5; i += 1) await report(store.storeId, valid, ip).expect(202);
      await report(store.storeId, valid, ip).expect(429);
    });

    it('lets staff dismiss a report with a note', async () => {
      const store = await submitted('dismissed');
      await decided(store.storeId, 'APPROVED');
      await report(store.storeId, { ...valid, category: 'OTHER' }).expect(202);
      const list = await as(reviewer).get('/v1/admin/reports').expect(200);
      const id = (list.body as { items: StoreReport[] }).items.find(
        (r) => r.storeId === store.storeId,
      )?.id;
      await as(reviewer)
        .post(`/v1/admin/reports/${id ?? ''}/resolve`, {
          outcome: 'DISMISSED',
          note: 'No evidence given.',
        })
        .expect(200);
      await as(reviewer)
        .post(`/v1/admin/reports/${id ?? ''}/resolve`, { outcome: 'DISMISSED', note: 'Again.' })
        .expect(409);
    });
  });

  describe('appeals', () => {
    it('lets a rejected seller appeal once, and an admin deny it', async () => {
      const store = await submitted('appeal-deny');
      await as(store.owner)
        .post(`/v1/stores/${store.storeId}/appeals`, {
          message: 'Please look again at our papers.',
        })
        .expect(409);
      await decided(store.storeId, 'REJECTED');
      const before = (await as(store.owner).get(`/v1/stores/${store.storeId}/application`))
        .body as Application;
      expect(before.canAppeal).toBe(true);

      const created = await as(store.owner)
        .post(`/v1/stores/${store.storeId}/appeals`, {
          message: 'Our hallmark certificate was issued last month; please see it attached.',
        })
        .expect(201);
      await as(store.owner)
        .post(`/v1/stores/${store.storeId}/appeals`, {
          message: 'A second appeal for the same thing.',
        })
        .expect(409);
      const appealId = (created.body as { id: string }).id;

      const list = await as(reviewer).get('/v1/admin/appeals').expect(200);
      expect(
        (list.body as { items: StaffAppeal[] }).items.find((a) => a.id === appealId),
      ).toMatchObject({
        against: 'REJECTED',
        decisionReason: 'Decided in a test.',
      });
      // Only admins decide appeals.
      await as(reviewer)
        .post(`/v1/admin/appeals/${appealId}/decide`, {
          outcome: 'GRANTED',
          response: 'Looks fine.',
        })
        .expect(404);
      await as(admin)
        .post(`/v1/admin/appeals/${appealId}/decide`, {
          outcome: 'DENIED',
          response: 'The certificate does not match the registered name.',
        })
        .expect(200);
      const after = (await as(store.owner).get(`/v1/stores/${store.storeId}/application`))
        .body as Application;
      expect(after).toMatchObject({
        status: 'REJECTED',
        canAppeal: false,
        appeal: { status: 'DENIED' },
      });
    });

    it('reopens the review when an appeal against a suspension is granted', async () => {
      const store = await submitted('appeal-grant');
      await decided(store.storeId, 'APPROVED');
      await move(admin, store.storeId, {
        to: 'SUSPENDED',
        reason: 'Unverified complaints.',
      }).expect(200);
      const created = await as(store.owner)
        .post(`/v1/stores/${store.storeId}/appeals`, {
          message: 'The complaints came from a competitor; here are our customer receipts.',
        })
        .expect(201);
      await as(admin)
        .post(`/v1/admin/appeals/${(created.body as { id: string }).id}/decide`, {
          outcome: 'GRANTED',
          response: 'We will review the store again.',
        })
        .expect(200);
      const review = (await as(admin).get(`/v1/admin/stores/${store.storeId}/review`))
        .body as ReviewCase;
      expect(review).toMatchObject({
        store: { status: 'UNDER_REVIEW' },
        assignee: { id: admin.id },
        appeal: { status: 'GRANTED' },
      });
      expect(review.history.at(-1)).toMatchObject({ to: 'UNDER_REVIEW', actor: { id: admin.id } });
      const { rows } = await db.query<{ count: string }>(
        `SELECT count(*) FROM outbox_events WHERE type = 'store.appeal-email' AND payload->>'url' LIKE $1`,
        [`%${store.storeId}%`],
      );
      expect(rows[0]?.count).toBe('1');
      const { rows: suspensions } = await db.query<{ lifted_at: Date | null }>(
        `SELECT lifted_at FROM suspensions WHERE store_id = $1`,
        [store.storeId],
      );
      expect(suspensions[0]?.lifted_at).not.toBeNull();
    });

    it('lets no one but the owner appeal', async () => {
      const store = await submitted('appeal-owner');
      await decided(store.storeId, 'REJECTED');
      const stranger = await createUser(app, db, 'appeal-stranger');
      await as(stranger)
        .post(`/v1/stores/${store.storeId}/appeals`, {
          message: 'Appealing a store that is not mine.',
        })
        .expect(404);
    });
  });
});
