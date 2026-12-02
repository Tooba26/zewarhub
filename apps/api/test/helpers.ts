import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { ModuleMetadata } from '@nestjs/common';
import { inject } from 'vitest';
import { TEST_BUCKETS, TEST_S3_KEY, TEST_S3_SECRET } from './global-setup.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { parseEnv } from '../src/platform/config/env.js';

export function useTestEnv(overrides: Record<string, string> = {}) {
  const values = {
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: inject('appDatabaseUrl'),
    VALKEY_URL: inject('valkeyUrl'),
    OUTBOX_POLL_INTERVAL_MS: '50',
    BETTER_AUTH_SECRET: 'test_only_auth_secret_0123456789abcdefghij',
    FIELD_ENCRYPTION_KEYS: `1:${Buffer.alloc(32, 7).toString('base64')}`,
    BLIND_INDEX_KEY: Buffer.alloc(32, 9).toString('base64'),
    WEBSITE_CHECKS: 'fixtures',
    WEB_ORIGIN: 'http://localhost:3000',
    SMTP_URL: inject('smtpUrl'),
    S3_ENDPOINT: inject('s3Endpoint'),
    S3_ACCESS_KEY_ID: TEST_S3_KEY,
    S3_SECRET_ACCESS_KEY: TEST_S3_SECRET,
    S3_BUCKET_PRIVATE: TEST_BUCKETS.private,
    S3_BUCKET_QUARANTINE: TEST_BUCKETS.quarantine,
    S3_BUCKET_PUBLIC: TEST_BUCKETS.public,
    // A free port, so a worker in the test never clashes with a local stack's worker on 4001.
    WORKER_HEALTH_PORT: '0',
    ...overrides,
  };
  Object.assign(process.env, values);
  return parseEnv(values);
}

/** The real application with the real global pipeline, plus any test-only additions. */
export async function createTestApp(
  extra: Pick<ModuleMetadata, 'controllers' | 'imports'> = {},
  envOverrides: Record<string, string> = {},
): Promise<NestExpressApplication> {
  const env = useTestEnv(envOverrides);
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule, ...(extra.imports ?? [])],
    controllers: extra.controllers ?? [],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  await configureApp(app, env);
  await app.init();
  return app;
}
