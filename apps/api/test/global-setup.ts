import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { GenericContainer, Wait } from 'testcontainers';
import type { TestProject } from 'vitest/node';

const POSTGRES_IMAGE = 'postgres:18.6-alpine3.24';
const VALKEY_IMAGE = 'valkey/valkey:9.1.3-alpine3.24';
const MAILPIT_IMAGE = 'axllent/mailpit:v1.33.0';
const APP_PASSWORD = 'test_only_app_password';

declare module 'vitest' {
  export interface ProvidedContext {
    appDatabaseUrl: string;
    ownerDatabaseUrl: string;
    valkeyUrl: string;
    smtpUrl: string;
    mailpitApiUrl: string;
  }
}

/** Real PostgreSQL and Valkey, set up the way deployment does it: migrated by the owner role. */
export default async function setup(project: TestProject) {
  const postgres = await new PostgreSqlContainer(POSTGRES_IMAGE)
    .withDatabase('zewarhub')
    .withUsername('zewar_owner')
    .withPassword('test_only_owner_password')
    .start();

  const valkey = await new GenericContainer(VALKEY_IMAGE)
    .withCommand(['valkey-server', '--maxmemory-policy', 'noeviction'])
    .withExposedPorts(6379)
    .withWaitStrategy(Wait.forLogMessage('Ready to accept connections'))
    .start();

  const mailpit = await new GenericContainer(MAILPIT_IMAGE)
    .withExposedPorts(1025, 8025)
    .withWaitStrategy(Wait.forHttp('/livez', 8025))
    .start();

  const ownerUrl = postgres.getConnectionUri();
  const apiRoot = resolve(import.meta.dirname, '..');
  execFileSync(
    process.execPath,
    [resolve(apiRoot, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy'],
    {
      cwd: apiRoot,
      env: { ...process.env, DATABASE_MIGRATION_URL: ownerUrl },
      stdio: 'pipe',
    },
  );

  const login = await postgres.exec([
    'psql',
    '-U',
    'zewar_owner',
    '-d',
    'zewarhub',
    '-c',
    `ALTER ROLE zewar_app LOGIN PASSWORD '${APP_PASSWORD}'`,
  ]);
  if (login.exitCode !== 0) throw new Error(login.output);

  const appUrl = new URL(ownerUrl);
  appUrl.username = 'zewar_app';
  appUrl.password = APP_PASSWORD;

  project.provide('appDatabaseUrl', appUrl.toString());
  project.provide('ownerDatabaseUrl', ownerUrl);
  project.provide('smtpUrl', `smtp://${mailpit.getHost()}:${mailpit.getMappedPort(1025)}`);
  project.provide('mailpitApiUrl', `http://${mailpit.getHost()}:${mailpit.getMappedPort(8025)}`);
  project.provide('valkeyUrl', `redis://${valkey.getHost()}:${valkey.getMappedPort(6379)}`);

  return async () => {
    await mailpit.stop();
    await valkey.stop();
    await postgres.stop();
  };
}
