import type { INestApplicationContext } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type pg from 'pg';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { EICAR_TEST_STRING } from '../src/platform/scanning/eicar.js';
import { WorkerModule } from '../src/worker.module.js';
import { createTestApp, useTestEnv } from './helpers.js';
import { createStore, createUser, ORIGIN, ownerDb, type TestUser } from './users.js';

const PDF = new TextEncoder().encode(
  '%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\ntrailer\n%%EOF\n',
);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

interface Ticket {
  fileId: string;
  url: string;
  fields: Record<string, string>;
}

interface FileSummary {
  id: string;
  status: string;
  rejectReason: string | null;
}

describe('private documents', () => {
  let app: NestExpressApplication;
  let worker: INestApplicationContext;
  let db: pg.Client;
  let owner: TestUser;
  let storeId: string;

  beforeAll(async () => {
    app = await createTestApp({}, { AUTH_RATE_LIMIT: 'off', DOCUMENT_LINK_SECONDS: '2' });
    useTestEnv({ WORKER_HEALTH_PORT: '45903', DOCUMENT_LINK_SECONDS: '2' });
    worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    await worker.init();
    db = await ownerDb();
    owner = await createUser(app, db, 'docs-owner');
    storeId = await createStore(app, owner, 'Documents Store');
  });

  afterAll(async () => {
    await worker.close();
    await db.end();
    await app.close();
  });

  const as = (user: TestUser) => ({
    get: (path: string) => request(app.getHttpServer()).get(path).set('Cookie', user.cookies),
    post: (path: string, body: object = {}) =>
      request(app.getHttpServer())
        .post(path)
        .set('origin', ORIGIN)
        .set('Cookie', user.cookies)
        .send(body),
  });

  async function ticket(user: TestUser, contentType: string, size: number, fileName = 'cnic.pdf') {
    const response = await as(user)
      .post(`/v1/stores/${storeId}/files`, {
        purpose: 'VERIFICATION_DOCUMENT',
        fileName,
        contentType,
        sizeBytes: size,
      })
      .expect(201);
    return response.body as Ticket;
  }

  /** Uploads straight to storage, as a browser would, with the signed form. */
  async function uploadTo(form: Ticket, bytes: Uint8Array, contentType: string) {
    const body = new FormData();
    for (const [name, value] of Object.entries(form.fields)) body.append(name, value);
    body.append('file', new Blob([new Uint8Array(bytes)], { type: contentType }));
    return fetch(form.url, { method: 'POST', body });
  }

  async function settle(fileId: string): Promise<FileSummary> {
    const deadline = Date.now() + 20_000;
    for (;;) {
      const response = await as(owner).get(`/v1/stores/${storeId}/files/${fileId}`).expect(200);
      const file = response.body as FileSummary;
      if (file.status !== 'SCANNING' || Date.now() > deadline) return file;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  async function upload(bytes: Uint8Array, declared: string, fileName = 'cnic.pdf') {
    const form = await ticket(owner, declared, bytes.length, fileName);
    const stored = await uploadTo(form, bytes, declared);
    expect(stored.status).toBeLessThan(300);
    await as(owner).post(`/v1/stores/${storeId}/files/${form.fileId}/complete`).expect(202);
    return settle(form.fileId);
  }

  it('accepts a real PDF, then serves it only as a short-lived download', async () => {
    const file = await upload(PDF, 'application/pdf', '../../etc/passwd.pdf');
    expect(file.status).toBe('CLEAN');

    const link = await as(owner).post(`/v1/stores/${storeId}/files/${file.id}/link`).expect(200);
    const { url } = link.body as { url: string };
    const download = await fetch(url);
    expect(download.status).toBe(200);
    expect(new Uint8Array(await download.arrayBuffer())).toEqual(PDF);
    // Always a download, never shown in the browser, and the uploader's path is gone.
    expect(download.headers.get('content-disposition')).toMatch(/^attachment;/);
    expect(download.headers.get('content-disposition')).toContain('passwd.pdf');
    expect(download.headers.get('content-disposition')).not.toContain('..');
  });

  it('fingerprints a clean photo, so screening can spot it on another store', async () => {
    const photo = await sharp({
      create: { width: 120, height: 80, channels: 3, background: '#b08d3c' },
    })
      .composite([
        {
          input: await sharp({
            create: { width: 40, height: 40, channels: 3, background: '#241728' },
          })
            .png()
            .toBuffer(),
          left: 20,
          top: 20,
        },
      ])
      .jpeg()
      .toBuffer();
    const file = await upload(new Uint8Array(photo), 'image/jpeg', 'cnic-photo.jpg');
    expect(file.status).toBe('CLEAN');
    const { rows } = await db.query<{ dhash: string }>(
      'SELECT dhash::text FROM image_fingerprints WHERE file_id = $1',
      [file.id],
    );
    expect(rows).toHaveLength(1);
  });

  it('stops the link working once it expires', async () => {
    const file = await upload(PDF, 'application/pdf');
    const link = await as(owner).post(`/v1/stores/${storeId}/files/${file.id}/link`).expect(200);
    const { url } = link.body as { url: string };
    await new Promise((resolve) => setTimeout(resolve, 3500));
    expect((await fetch(url)).status).toBe(403);
  });

  it('records every link in the access log, which the application cannot change', async () => {
    const file = await upload(PDF, 'application/pdf');
    await as(owner).post(`/v1/stores/${storeId}/files/${file.id}/link`).expect(200);
    const { rows } = await db.query<{ accessed_by: string; reason: string }>(
      `SELECT accessed_by, reason FROM document_access_logs WHERE file_id = $1`,
      [file.id],
    );
    expect(rows).toEqual([{ accessed_by: owner.id, reason: 'owner' }]);
  });

  it('rejects the EICAR test file as malware, and deletes it', async () => {
    const file = await upload(new TextEncoder().encode(EICAR_TEST_STRING), 'application/pdf');
    expect(file).toMatchObject({ status: 'REJECTED', rejectReason: 'MALWARE' });
    await as(owner).post(`/v1/stores/${storeId}/files/${file.id}/link`).expect(409);
    const { rows } = await db.query<{ action: string }>(
      `SELECT action FROM audit_logs WHERE metadata->>'fileId' = $1`,
      [file.id],
    );
    expect(rows.map((row) => row.action)).toContain('file.malware_detected');
  });

  it('rejects a file whose content does not match its declared type', async () => {
    const file = await upload(PNG, 'application/pdf');
    expect(file).toMatchObject({ status: 'REJECTED', rejectReason: 'TYPE_MISMATCH' });
  });

  it('refuses types that are not documents, before any upload', async () => {
    await as(owner)
      .post(`/v1/stores/${storeId}/files`, {
        purpose: 'VERIFICATION_DOCUMENT',
        fileName: 'run.exe',
        contentType: 'application/x-msdownload',
        sizeBytes: 100,
      })
      .expect(400);
    await as(owner)
      .post(`/v1/stores/${storeId}/files`, {
        purpose: 'VERIFICATION_DOCUMENT',
        fileName: 'huge.pdf',
        contentType: 'application/pdf',
        sizeBytes: 11 * 1024 * 1024,
      })
      .expect(400);
  });

  it('rejects an upload larger than declared, even if storage accepted it', async () => {
    const form = await ticket(owner, 'application/pdf', PDF.length);
    const bigger = new Uint8Array(PDF.length + 1000).fill(32);
    bigger.set(PDF);
    const stored = await uploadTo(form, bigger, 'application/pdf');
    if (stored.status < 300) {
      const done = await as(owner)
        .post(`/v1/stores/${storeId}/files/${form.fileId}/complete`)
        .expect(202);
      expect(done.body).toMatchObject({ status: 'REJECTED', rejectReason: 'TOO_LARGE' });
    } else {
      // Providers that enforce the signed limit refuse it outright, and nothing reaches the store.
      await as(owner).post(`/v1/stores/${storeId}/files/${form.fileId}/complete`).expect(409);
    }
  });

  it('rejects content sent with a different type than the ticket allowed', async () => {
    const form = await ticket(owner, 'application/pdf', PNG.length);
    const stored = await uploadTo(form, PNG, 'image/png');
    if (stored.status < 300) {
      await as(owner).post(`/v1/stores/${storeId}/files/${form.fileId}/complete`).expect(202);
      expect(await settle(form.fileId)).toMatchObject({
        status: 'REJECTED',
        rejectReason: 'TYPE_MISMATCH',
      });
    } else {
      await as(owner).post(`/v1/stores/${storeId}/files/${form.fileId}/complete`).expect(409);
    }
  });

  it('keeps quarantine and private storage closed to anyone without credentials', async () => {
    const file = await upload(PDF, 'application/pdf');
    const endpoint = inject('s3Endpoint');
    const anonymous = await fetch(`${endpoint}/test-private/documents/${storeId}/${file.id}`);
    expect(anonymous.status).toBe(403);
  });

  it('removes a document: it leaves the list, its link stops, and storage no longer has it', async () => {
    const file = await upload(PDF, 'application/pdf', 'old-bill.pdf');
    const link = await as(owner).post(`/v1/stores/${storeId}/files/${file.id}/link`).expect(200);
    const { url } = link.body as { url: string };

    await request(app.getHttpServer())
      .delete(`/v1/stores/${storeId}/files/${file.id}`)
      .set('origin', ORIGIN)
      .set('Cookie', owner.cookies)
      .expect(204);

    const list = await as(owner).get(`/v1/stores/${storeId}/files`).expect(200);
    expect((list.body as FileSummary[]).map((item) => item.id)).not.toContain(file.id);
    await as(owner).post(`/v1/stores/${storeId}/files/${file.id}/link`).expect(404);
    // Even a link issued before removal no longer finds anything.
    expect((await fetch(url)).status).toBe(404);

    const { rows } = await db.query<{ action: string }>(
      `SELECT action FROM audit_logs WHERE metadata->>'fileId' = $1`,
      [file.id],
    );
    expect(rows.map((row) => row.action)).toContain('file.removed');
    await request(app.getHttpServer())
      .delete(`/v1/stores/${storeId}/files/${file.id}`)
      .set('origin', ORIGIN)
      .set('Cookie', owner.cookies)
      .expect(404);
  });

  it('refuses another store, and team members without document access', async () => {
    const file = await upload(PDF, 'application/pdf');
    const outsider = await createUser(app, db, 'docs-outsider');
    await createStore(app, outsider, 'Other');
    await as(outsider).post(`/v1/stores/${storeId}/files/${file.id}/link`).expect(404);
    await as(outsider).get(`/v1/stores/${storeId}/files`).expect(404);

    const manager = await createUser(app, db, 'docs-manager');
    await db.query(
      `INSERT INTO store_memberships (store_id, user_id, role) VALUES ($1, $2, 'MANAGER')`,
      [storeId, manager.id],
    );
    await as(manager).get(`/v1/stores/${storeId}/files`).expect(403);
    await as(manager).post(`/v1/stores/${storeId}/files/${file.id}/link`).expect(403);
    await request(app.getHttpServer())
      .delete(`/v1/stores/${storeId}/files/${file.id}`)
      .set('origin', ORIGIN)
      .set('Cookie', manager.cookies)
      .expect(403);
    await request(app.getHttpServer())
      .delete(`/v1/stores/${storeId}/files/${file.id}`)
      .set('origin', ORIGIN)
      .set('Cookie', outsider.cookies)
      .expect(404);
  });
});

describe('when the malware scanner is down', () => {
  let app: NestExpressApplication;
  let worker: INestApplicationContext;
  let db: pg.Client;

  beforeAll(async () => {
    app = await createTestApp({}, { AUTH_RATE_LIMIT: 'off' });
    // Nothing listens on port 1, so every scan fails to get a verdict.
    useTestEnv({
      WORKER_HEALTH_PORT: '45904',
      MALWARE_SCANNER: 'clamd',
      CLAMD_HOST: '127.0.0.1',
      CLAMD_PORT: '1',
    });
    worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    await worker.init();
    db = await ownerDb();
  });

  afterAll(async () => {
    await worker.close();
    await db.end();
    await app.close();
  });

  it('leaves the file pending, never passed', async () => {
    const owner = await createUser(app, db, 'scanner-down');
    const storeId = await createStore(app, owner, 'Scanner Down');
    const created = await request(app.getHttpServer())
      .post(`/v1/stores/${storeId}/files`)
      .set('origin', ORIGIN)
      .set('Cookie', owner.cookies)
      .send({
        purpose: 'VERIFICATION_DOCUMENT',
        fileName: 'a.pdf',
        contentType: 'application/pdf',
        sizeBytes: PDF.length,
      })
      .expect(201);
    const form = created.body as Ticket;
    const body = new FormData();
    for (const [name, value] of Object.entries(form.fields)) body.append(name, value);
    body.append('file', new Blob([PDF], { type: 'application/pdf' }));
    expect((await fetch(form.url, { method: 'POST', body })).status).toBeLessThan(300);
    await request(app.getHttpServer())
      .post(`/v1/stores/${storeId}/files/${form.fileId}/complete`)
      .set('origin', ORIGIN)
      .set('Cookie', owner.cookies)
      .expect(202);

    // Give the worker time for several attempts.
    await new Promise((resolve) => setTimeout(resolve, 4000));
    const { rows } = await db.query<{ status: string }>(
      `SELECT status FROM stored_files WHERE id = $1`,
      [form.fileId],
    );
    expect(rows[0]?.status).toBe('SCANNING');
    await request(app.getHttpServer())
      .post(`/v1/stores/${storeId}/files/${form.fileId}/link`)
      .set('origin', ORIGIN)
      .set('Cookie', owner.cookies)
      .expect(409);
  });
});
