import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers.js';
import { secretFromUri, totp } from './totp.js';
import { createStore, createUser, ORIGIN, ownerDb, PASSWORD, signInAgain } from './users.js';

describe('platform staff', () => {
  let app: NestExpressApplication;
  let db: pg.Client;

  beforeAll(async () => {
    app = await createTestApp({}, { AUTH_RATE_LIMIT: 'off' });
    db = await ownerDb();
  });

  afterAll(async () => {
    await db.end();
    await app.close();
  });

  const setRole = (userId: string, role: string) =>
    db.query(`UPDATE users SET platform_role = $2 WHERE id = $1`, [userId, role]);

  it('hides staff routes from ordinary sellers', async () => {
    const seller = await createUser(app, db, 'seller');
    await request(app.getHttpServer())
      .get('/v1/admin/stores')
      .set('Cookie', seller.cookies)
      .expect(404);
  });

  it('requires two-step verification before staff tools open', async () => {
    const reviewer = await createUser(app, db, 'reviewer-no2fa');
    await setRole(reviewer.id, 'REVIEWER');
    const response = await request(app.getHttpServer())
      .get('/v1/admin/stores')
      .set('Cookie', reviewer.cookies)
      .expect(403);
    expect(response.body).toMatchObject({ code: 'TWO_FACTOR_REQUIRED' });
  });

  it('lets a verified reviewer see every store, and audits the cross-store access', async () => {
    const seller = await createUser(app, db, 'store-owner');
    const sellerStore = await createStore(app, seller, 'Visible to staff');

    const reviewer = await createUser(app, db, 'reviewer');
    const enabled = await request(app.getHttpServer())
      .post('/v1/auth/two-factor/enable')
      .set('origin', ORIGIN)
      .set('Cookie', reviewer.cookies)
      .send({ password: PASSWORD })
      .expect(200);
    const secret = secretFromUri((enabled.body as { totpURI: string }).totpURI);
    await request(app.getHttpServer())
      .post('/v1/auth/two-factor/verify-totp')
      .set('origin', ORIGIN)
      .set('Cookie', reviewer.cookies)
      .send({ code: totp(secret) })
      .expect(200);
    await setRole(reviewer.id, 'REVIEWER');
    const fresh = await signInAgain(app, reviewer, secret);

    const response = await request(app.getHttpServer())
      .get('/v1/admin/stores')
      .set('Cookie', fresh.cookies)
      .expect(200);
    expect((response.body as { id: string }[]).map((store) => store.id)).toContain(sellerStore);

    const { rows } = await db.query<{ count: string }>(
      `SELECT count(*) FROM audit_logs
       WHERE action = 'platform.cross_store_access' AND actor_user_id = $1`,
      [reviewer.id],
    );
    expect(Number(rows[0]?.count)).toBeGreaterThan(0);
  });

  it('does not let a seller give themselves a platform role through sign-up or the API', async () => {
    const seller = await createUser(app, db, 'climber');
    await request(app.getHttpServer())
      .post('/v1/auth/update-user')
      .set('origin', ORIGIN)
      .set('Cookie', seller.cookies)
      .send({ platformRole: 'ADMIN' });
    const { rows } = await db.query<{ platform_role: string }>(
      `SELECT platform_role FROM users WHERE id = $1`,
      [seller.id],
    );
    expect(rows[0]?.platform_role).toBe('NONE');
  });
});
