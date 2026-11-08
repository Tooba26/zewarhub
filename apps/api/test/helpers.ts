import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { ModuleMetadata } from '@nestjs/common';
import { inject } from 'vitest';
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
    WEB_ORIGIN: 'http://localhost:3000',
    SMTP_URL: inject('smtpUrl'),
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
