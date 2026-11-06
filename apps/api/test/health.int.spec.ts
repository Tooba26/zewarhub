import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createTestApp } from './helpers.js';

describe('health endpoints with working dependencies', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('reports live', async () => {
    const res = await request(app.getHttpServer()).get('/health/live').expect(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('reports ready against real PostgreSQL and Valkey', async () => {
    const res = await request(app.getHttpServer()).get('/health/ready').expect(200);
    expect(res.body).toMatchObject({
      status: 'ok',
      details: { database: { status: 'up' }, valkey: { status: 'up' } },
    });
  });
});

describe('health endpoints with broken dependencies', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp(
      {},
      {
        DATABASE_URL: 'postgresql://zewar_app:wrongpassword@127.0.0.1:1/zewarhub',
        VALKEY_URL: 'redis://127.0.0.1:1',
      },
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('stays live, because a restart would not fix a dependency outage', async () => {
    await request(app.getHttpServer()).get('/health/live').expect(200);
  });

  it('reports not ready, as a problem document that hides connection details', async () => {
    const res = await request(app.getHttpServer()).get('/health/ready').expect(503);
    expect(res.body).toMatchObject({
      code: 'DEPENDENCY_UNAVAILABLE',
      checks: { database: { status: 'down' }, valkey: { status: 'down' } },
    });
    expect(JSON.stringify(res.body)).not.toContain('wrongpassword');
    expect(JSON.stringify(res.body)).not.toContain('127.0.0.1');
  });
});

describe('database roles', () => {
  it('uses a different database URL for the app and for migrations', () => {
    expect(inject('appDatabaseUrl')).not.toBe(inject('ownerDatabaseUrl'));
  });
});
