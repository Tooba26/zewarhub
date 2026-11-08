import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createTestApp } from './helpers.js';
import { createUser, ORIGIN, ownerDb, uniqueEmail, type TestUser } from './users.js';

async function latestSms(number: string): Promise<string> {
  const address = `sms+${number.replace(/\D/g, '')}@sms.zewarhub.local`;
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const search = await fetch(
      `${inject('mailpitApiUrl')}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`,
    );
    const { messages } = (await search.json()) as { messages: { ID: string }[] };
    const [latest] = messages;
    if (latest) {
      const message = await fetch(`${inject('mailpitApiUrl')}/api/v1/message/${latest.ID}`);
      return ((await message.json()) as { Text: string }).Text;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`No SMS reached ${number}`);
}

describe('phone verification and password checks', () => {
  let app: NestExpressApplication;
  let db: pg.Client;
  let user: TestUser;

  beforeAll(async () => {
    app = await createTestApp({}, { AUTH_RATE_LIMIT: 'off' });
    db = await ownerDb();
    user = await createUser(app, db, 'phone');
  });

  afterAll(async () => {
    await db.end();
    await app.close();
  });

  const post = (path: string, body: object, cookies?: string[]) => {
    const call = request(app.getHttpServer()).post(path).set('origin', ORIGIN);
    return (cookies ? call.set('Cookie', cookies) : call).send(body);
  };

  it('verifies a Pakistani mobile number with a code sent by text', async () => {
    const number = `+92300${String(Date.now()).slice(-7)}`;
    await post('/v1/auth/phone-number/send-otp', { phoneNumber: number }, user.cookies).expect(200);
    const code = /\b(\d{6})\b/.exec(await latestSms(number))?.[1];
    expect(code).toBeTruthy();

    await post(
      '/v1/auth/phone-number/verify',
      { phoneNumber: number, code, updatePhoneNumber: true },
      user.cookies,
    ).expect(200);
    const me = await request(app.getHttpServer())
      .get('/v1/me')
      .set('Cookie', user.cookies)
      .expect(200);
    expect(me.body).toMatchObject({ phoneNumber: number, phoneNumberVerified: true });
  });

  it('will not send texts for someone who is not signed in', async () => {
    await post('/v1/auth/phone-number/send-otp', { phoneNumber: '+923001234567' }).expect(401);
  });

  it('accepts only Pakistani mobile numbers', async () => {
    await post(
      '/v1/auth/phone-number/send-otp',
      { phoneNumber: '+14155550100' },
      user.cookies,
    ).expect(400);
  });

  it('never lets a phone code act as a sign-in', async () => {
    await post('/v1/auth/sign-in/phone-number', {
      phoneNumber: '+923001234567',
      password: 'x',
    }).expect(404);
    await post(
      '/v1/auth/phone-number/verify',
      { phoneNumber: '+923001234567', code: '123456' },
      user.cookies,
    ).expect(400);
  });

  it('refuses a password known from data breaches, with its own error code', async () => {
    const response = await post('/v1/auth/sign-up/email', {
      name: 'Weak',
      email: uniqueEmail('weak'),
      password: 'Password1234',
    }).expect(400);
    expect(response.body).toMatchObject({ code: 'PASSWORD_COMPROMISED' });
  });
});
