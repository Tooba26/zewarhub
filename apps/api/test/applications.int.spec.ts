import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Application, ReviewCase } from '@zewarhub/contracts';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers.js';
import { secretFromUri, totp } from './totp.js';
import {
  createStore,
  createUser,
  ORIGIN,
  ownerDb,
  PASSWORD,
  signInAgain,
  type TestUser,
} from './users.js';

const CNIC = '35202-1234567-1';

const COMPLETE = {
  storeTypes: ['FINE_JEWELLERY', 'HANDMADE_ART'],
  legalName: 'Noor Jewellers (Pvt) Ltd',
  businessKind: 'COMPANY',
  description: 'Family goldsmiths in Lahore since 1987, making bridal sets to order.',
  yearsInBusiness: 38,
  province: 'PUNJAB',
  city: 'Lahore',
  addressLine: 'Shop 12, Anarkali Bazaar',
  hasPhysicalShop: true,
  contactPhone: '+923001234567',
  contactEmail: 'shop@noor.example',
  instagram: '@noorjewellers',
};

describe('store applications and review', () => {
  let app: NestExpressApplication;
  let db: pg.Client;
  let reviewer: TestUser;
  let admin: TestUser;

  const as = (user: TestUser) => ({
    get: (path: string) => request(app.getHttpServer()).get(path).set('Cookie', user.cookies),
    post: (path: string, body: object = {}) =>
      request(app.getHttpServer())
        .post(path)
        .set('origin', ORIGIN)
        .set('Cookie', user.cookies)
        .send(body),
    patch: (path: string, body: object) =>
      request(app.getHttpServer())
        .patch(path)
        .set('origin', ORIGIN)
        .set('Cookie', user.cookies)
        .send(body),
    delete: (path: string) =>
      request(app.getHttpServer()).delete(path).set('origin', ORIGIN).set('Cookie', user.cookies),
  });

  async function staff(label: string, role: 'REVIEWER' | 'ADMIN'): Promise<TestUser> {
    const user = await createUser(app, db, label);
    const enabled = await as(user)
      .post('/v1/auth/two-factor/enable', { password: PASSWORD })
      .expect(200);
    const secret = secretFromUri((enabled.body as { totpURI: string }).totpURI);
    await as(user)
      .post('/v1/auth/two-factor/verify-totp', { code: totp(secret) })
      .expect(200);
    await db.query(`UPDATE users SET platform_role = $2 WHERE id = $1`, [user.id, role]);
    return signInAgain(app, user, secret);
  }

  /** A checked document, written directly: the scanning pipeline has its own tests. */
  async function cleanFile(storeId: string, userId: string, status = 'CLEAN') {
    const id = randomUUID();
    await db.query(
      `INSERT INTO stored_files (id, store_id, uploaded_by, purpose, file_name, declared_type,
         size_bytes, status, sha256, storage_key)
       VALUES ($1, $2, $3, 'VERIFICATION_DOCUMENT', $4, 'application/pdf', 100, $5, $6, $7)`,
      [id, storeId, userId, `${id}.pdf`, status, 'a'.repeat(64), `documents/${storeId}/${id}`],
    );
    return id;
  }

  const verifyPhone = (userId: string) =>
    db.query(`UPDATE users SET phone_number = $2, phone_number_verified = true WHERE id = $1`, [
      userId,
      `+92300${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`,
    ]);

  /** An owner with a store whose application is complete, ready to submit. */
  async function readyStore(label: string) {
    const owner = await createUser(app, db, label);
    const storeId = await createStore(app, owner, `${label} store`);
    await verifyPhone(owner.id);
    const documents = [
      { kind: 'CNIC_FRONT', fileId: await cleanFile(storeId, owner.id) },
      { kind: 'CNIC_BACK', fileId: await cleanFile(storeId, owner.id) },
      { kind: 'PROOF_OF_ADDRESS', fileId: await cleanFile(storeId, owner.id) },
    ];
    const saved = await as(owner)
      .patch(`/v1/stores/${storeId}/application`, {
        ...COMPLETE,
        version: 0,
        cnic: CNIC,
        documents,
      })
      .expect(200);
    return { owner, storeId, application: saved.body as Application, documents };
  }

  const submit = (owner: TestUser, storeId: string, version: number) =>
    as(owner).post(`/v1/stores/${storeId}/application/submit`, { version, declaration: true });

  const move = (user: TestUser, storeId: string, body: object) =>
    as(user).post(`/v1/admin/stores/${storeId}/transitions`, body);

  beforeAll(async () => {
    app = await createTestApp({}, { AUTH_RATE_LIMIT: 'off' });
    db = await ownerDb();
    reviewer = await staff('reviewer', 'REVIEWER');
    admin = await staff('admin', 'ADMIN');
  });

  afterAll(async () => {
    await db.end();
    await app.close();
  });

  it('starts as an editable draft that lists what is missing', async () => {
    const owner = await createUser(app, db, 'fresh');
    const storeId = await createStore(app, owner, 'Fresh');
    const response = await as(owner).get(`/v1/stores/${storeId}/application`).expect(200);
    const application = response.body as Application;
    expect(application).toMatchObject({ status: 'DRAFT', editable: true, version: 0 });
    expect(application.fields.storeTypes).toEqual(['FINE_JEWELLERY']);
    expect(application.issues).toEqual(
      expect.arrayContaining([
        'legalName',
        'cnic',
        'documents.CNIC_FRONT',
        'documents.PROOF_OF_ADDRESS',
        'phoneVerified',
      ]),
    );
    // Website and social links are optional.
    expect(application.issues).not.toContain('website');
    expect(application.issues).not.toContain('instagram');
  });

  it('saves in parts with optimistic locking, and refuses invalid values', async () => {
    const owner = await createUser(app, db, 'saver');
    const storeId = await createStore(app, owner, 'Saver');
    const first = await as(owner)
      .patch(`/v1/stores/${storeId}/application`, { version: 0, legalName: 'Saver Gold' })
      .expect(200);
    expect(first.body).toMatchObject({ version: 1, fields: { legalName: 'Saver Gold' } });

    // A second tab still holding version 0 cannot overwrite the newer save.
    await as(owner)
      .patch(`/v1/stores/${storeId}/application`, { version: 0, legalName: 'Stale' })
      .expect(409);

    await as(owner)
      .patch(`/v1/stores/${storeId}/application`, { version: 1, contactPhone: '0300 1234567' })
      .expect(400);
    await as(owner)
      .patch(`/v1/stores/${storeId}/application`, { version: 1, website: 'http://plain.example' })
      .expect(400);
    await as(owner)
      .patch(`/v1/stores/${storeId}/application`, { version: 1, cnic: '12345' })
      .expect(400);
    await as(owner)
      .patch(`/v1/stores/${storeId}/application`, { version: 1, storeTypes: ['GOLD_BARS'] })
      .expect(400);
    // Unknown fields are refused rather than silently dropped.
    await as(owner)
      .patch(`/v1/stores/${storeId}/application`, { version: 1, status: 'APPROVED' })
      .expect(400);

    const cleared = await as(owner)
      .patch(`/v1/stores/${storeId}/application`, { version: 1, legalName: null })
      .expect(200);
    expect(cleared.body).toMatchObject({ version: 2, fields: { legalName: null } });
  });

  it('encrypts the CNIC and only ever returns its last four digits', async () => {
    const { owner, storeId, application } = await readyStore('cnic');
    expect(application.cnicLast4).toBe('5671');
    expect(JSON.stringify(application)).not.toContain('3520212345671');

    const { rows } = await db.query<{ ciphertext: Buffer; last4: string; blind_index: string }>(
      `SELECT ciphertext, last4, blind_index FROM store_sensitive_fields
       WHERE store_id = $1 AND field = 'CNIC'`,
      [storeId],
    );
    expect(rows[0]?.last4).toBe('5671');
    expect(rows[0]?.ciphertext.toString('latin1')).not.toContain('3520212345671');
    expect(rows[0]?.blind_index).toMatch(/^[0-9a-f]{64}$/);

    const again = await as(owner).get(`/v1/stores/${storeId}/application`).expect(200);
    expect(JSON.stringify(again.body)).not.toContain('3520212345671');
  });

  it('only attaches checked documents that belong to the store', async () => {
    const { owner, storeId, application } = await readyStore('attach');
    const other = await createUser(app, db, 'other-owner');
    const otherStore = await createStore(app, other, 'Other');
    const foreign = await cleanFile(otherStore, other.id);
    const rejected = await cleanFile(storeId, owner.id, 'REJECTED');

    for (const fileId of [foreign, rejected, randomUUID()]) {
      await as(owner)
        .patch(`/v1/stores/${storeId}/application`, {
          version: application.version,
          documents: [{ kind: 'TAX_REGISTRATION', fileId }],
        })
        .expect(400);
    }
    const scanning = await cleanFile(storeId, owner.id, 'SCANNING');
    const withPending = await as(owner)
      .patch(`/v1/stores/${storeId}/application`, {
        version: application.version,
        documents: [...application.documents, { kind: 'TAX_REGISTRATION', fileId: scanning }],
      })
      .expect(200);
    // A file still being checked can be attached, but holds back the submission.
    expect((withPending.body as Application).issues).toEqual(['documentsChecking']);
  });

  it('is owner-only: other members of the store cannot read or change it', async () => {
    const { storeId } = await readyStore('team');
    const manager = await createUser(app, db, 'manager');
    await db.query(
      `INSERT INTO store_memberships (store_id, user_id, role) VALUES ($1, $2, 'MANAGER')`,
      [storeId, manager.id],
    );
    await as(manager).get(`/v1/stores/${storeId}/application`).expect(403);
    await as(manager).patch(`/v1/stores/${storeId}/application`, { version: 1 }).expect(403);
    await submit(manager, storeId, 1).expect(403);
  });

  it('refuses an incomplete submission with the list of issues', async () => {
    const owner = await createUser(app, db, 'incomplete');
    const storeId = await createStore(app, owner, 'Incomplete');
    const response = await submit(owner, storeId, 0).expect(422);
    expect(response.body).toMatchObject({ code: 'APPLICATION_INCOMPLETE' });
    const paths = (response.body as { errors: { path: string }[] }).errors.map((e) => e.path);
    expect(paths).toEqual(expect.arrayContaining(['legalName', 'cnic', 'phoneVerified']));
    // The declaration is required too.
    await as(owner).post(`/v1/stores/${storeId}/application/submit`, { version: 0 }).expect(400);
  });

  it('runs through every status, with the right person at each step', async () => {
    const { owner, storeId, application, documents } = await readyStore('journey');
    expect(application.issues).toEqual([]);

    // Submit: the application and its documents lock.
    const submitted = await submit(owner, storeId, application.version).expect(200);
    expect(submitted.body).toMatchObject({ status: 'SUBMITTED', editable: false });
    await as(owner)
      .patch(`/v1/stores/${storeId}/application`, { version: application.version, city: 'Multan' })
      .expect(409);
    const fileId = documents[0]?.fileId ?? '';
    await as(owner).delete(`/v1/stores/${storeId}/files/${fileId}`).expect(409);
    const files = await as(owner).get(`/v1/stores/${storeId}/files`).expect(200);
    expect(
      (files.body as { id: string; locked: boolean }[]).find((f) => f.id === fileId),
    ).toMatchObject({ locked: true });

    // Sellers have no way into the staff tools.
    await move(owner, storeId, { to: 'UNDER_REVIEW' }).expect(404);
    await as(owner).get('/v1/admin/review-queue').expect(404);

    // The queue shows it; the reviewer claims it.
    const queue = await as(reviewer).get('/v1/admin/review-queue?status=SUBMITTED').expect(200);
    expect((queue.body as { items: { storeId: string }[] }).items.map((i) => i.storeId)).toContain(
      storeId,
    );
    const claimed = await move(reviewer, storeId, { to: 'UNDER_REVIEW' }).expect(200);
    expect(claimed.body).toMatchObject({
      store: { status: 'UNDER_REVIEW' },
      assignee: { id: reviewer.id },
      submission: { number: 1 },
    });
    expect((claimed.body as ReviewCase).actions.map((a) => a.to)).toEqual(['MORE_INFO_REQUIRED']);

    // Reviewers request information; only admins decide.
    await move(reviewer, storeId, { to: 'APPROVED', reason: 'Looks genuine' }).expect(403);
    await move(reviewer, storeId, {
      to: 'MORE_INFO_REQUIRED',
      reason: 'Need a clearer CNIC',
    }).expect(400);
    await move(reviewer, storeId, {
      to: 'MORE_INFO_REQUIRED',
      reason: 'The CNIC photo is blurred. Please upload a clearer one.',
      items: ['documents.CNIC_FRONT'],
    }).expect(200);

    // An internal note stays with staff.
    await as(reviewer)
      .post(`/v1/admin/stores/${storeId}/notes`, { body: 'Name matches the shop sign.' })
      .expect(201);

    const back = (await as(owner).get(`/v1/stores/${storeId}/application`).expect(200))
      .body as Application;
    expect(back).toMatchObject({
      status: 'MORE_INFO_REQUIRED',
      editable: true,
      openRequest: { items: ['documents.CNIC_FRONT'] },
    });
    expect(back.history.at(-1)).toMatchObject({
      to: 'MORE_INFO_REQUIRED',
      by: 'staff',
      reason: 'The CNIC photo is blurred. Please upload a clearer one.',
    });
    expect(JSON.stringify(back)).not.toContain('Name matches the shop sign');
    expect(JSON.stringify(back)).not.toContain(reviewer.id);

    // The seller fixes it and submits again: a new, separate submission.
    const replacement = await cleanFile(storeId, owner.id);
    const fixed = await as(owner)
      .patch(`/v1/stores/${storeId}/application`, {
        version: back.version,
        documents: documents.map((d) =>
          d.kind === 'CNIC_FRONT' ? { kind: d.kind, fileId: replacement } : d,
        ),
      })
      .expect(200);
    const resubmitted = await submit(owner, storeId, (fixed.body as Application).version).expect(
      200,
    );
    expect(resubmitted.body).toMatchObject({ status: 'SUBMITTED', openRequest: null });

    await move(reviewer, storeId, { to: 'UNDER_REVIEW' }).expect(200);
    await move(admin, storeId, { to: 'APPROVED' }).expect(400);
    const approved = await move(admin, storeId, {
      to: 'APPROVED',
      reason: 'Identity and address documents match.',
    }).expect(200);
    expect(approved.body).toMatchObject({
      store: { status: 'APPROVED' },
      submission: { number: 2 },
      assignee: null,
    });
    const reviewCase = approved.body as ReviewCase;
    expect(reviewCase.notes.map((n) => n.body)).toEqual(['Name matches the shop sign.']);
    expect(reviewCase.requests[0]?.resolvedAt).toEqual(expect.any(String) as unknown);

    // Anything not in the table is refused.
    await move(admin, storeId, { to: 'SUBMITTED' }).expect(409);
    await move(admin, storeId, { to: 'REJECTED', reason: 'Changed my mind' }).expect(409);

    await move(admin, storeId, {
      to: 'SUSPENDED',
      reason: 'Reports of counterfeit hallmarks.',
    }).expect(200);
    await move(reviewer, storeId, { to: 'UNDER_REVIEW', reason: 'Reinstate' }).expect(403);
    await move(admin, storeId, { to: 'UNDER_REVIEW', reason: 'Reinstatement review.' }).expect(200);
    await move(admin, storeId, {
      to: 'REJECTED',
      reason: 'Hallmarks could not be verified.',
    }).expect(200);
    await move(admin, storeId, {
      to: 'UNDER_REVIEW',
      reason: 'New evidence from the seller.',
    }).expect(200);

    const { rows: events } = await db.query<{ to_status: string; actor_kind: string }>(
      `SELECT to_status, actor_kind FROM store_status_events WHERE store_id = $1 ORDER BY created_at`,
      [storeId],
    );
    expect(events.map((e) => `${e.to_status}:${e.actor_kind}`)).toEqual([
      'SUBMITTED:OWNER',
      'UNDER_REVIEW:STAFF',
      'MORE_INFO_REQUIRED:STAFF',
      'SUBMITTED:OWNER',
      'UNDER_REVIEW:STAFF',
      'APPROVED:STAFF',
      'SUSPENDED:STAFF',
      'UNDER_REVIEW:STAFF',
      'REJECTED:STAFF',
      'UNDER_REVIEW:STAFF',
    ]);

    // The owner is told about every change, in their language.
    const { rows: emails } = await db.query<{ payload: { status: string; reopened: boolean } }>(
      `SELECT payload FROM outbox_events
       WHERE type = 'store.status-email' AND payload->>'url' LIKE $1 ORDER BY created_at`,
      [`%${storeId}%`],
    );
    expect(
      emails.map((e) => `${e.payload.status}${e.payload.reopened ? '+reopened' : ''}`),
    ).toEqual([
      'SUBMITTED',
      'UNDER_REVIEW',
      'MORE_INFO_REQUIRED',
      'SUBMITTED',
      'UNDER_REVIEW',
      'APPROVED',
      'SUSPENDED',
      'UNDER_REVIEW+reopened',
      'REJECTED',
      'UNDER_REVIEW+reopened',
    ]);

    const { rows: submissions } = await db.query<{ number: number }>(
      `SELECT number FROM application_submissions WHERE store_id = $1 ORDER BY number`,
      [storeId],
    );
    expect(submissions.map((s) => s.number)).toEqual([1, 2]);
  });

  it('keeps submissions, status events and notes append-only for the application', async () => {
    const { owner, storeId, application } = await readyStore('immutable');
    await submit(owner, storeId, application.version).expect(200);
    await db.query(`SET ROLE zewar_app`);
    try {
      for (const sql of [
        `UPDATE application_submissions SET snapshot = '{}' WHERE store_id = $1`,
        `DELETE FROM application_submissions WHERE store_id = $1`,
        `UPDATE store_status_events SET reason = 'x' WHERE store_id = $1`,
        `DELETE FROM store_status_events WHERE store_id = $1`,
        `DELETE FROM review_notes WHERE store_id = $1`,
      ]) {
        await expect(db.query(sql, [storeId])).rejects.toThrow(/permission denied/);
      }
    } finally {
      await db.query(`RESET ROLE`);
    }
  });

  it('lets the database refuse a status change with no person behind it', async () => {
    const { owner, storeId, application } = await readyStore('trigger');
    await submit(owner, storeId, application.version).expect(200);
    // Even the table owner, bypassing every API check, cannot skip the status event.
    await expect(
      db.query(`UPDATE stores SET status = 'UNDER_REVIEW' WHERE id = $1`, [storeId]),
    ).rejects.toThrow(/needs a status event/);
    // Nor jump straight to a decision.
    await expect(
      db.query(`UPDATE stores SET status = 'APPROVED' WHERE id = $1`, [storeId]),
    ).rejects.toThrow(/cannot change from SUBMITTED to APPROVED/);
    const { rows } = await db.query<{ status: string }>(`SELECT status FROM stores WHERE id = $1`, [
      storeId,
    ]);
    expect(rows[0]?.status).toBe('SUBMITTED');
  });

  it('reveals a full CNIC to staff only with a reason, and logs it', async () => {
    const { storeId } = await readyStore('reveal');
    await as(reviewer)
      .post(`/v1/admin/stores/${storeId}/sensitive/CNIC/reveal`, { reason: 'x' })
      .expect(400);
    const shown = await as(reviewer)
      .post(`/v1/admin/stores/${storeId}/sensitive/CNIC/reveal`, {
        reason: 'Compare with the CNIC photo',
      })
      .expect(200);
    expect(shown.body).toEqual({ value: '3520212345671' });
    await as(reviewer)
      .post(`/v1/admin/stores/${storeId}/sensitive/NTN/reveal`, { reason: 'Check tax number' })
      .expect(404);
    const { rows } = await db.query<{ metadata: { field: string; reason: string } }>(
      `SELECT metadata FROM audit_logs WHERE action = 'sensitive.revealed' AND actor_user_id = $1
       AND metadata->>'storeId' = $2`,
      [reviewer.id, storeId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.metadata).toMatchObject({
      field: 'CNIC',
      reason: 'Compare with the CNIC photo',
    });
    expect(JSON.stringify(rows)).not.toContain('3520212345671');
  });

  it('does not let staff review a store they belong to', async () => {
    const { owner, storeId, application } = await readyStore('conflict');
    await submit(owner, storeId, application.version).expect(200);
    await db.query(
      `INSERT INTO store_memberships (store_id, user_id, role) VALUES ($1, $2, 'ANALYST')`,
      [storeId, reviewer.id],
    );
    const response = await move(reviewer, storeId, { to: 'UNDER_REVIEW' }).expect(403);
    expect(response.body).toMatchObject({ title: 'Conflict of interest' });
    const reviewCase = await as(reviewer).get(`/v1/admin/stores/${storeId}/review`).expect(200);
    expect((reviewCase.body as ReviewCase).actions).toEqual([]);
  });

  it('lets only one of two reviewers claim the same case', async () => {
    const { owner, storeId, application } = await readyStore('race');
    await submit(owner, storeId, application.version).expect(200);
    const second = await staff('reviewer-two', 'REVIEWER');
    const results = await Promise.all([
      move(reviewer, storeId, { to: 'UNDER_REVIEW' }),
      move(second, storeId, { to: 'UNDER_REVIEW' }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const { rows } = await db.query<{ count: string }>(
      `SELECT count(*) FROM review_assignments WHERE store_id = $1 AND released_at IS NULL`,
      [storeId],
    );
    expect(rows[0]?.count).toBe('1');
  });
});
