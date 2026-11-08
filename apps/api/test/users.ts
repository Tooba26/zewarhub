import type { NestExpressApplication } from '@nestjs/platform-express';
import pg from 'pg';
import request from 'supertest';
import { inject } from 'vitest';
import { secretFromUri, totp } from './totp.js';

export const ORIGIN = 'http://localhost:3000';
export const PASSWORD = 'correct horse battery staple';

let counter = 0;
export const uniqueEmail = (label = 'user') =>
  `${label}-${String(Date.now())}-${String((counter += 1))}@example.com`;

export interface TestUser {
  id: string;
  email: string;
  cookies: string[];
}

/** The owner role, for test setup that the application itself is not allowed to do. */
export async function ownerDb(): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: inject('ownerDatabaseUrl') });
  await client.connect();
  return client;
}

const cookiesOf = (response: request.Response) =>
  ([] as string[]).concat(response.headers['set-cookie'] ?? []).map((c) => c.split(';')[0] ?? '');

/** Signs up, marks the email verified directly in the database, and signs in. */
export async function createUser(
  app: NestExpressApplication,
  db: pg.Client,
  label = 'user',
): Promise<TestUser> {
  const email = uniqueEmail(label);
  await request(app.getHttpServer())
    .post('/v1/auth/sign-up/email')
    .set('origin', ORIGIN)
    .send({ name: `Test ${label}`, email, password: PASSWORD })
    .expect(200);
  const { rows } = await db.query<{ id: string }>(
    `UPDATE users SET email_verified = true WHERE email = $1 RETURNING id`,
    [email],
  );
  const signIn = await request(app.getHttpServer())
    .post('/v1/auth/sign-in/email')
    .set('origin', ORIGIN)
    .send({ email, password: PASSWORD })
    .expect(200);
  return { id: rows[0]?.id ?? '', email, cookies: cookiesOf(signIn) };
}

/** Turns on two-step verification, then signs in again through the second factor. */
export async function enableTwoFactor(app: NestExpressApplication, user: TestUser) {
  const server = app.getHttpServer();
  const enabled = await request(server)
    .post('/v1/auth/two-factor/enable')
    .set('origin', ORIGIN)
    .set('Cookie', user.cookies)
    .send({ password: PASSWORD })
    .expect(200);
  const secret = secretFromUri((enabled.body as { totpURI: string }).totpURI);
  await request(server)
    .post('/v1/auth/two-factor/verify-totp')
    .set('origin', ORIGIN)
    .set('Cookie', user.cookies)
    .send({ code: totp(secret) })
    .expect(200);
}

/** Signs in again, for example after a role change ends every session. */
export async function signInAgain(app: NestExpressApplication, user: TestUser, secret?: string) {
  const server = app.getHttpServer();
  const first = await request(server)
    .post('/v1/auth/sign-in/email')
    .set('origin', ORIGIN)
    .send({ email: user.email, password: PASSWORD })
    .expect(200);
  if (!secret) return { ...user, cookies: cookiesOf(first) };
  const second = await request(server)
    .post('/v1/auth/two-factor/verify-totp')
    .set('origin', ORIGIN)
    .set('Cookie', cookiesOf(first))
    .send({ code: totp(secret) })
    .expect(200);
  return { ...user, cookies: cookiesOf(second) };
}

export async function createStore(app: NestExpressApplication, user: TestUser, name = 'Noor') {
  const response = await request(app.getHttpServer())
    .post('/v1/stores')
    .set('origin', ORIGIN)
    .set('Cookie', user.cookies)
    .send({ name, storeType: 'FINE_JEWELLERY' })
    .expect(201);
  return (response.body as { id: string }).id;
}
