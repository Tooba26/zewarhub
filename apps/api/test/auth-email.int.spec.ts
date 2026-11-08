import type { INestApplicationContext } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { WorkerModule } from '../src/worker.module.js';
import { createTestApp, useTestEnv } from './helpers.js';

interface MailpitSummary {
  ID: string;
  Subject: string;
  To: { Address: string }[];
}

async function messagesTo(address: string): Promise<MailpitSummary[]> {
  const response = await fetch(
    `${inject('mailpitApiUrl')}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`,
  );
  const body = (await response.json()) as { messages: MailpitSummary[] };
  return body.messages;
}

async function waitForMessage(address: string, timeoutMs = 20_000): Promise<MailpitSummary> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [message] = await messagesTo(address);
    if (message) return message;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`No email arrived for ${address}`);
}

async function messageText(id: string): Promise<{ Text: string; HTML: string }> {
  const response = await fetch(`${inject('mailpitApiUrl')}/api/v1/message/${id}`);
  return (await response.json()) as { Text: string; HTML: string };
}

describe('auth emails, from sign-up to inbox', () => {
  let app: NestExpressApplication;
  let worker: INestApplicationContext;

  beforeAll(async () => {
    app = await createTestApp();
    useTestEnv({ WORKER_HEALTH_PORT: '45902' });
    worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    await worker.init();
  });

  afterAll(async () => {
    await worker.close();
    await app.close();
  });

  const signUp = (email: string, locale?: string) =>
    request(app.getHttpServer())
      .post('/v1/auth/sign-up/email')
      .set('origin', 'http://localhost:3000')
      .send({ name: 'Ayesha Khan', email, password: 'correct horse battery staple', locale });

  it('delivers an English verification email with a working link', async () => {
    const email = `mail-en-${String(Date.now())}@example.com`;
    await signUp(email).expect(200);

    const message = await waitForMessage(email);
    expect(message.Subject).toBe('Confirm your email address');
    const body = await messageText(message.ID);
    const link = /http:\/\/localhost:3000\/en\/verify-email\?token=[\w.-]+/.exec(body.Text)?.[0];
    expect(link).toBeTruthy();

    const token = new URL(String(link)).searchParams.get('token');
    await request(app.getHttpServer())
      .get(`/v1/auth/verify-email?token=${String(token)}`)
      .expect(200);
  });

  it('writes to an Urdu speaker in Urdu, right to left', async () => {
    const email = `mail-ur-${String(Date.now())}@example.com`;
    await signUp(email, 'ur').expect(200);

    const message = await waitForMessage(email);
    expect(message.Subject).toBe('اپنا ای میل پتا تصدیق کریں');
    const body = await messageText(message.ID);
    expect(body.HTML).toContain('dir="rtl"');
    expect(body.Text).toContain('/ur/verify-email?token=');
  });

  it('rejects a language the interface does not offer', async () => {
    await signUp(`mail-xx-${String(Date.now())}@example.com`, 'fr').expect(400);
  });

  it('sends a password reset email, and says nothing about unknown addresses', async () => {
    const email = `mail-reset-${String(Date.now())}@example.com`;
    await signUp(email).expect(200);
    await waitForMessage(email);

    const known = await request(app.getHttpServer())
      .post('/v1/auth/request-password-reset')
      .set('origin', 'http://localhost:3000')
      .send({ email, redirectTo: 'http://localhost:3000/en/reset-password' });
    const unknown = await request(app.getHttpServer())
      .post('/v1/auth/request-password-reset')
      .set('origin', 'http://localhost:3000')
      .send({
        email: `nobody-${String(Date.now())}@example.com`,
        redirectTo: 'http://localhost:3000/en/reset-password',
      });
    expect(known.status).toBe(200);
    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);

    const deadline = Date.now() + 20_000;
    let subjects: string[] = [];
    while (Date.now() < deadline && !subjects.includes('Reset your password')) {
      subjects = (await messagesTo(email)).map((message) => message.Subject);
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    expect(subjects).toContain('Reset your password');
  });
});
