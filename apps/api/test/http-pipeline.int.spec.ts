import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { apiMetaSchema, PROBLEM_CONTENT_TYPE, problemDetailsSchema } from '@zewarhub/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { Public } from '../src/platform/auth/access.decorators.js';
import { createTestApp } from './helpers.js';

const echoSchema = z.object({ email: z.email(), age: z.number().int().positive() });

@Controller({ path: 'test-only', version: '1' })
class TestOnlyController {
  @Public()
  @Post('echo')
  echo(@Body({ schema: echoSchema }) body: z.infer<typeof echoSchema>) {
    return body;
  }

  @Public()
  @Get('query')
  query(@Query({ schema: z.object({ page: z.coerce.number().int().min(1) }) }) q: object) {
    return q;
  }

  @Public()
  @Get('explode')
  explode(): never {
    throw new Error('password=hunter2 at db.internal');
  }

  // Deliberately has no access declaration.
  @Get('undeclared')
  undeclared() {
    return { leaked: true };
  }
}

describe('HTTP pipeline', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp({ controllers: [TestOnlyController] });
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());

  it('serves versioned routes and matches the shared contract', async () => {
    const res = await http().get('/v1/meta').expect(200);
    expect(apiMetaSchema.safeParse(res.body).success).toBe(true);
  });

  it('refuses a route with no access declaration', async () => {
    const res = await http().get('/v1/test-only/undeclared').expect(401);
    expect(res.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(JSON.stringify(res.body)).not.toContain('leaked');
  });

  it('accepts valid input', async () => {
    await http().post('/v1/test-only/echo').send({ email: 'a@example.com', age: 30 }).expect(201);
  });

  it('reports invalid body fields as a problem document', async () => {
    const res = await http()
      .post('/v1/test-only/echo')
      .send({ email: 'nope', age: -1 })
      .expect(400);
    expect(res.headers['content-type']).toContain(PROBLEM_CONTENT_TYPE);
    const problem = problemDetailsSchema.parse(res.body);
    expect(problem.code).toBe('VALIDATION_FAILED');
    expect(problem.errors?.map((e) => e.path).sort()).toEqual(['age', 'email']);
  });

  it('validates query parameters', async () => {
    await http().get('/v1/test-only/query?page=2').expect(200);
    const res = await http().get('/v1/test-only/query?page=0').expect(400);
    expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('returns a problem document for malformed JSON', async () => {
    const res = await http()
      .post('/v1/test-only/echo')
      .set('content-type', 'application/json')
      .send('{"email":')
      .expect(400);
    expect(problemDetailsSchema.safeParse(res.body).success).toBe(true);
  });

  it('returns a problem document for unknown routes', async () => {
    const res = await http().get('/v1/nope').expect(404);
    expect(res.headers['content-type']).toContain(PROBLEM_CONTENT_TYPE);
    expect(res.body).toMatchObject({ code: 'NOT_FOUND', instance: '/v1/nope' });
  });

  it('never exposes internal error text', async () => {
    const res = await http().get('/v1/test-only/explode').expect(500);
    expect(res.body).toMatchObject({ code: 'INTERNAL_ERROR' });
    expect(JSON.stringify(res.body)).not.toContain('hunter2');
  });

  it('generates a request ID and includes it in errors', async () => {
    const res = await http().get('/v1/nope');
    const body = res.body as { requestId?: string };
    expect(body.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.headers['x-request-id']).toBe(body.requestId);
  });

  it('reuses a well-formed caller request ID', async () => {
    const res = await http().get('/v1/meta').set('x-request-id', 'trace-abc-12345');
    expect(res.headers['x-request-id']).toBe('trace-abc-12345');
  });

  it('replaces a malformed request ID, which prevents log injection', async () => {
    const res = await http().get('/v1/meta').set('x-request-id', 'bad id {"level":"fatal"}');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('sets security headers and hides the framework', async () => {
    const res = await http().get('/v1/meta');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBe("default-src 'none'");
  });

  it('serves OpenAPI outside production, including the shared problem schema', async () => {
    const res = await http().get('/v1/docs-json').expect(200);
    const doc = res.body as {
      paths: Record<string, unknown>;
      components: { schemas: Record<string, unknown> };
    };
    expect(doc.paths['/v1/meta']).toBeDefined();
    expect(doc.paths['/health/ready']).toBeDefined();
    expect(doc.components.schemas['ProblemDetails']).toBeDefined();
  });
});

describe('HTTP pipeline in production mode', () => {
  it('does not expose API docs', async () => {
    const app = await createTestApp(
      {},
      {
        NODE_ENV: 'production',
        SMS_PROVIDER: 'none',
        PASSWORD_BREACH_CHECK: 'hibp',
        MALWARE_SCANNER: 'clamd',
        WEBSITE_CHECKS: 'live',
        CAPTCHA_PROVIDER: 'turnstile',
        TURNSTILE_SECRET_KEY: 'test-secret',
        AI_PROVIDER: 'none',
      },
    );
    try {
      await request(app.getHttpServer()).get('/v1/docs-json').expect(404);
      await request(app.getHttpServer()).get('/v1/docs').expect(404);
    } finally {
      await app.close();
    }
  });
});
