import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers.js';
import { createStore, createUser, ORIGIN, ownerDb, type TestUser } from './users.js';

describe('stores, roles and invitations', () => {
  let app: NestExpressApplication;
  let db: pg.Client;
  let owner: TestUser;
  let storeId: string;

  beforeAll(async () => {
    app = await createTestApp({}, { AUTH_RATE_LIMIT: 'off' });
    db = await ownerDb();
    owner = await createUser(app, db, 'owner');
    storeId = await createStore(app, owner, 'Noor Jewellers');
  });

  afterAll(async () => {
    await db.end();
    await app.close();
  });

  const api = () => request(app.getHttpServer());
  const as = (user: TestUser) => ({
    get: (path: string) => api().get(path).set('Cookie', user.cookies),
    post: (path: string, body: object = {}) =>
      api().post(path).set('origin', ORIGIN).set('Cookie', user.cookies).send(body),
    patch: (path: string, body: object) =>
      api().patch(path).set('origin', ORIGIN).set('Cookie', user.cookies).send(body),
    delete: (path: string) => api().delete(path).set('origin', ORIGIN).set('Cookie', user.cookies),
  });

  /** Invites a fresh user with the given role and accepts on their behalf. */
  async function teammate(role: 'MANAGER' | 'CATALOG_STAFF' | 'ANALYST'): Promise<TestUser> {
    const person = await createUser(app, db, role.toLowerCase());
    await as(owner)
      .post(`/v1/stores/${storeId}/invitations`, { email: person.email, role })
      .expect(201);
    const token = await latestInvitationToken(person.email);
    await as(person).post('/v1/invitations/accept', { token }).expect(200);
    return person;
  }

  async function latestInvitationToken(email: string): Promise<string> {
    const { rows } = await db.query<{ payload: { url: string } }>(
      `SELECT payload FROM outbox_events WHERE type = 'store.staff-invitation'
       AND payload->>'to' = $1 ORDER BY created_at DESC LIMIT 1`,
      [email],
    );
    return new URL(rows[0]?.payload.url ?? 'http://x').searchParams.get('token') ?? '';
  }

  it('makes the creator the owner of a new draft store, with Pakistan defaults', async () => {
    const response = await as(owner).get(`/v1/stores/${storeId}`).expect(200);
    expect(response.body).toMatchObject({ name: 'Noor Jewellers', status: 'DRAFT', role: 'OWNER' });
    const { rows } = await db.query<{ country_code: string; currency: string; timezone: string }>(
      `SELECT country_code, currency, timezone FROM stores WHERE id = $1`,
      [storeId],
    );
    expect(rows[0]).toEqual({ country_code: 'PK', currency: 'PKR', timezone: 'Asia/Karachi' });
  });

  it('lists only the stores the user belongs to', async () => {
    const other = await createUser(app, db, 'other');
    await createStore(app, other, 'Someone else');
    const mine = await as(owner).get('/v1/stores').expect(200);
    expect((mine.body as { id: string }[]).map((store) => store.id)).toEqual([storeId]);
  });

  it('validates input and never lets a client choose the status', async () => {
    await as(owner).post('/v1/stores', { name: 'x', storeType: 'FINE_JEWELLERY' }).expect(400);
    await as(owner).post('/v1/stores', { name: 'Fine', storeType: 'GOLD_BARS' }).expect(400);
    const created = await as(owner)
      .post('/v1/stores', { name: 'Sneaky', storeType: 'HANDMADE_ART', status: 'APPROVED' })
      .expect(201);
    expect(created.body).toMatchObject({ status: 'DRAFT' });
  });

  it('limits how many stores one account can own', async () => {
    const busy = await createUser(app, db, 'busy');
    for (let index = 0; index < 3; index += 1)
      await createStore(app, busy, `Store ${String(index)}`);
    const fourth = await as(busy)
      .post('/v1/stores', { name: 'One more', storeType: 'FINE_JEWELLERY' })
      .expect(409);
    expect(fourth.body).toMatchObject({ code: 'CONFLICT' });
  });

  it('applies role presets: an analyst can read but not rename or manage the team', async () => {
    const analyst = await teammate('ANALYST');
    await as(analyst).get(`/v1/stores/${storeId}`).expect(200);
    const rename = await as(analyst)
      .patch(`/v1/stores/${storeId}`, { name: 'Hijacked' })
      .expect(403);
    expect(rename.body).toMatchObject({ code: 'FORBIDDEN' });
    await as(analyst).get(`/v1/stores/${storeId}/members`).expect(403);
    await as(analyst)
      .post(`/v1/stores/${storeId}/invitations`, { email: 'x@example.com', role: 'MANAGER' })
      .expect(403);
  });

  it('lets a manager rename the store and see the team, but not invite', async () => {
    const manager = await teammate('MANAGER');
    await as(manager).patch(`/v1/stores/${storeId}`, { name: 'Noor & Sons' }).expect(200);
    const team = await as(manager).get(`/v1/stores/${storeId}/members`).expect(200);
    expect((team.body as { role: string }[]).map((member) => member.role)).toContain('OWNER');
    await as(manager)
      .post(`/v1/stores/${storeId}/invitations`, { email: 'y@example.com', role: 'ANALYST' })
      .expect(403);
  });

  it('records store changes in the audit log', async () => {
    const { rows } = await db.query<{ action: string }>(
      `SELECT action FROM audit_logs WHERE metadata->>'storeId' = $1`,
      [storeId],
    );
    const actions = rows.map((row) => row.action);
    expect(actions).toEqual(
      expect.arrayContaining(['store.created', 'store.invitation_sent', 'store.updated']),
    );
  });

  describe('invitations', () => {
    it('stores only a hash of the token', async () => {
      const person = await createUser(app, db, 'hash');
      await as(owner)
        .post(`/v1/stores/${storeId}/invitations`, { email: person.email, role: 'ANALYST' })
        .expect(201);
      const token = await latestInvitationToken(person.email);
      const { rows } = await db.query<{ token_hash: string }>(
        `SELECT token_hash FROM staff_invitations WHERE email = $1`,
        [person.email],
      );
      expect(rows[0]?.token_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(rows[0]?.token_hash).not.toBe(token);
    });

    it('refuses an invitation accepted by a different account', async () => {
      const intended = await createUser(app, db, 'intended');
      const intruder = await createUser(app, db, 'intruder');
      await as(owner)
        .post(`/v1/stores/${storeId}/invitations`, { email: intended.email, role: 'MANAGER' })
        .expect(201);
      const token = await latestInvitationToken(intended.email);
      const response = await as(intruder).post('/v1/invitations/accept', { token }).expect(403);
      expect(response.body).toMatchObject({ code: 'FORBIDDEN' });
      await as(intruder).get(`/v1/stores/${storeId}`).expect(404);
    });

    it('works once, and refuses expired, cancelled and made-up tokens alike', async () => {
      const person = await createUser(app, db, 'once');
      await as(owner)
        .post(`/v1/stores/${storeId}/invitations`, { email: person.email, role: 'ANALYST' })
        .expect(201);
      const token = await latestInvitationToken(person.email);
      await as(person).post('/v1/invitations/accept', { token }).expect(200);
      await as(person).post('/v1/invitations/accept', { token }).expect(404);
      await as(person)
        .post('/v1/invitations/accept', { token: 'x'.repeat(43) })
        .expect(404);

      const late = await createUser(app, db, 'late');
      await as(owner)
        .post(`/v1/stores/${storeId}/invitations`, { email: late.email, role: 'ANALYST' })
        .expect(201);
      const lateToken = await latestInvitationToken(late.email);
      await db.query(
        `UPDATE staff_invitations SET expires_at = now() - interval '1 minute'
                      WHERE email = $1`,
        [late.email],
      );
      await as(late).post('/v1/invitations/accept', { token: lateToken }).expect(404);
    });

    it('replaces an earlier invitation to the same person', async () => {
      const person = await createUser(app, db, 'twice');
      const send = () =>
        as(owner)
          .post(`/v1/stores/${storeId}/invitations`, { email: person.email, role: 'ANALYST' })
          .expect(201);
      await send();
      const first = await latestInvitationToken(person.email);
      await send();
      await as(person).post('/v1/invitations/accept', { token: first }).expect(404);
    });

    it('cannot make anyone an owner', async () => {
      await as(owner)
        .post(`/v1/stores/${storeId}/invitations`, { email: 'z@example.com', role: 'OWNER' })
        .expect(400);
    });
  });

  it('removes a teammate, who then loses access at once, but never removes the owner', async () => {
    const leaving = await teammate('CATALOG_STAFF');
    const team = await as(owner).get(`/v1/stores/${storeId}/members`).expect(200);
    const members = team.body as { id: string; userId: string; role: string }[];
    const membership = members.find((member) => member.userId === leaving.id);
    const ownership = members.find((member) => member.role === 'OWNER');

    await as(owner)
      .delete(`/v1/stores/${storeId}/members/${String(membership?.id)}`)
      .expect(204);
    await as(leaving).get(`/v1/stores/${storeId}`).expect(404);
    await as(owner)
      .delete(`/v1/stores/${storeId}/members/${String(ownership?.id)}`)
      .expect(409);
  });
});
