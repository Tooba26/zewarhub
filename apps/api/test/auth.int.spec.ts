import type { NestExpressApplication } from '@nestjs/platform-express';
import { Redis } from 'ioredis';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import { createTestApp } from './helpers.js';
import { secretFromUri, totp } from './totp.js';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'correct horse battery staple';

let counter = 0;
const uniqueEmail = () => `seller${String(Date.now())}${String((counter += 1))}@example.com`;

describe('authentication (Better Auth spike)', () => {
  let app: NestExpressApplication;
  let db: pg.Client;
  let valkey: Redis;

  beforeAll(async () => {
    app = await createTestApp();
    db = new pg.Client({ connectionString: inject('ownerDatabaseUrl') });
    await db.connect();
    valkey = new Redis(inject('valkeyUrl'));
  });

  afterAll(async () => {
    await app.close();
    await db.end();
    valkey.disconnect();
  });

  beforeEach(async () => {
    // Rate limit counters from one test must not affect the next.
    await valkey.flushdb();
  });

  const api = () => request(app.getHttpServer());

  async function latestLink(type: string, email: string): Promise<string> {
    const { rows } = await db.query<{ payload: { url: string } }>(
      `SELECT payload FROM outbox_events WHERE type = $1 AND payload->>'to' = $2
       ORDER BY created_at DESC LIMIT 1`,
      [type, email],
    );
    const url = rows[0]?.payload.url;
    if (!url) throw new Error(`No ${type} email for ${email}`);
    return url;
  }

  function signUp(email: string) {
    return api()
      .post('/v1/auth/sign-up/email')
      .set('origin', ORIGIN)
      .send({ name: 'Ayesha Khan', email, password: PASSWORD });
  }

  async function verifiedUser(): Promise<string> {
    const email = uniqueEmail();
    await signUp(email).expect(200);
    const token = new URL(await latestLink('auth.verify-email', email)).searchParams.get('token');
    await api()
      .get(`/v1/auth/verify-email?token=${String(token)}`)
      .expect(200);
    return email;
  }

  function signIn(email: string, password = PASSWORD) {
    return api().post('/v1/auth/sign-in/email').set('origin', ORIGIN).send({ email, password });
  }

  interface Body {
    code?: string;
    detail?: string;
    totpURI?: string;
    backupCodes?: string[];
    twoFactorEnabled?: boolean;
    paths?: object;
  }
  const bodyOf = (response: request.Response) => response.body as Body;

  const cookiesOf = (response: request.Response) =>
    ([] as string[]).concat(response.headers['set-cookie'] ?? []).map((c) => c.split(';')[0] ?? '');

  it('hashes passwords with argon2id', async () => {
    const email = uniqueEmail();
    await signUp(email).expect(200);
    const { rows } = await db.query<{ password: string }>(
      `SELECT a.password FROM accounts a JOIN users u ON u.id = a.user_id WHERE u.email = $1`,
      [email],
    );
    expect(rows[0]?.password).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  });

  it('gives new users UUIDv7 keys from the database', async () => {
    const email = uniqueEmail();
    await signUp(email).expect(200);
    const { rows } = await db.query<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [
      email,
    ]);
    expect(rows[0]?.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-/);
  });

  it('sends the verification email through the outbox, with a link to the web app', async () => {
    const email = uniqueEmail();
    await signUp(email).expect(200);
    const link = new URL(await latestLink('auth.verify-email', email));
    expect(link.origin).toBe(ORIGIN);
    expect(link.pathname).toBe('/en/verify-email');
    expect(link.searchParams.get('token')).toBeTruthy();
  });

  it('refuses sign-in until the email is verified', async () => {
    const email = uniqueEmail();
    await signUp(email).expect(200);
    const response = await signIn(email).expect(403);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(response.body).toMatchObject({ code: 'EMAIL_NOT_VERIFIED', status: 403 });
  });

  it('signs in a verified user and the session works on protected routes', async () => {
    const email = await verifiedUser();
    const response = await signIn(email).expect(200);
    const cookies = cookiesOf(response);
    expect(cookies.some((cookie) => cookie.startsWith('zewar.session_token='))).toBe(true);

    const raw = ([] as string[]).concat(response.headers['set-cookie'] ?? []).join('\n');
    expect(raw).toMatch(/HttpOnly/i);
    expect(raw).toMatch(/SameSite=Lax/i);

    const me = await api().get('/v1/me').set('Cookie', cookies).expect(200);
    expect(me.body).toMatchObject({ email, platformRole: 'NONE', twoFactorEnabled: false });
  });

  it('refuses protected routes without a session, as a problem document', async () => {
    const response = await api().get('/v1/me').expect(401);
    expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('stops working immediately after sign-out', async () => {
    const email = await verifiedUser();
    const cookies = cookiesOf(await signIn(email).expect(200));
    await api().post('/v1/auth/sign-out').set('origin', ORIGIN).set('Cookie', cookies).expect(200);
    await api().get('/v1/me').set('Cookie', cookies).expect(401);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const email = await verifiedUser();
    const wrong = await signIn(email, 'not the right password').expect(401);
    const unknown = await signIn(uniqueEmail()).expect(401);
    expect(bodyOf(wrong).code).toBe('INVALID_CREDENTIALS');
    expect(bodyOf(unknown).code).toBe(bodyOf(wrong).code);
    expect(bodyOf(unknown).detail).toBe(bodyOf(wrong).detail);
  });

  it('refuses state changes from another site, including sign-in itself', async () => {
    const email = await verifiedUser();
    const forged = await api()
      .post('/v1/auth/sign-in/email')
      .set('origin', 'https://evil.example')
      .send({ email, password: PASSWORD })
      .expect(403);
    expect(bodyOf(forged).code).toBe('FORBIDDEN');
    expect(forged.headers['set-cookie']).toBeUndefined();

    await api()
      .post('/v1/auth/sign-in/email')
      .set('sec-fetch-site', 'cross-site')
      .send({ email, password: PASSWORD })
      .expect(403);
  });

  it('refuses to let a client set its own platform role', async () => {
    const email = uniqueEmail();
    await api()
      .post('/v1/auth/sign-up/email')
      .set('origin', ORIGIN)
      .send({ name: 'Mallory', email, password: PASSWORD, platformRole: 'ADMIN' })
      .expect((response) => {
        expect(response.status).toBeGreaterThanOrEqual(200);
      });
    const { rows } = await db.query<{ platform_role: string }>(
      `SELECT platform_role FROM users WHERE email = $1`,
      [email],
    );
    if (rows[0]) expect(rows[0].platform_role).toBe('NONE');
  });

  describe('rate limits, stored in Valkey', () => {
    it('limits sign-in attempts per client IP', async () => {
      const email = await verifiedUser();
      const statuses: number[] = [];
      for (let attempt = 0; attempt < 7; attempt += 1) {
        statuses.push((await signIn(email, 'wrong password attempt')).status);
      }
      expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
      expect(statuses.at(-1)).toBe(429);
      expect((await valkey.keys('ratelimit:auth:*')).length).toBeGreaterThan(0);
    });

    it('cannot be dodged with a forged client IP header', async () => {
      const email = await verifiedUser();
      let last = 0;
      for (let attempt = 0; attempt < 7; attempt += 1) {
        last = (
          await api()
            .post('/v1/auth/sign-in/email')
            .set('origin', ORIGIN)
            .set('x-zewar-client-ip', `10.0.0.${String(attempt)}`)
            .set('x-forwarded-for', `10.1.0.${String(attempt)}`)
            .send({ email, password: 'wrong password attempt' })
        ).status;
      }
      expect(last).toBe(429);
    });

    it('answers a limit with a problem document and Retry-After', async () => {
      const email = await verifiedUser();
      let response = await signIn(email, 'wrong');
      for (let attempt = 0; attempt < 6; attempt += 1) response = await signIn(email, 'wrong');
      expect(response.status).toBe(429);
      expect(response.headers['content-type']).toContain('application/problem+json');
      expect(bodyOf(response).code).toBe('RATE_LIMITED');
      expect(
        Number(response.headers['x-retry-after'] ?? response.headers['retry-after']),
      ).toBeGreaterThan(0);
    });
  });

  describe('per-account limit across many IPs', () => {
    let proxied: NestExpressApplication;

    beforeAll(async () => {
      // One trusted proxy hop, so each request can come from a different client address.
      proxied = await createTestApp({}, { TRUST_PROXY_HOPS: '1' });
    });

    afterAll(async () => {
      await proxied.close();
    });

    it('locks an account after 10 failures, whatever the IP', async () => {
      const email = await verifiedUser();
      const statuses: number[] = [];
      for (let attempt = 0; attempt < 11; attempt += 1) {
        const response = await request(proxied.getHttpServer())
          .post('/v1/auth/sign-in/email')
          .set('origin', ORIGIN)
          .set('x-forwarded-for', `203.0.113.${String(attempt + 1)}`)
          .send({ email, password: 'wrong password attempt' });
        statuses.push(response.status);
        if (response.status === 429) expect(bodyOf(response).code).toBe('ACCOUNT_LOCKED');
      }
      expect(statuses.slice(0, 10).every((status) => status === 401)).toBe(true);
      expect(statuses[10]).toBe(429);
    });
  });

  describe('two-factor authentication', () => {
    it('stores the TOTP secret and backup codes encrypted', async () => {
      const email = await verifiedUser();
      const cookies = cookiesOf(await signIn(email).expect(200));
      const enabled = await api()
        .post('/v1/auth/two-factor/enable')
        .set('origin', ORIGIN)
        .set('Cookie', cookies)
        .send({ password: PASSWORD })
        .expect(200);

      const secret = secretFromUri(bodyOf(enabled).totpURI ?? '');
      const backupCodes = bodyOf(enabled).backupCodes ?? [];
      const { rows } = await db.query<{ secret: string; backup_codes: string }>(
        `SELECT t.secret, t.backup_codes FROM two_factors t JOIN users u ON u.id = t.user_id
         WHERE u.email = $1`,
        [email],
      );
      expect(rows[0]?.secret).toBeTruthy();
      expect(rows[0]?.secret).not.toContain(secret);
      for (const code of backupCodes) expect(rows[0]?.backup_codes).not.toContain(code);
    });

    it('requires the second factor before any session exists', async () => {
      const email = await verifiedUser();
      const first = cookiesOf(await signIn(email).expect(200));
      const enabled = await api()
        .post('/v1/auth/two-factor/enable')
        .set('origin', ORIGIN)
        .set('Cookie', first)
        .send({ password: PASSWORD })
        .expect(200);
      const secret = secretFromUri(bodyOf(enabled).totpURI ?? '');
      await api()
        .post('/v1/auth/two-factor/verify-totp')
        .set('origin', ORIGIN)
        .set('Cookie', first)
        .send({ code: totp(secret) })
        .expect(200);

      await api().post('/v1/auth/sign-out').set('origin', ORIGIN).set('Cookie', first);

      const challenged = await signIn(email).expect(200);
      expect(challenged.body).toMatchObject({ twoFactorRedirect: true });
      const pending = cookiesOf(challenged);
      expect(
        pending.some((cookie) => cookie.startsWith('zewar.session_token=') && cookie.length > 25),
      ).toBe(false);
      await api().get('/v1/me').set('Cookie', pending).expect(401);

      await api()
        .post('/v1/auth/two-factor/verify-totp')
        .set('origin', ORIGIN)
        .set('Cookie', pending)
        .send({ code: '000000' })
        .expect((response) => {
          expect(response.status).toBeGreaterThanOrEqual(400);
        });

      const verified = await api()
        .post('/v1/auth/two-factor/verify-totp')
        .set('origin', ORIGIN)
        .set('Cookie', pending)
        .send({ code: totp(secret) })
        .expect(200);
      const me = await api().get('/v1/me').set('Cookie', cookiesOf(verified)).expect(200);
      expect(bodyOf(me).twoFactorEnabled).toBe(true);
    });
  });

  describe('audit trail', () => {
    it('records successful and failed sign-ins with the client IP', async () => {
      const email = await verifiedUser();
      await signIn(email).expect(200);
      await signIn(email, 'wrong password').expect(401);
      const { rows } = await db.query<{
        outcome: string;
        ip_address: string;
        actor_user_id: string;
      }>(
        `SELECT outcome, ip_address, actor_user_id FROM audit_logs
         WHERE action = 'auth.sign_in' AND metadata->>'email' = $1 ORDER BY occurred_at`,
        [email],
      );
      expect(rows.map((row) => row.outcome)).toEqual(['success', 'failure']);
      expect(rows[0]?.actor_user_id).toBeTruthy();
      expect(rows[0]?.ip_address).toBeTruthy();
    });

    it('cannot be changed or deleted by the application role', async () => {
      const appDb = new pg.Client({ connectionString: inject('appDatabaseUrl') });
      await appDb.connect();
      try {
        await expect(appDb.query(`UPDATE audit_logs SET outcome = 'success'`)).rejects.toThrow(
          /permission denied/,
        );
        await expect(appDb.query(`DELETE FROM audit_logs`)).rejects.toThrow(/permission denied/);
      } finally {
        await appDb.end();
      }
    });
  });

  it('lists the auth endpoints in the OpenAPI document', async () => {
    const response = await api().get('/v1/docs-json').expect(200);
    const paths = Object.keys(bodyOf(response).paths ?? {});
    expect(paths).toContain('/v1/auth/sign-in/email');
    expect(paths).toContain('/v1/auth/two-factor/verify-totp');
    expect(paths).toContain('/v1/me');
  });
});
