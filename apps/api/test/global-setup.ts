import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { GenericContainer, Wait } from 'testcontainers';
import type { TestProject } from 'vitest/node';

const POSTGRES_IMAGE = 'postgres:18.6-alpine3.24';
const VALKEY_IMAGE = 'valkey/valkey:9.1.3-alpine3.24';
const MAILPIT_IMAGE = 'axllent/mailpit:v1.33.0';
const SEAWEEDFS_IMAGE = 'chrislusf/seaweedfs:4.52';
export const TEST_S3_KEY = 'test_only_access_key';
export const TEST_S3_SECRET = 'test_only_secret_key';
export const TEST_BUCKETS = {
  private: 'test-private',
  quarantine: 'test-quarantine',
  public: 'test-public',
};
const APP_PASSWORD = 'test_only_app_password';

declare module 'vitest' {
  export interface ProvidedContext {
    appDatabaseUrl: string;
    ownerDatabaseUrl: string;
    valkeyUrl: string;
    smtpUrl: string;
    mailpitApiUrl: string;
    s3Endpoint: string;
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

  // Storage with credentials required, as in Compose, so signed links are really tested.
  const seaweedfs = await new GenericContainer(SEAWEEDFS_IMAGE)
    .withCommand([
      'server',
      '-dir=/data',
      '-s3',
      '-s3.port=8333',
      '-s3.config=/etc/seaweedfs/s3.json',
      '-s3.allowedOrigins=http://localhost:3000',
      '-master.volumeSizeLimitMB=64',
    ])
    .withCopyContentToContainer([
      {
        content: JSON.stringify({
          identities: [
            {
              name: 'test',
              credentials: [{ accessKey: TEST_S3_KEY, secretKey: TEST_S3_SECRET }],
              actions: ['Admin', 'Read', 'Write', 'List', 'Tagging'],
            },
          ],
        }),
        target: '/etc/seaweedfs/s3.json',
      },
    ])
    .withExposedPorts(8333, 9333)
    .withWaitStrategy(Wait.forHttp('/cluster/healthz', 9333))
    .start();
  const s3Endpoint = `http://${seaweedfs.getHost()}:${seaweedfs.getMappedPort(8333)}`;
  const s3 = new S3Client({
    endpoint: s3Endpoint,
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId: TEST_S3_KEY, secretAccessKey: TEST_S3_SECRET },
  });
  for (const bucket of Object.values(TEST_BUCKETS)) {
    // The S3 gateway can lag the cluster health check by a few seconds.
    for (let attempt = 0; ; attempt += 1) {
      try {
        await s3.send(new CreateBucketCommand({ Bucket: bucket }));
        break;
      } catch (error) {
        if (attempt > 30) throw error;
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  }
  s3.destroy();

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
  project.provide('s3Endpoint', s3Endpoint);
  project.provide('valkeyUrl', `redis://${valkey.getHost()}:${valkey.getMappedPort(6379)}`);

  return async () => {
    await seaweedfs.stop();
    await mailpit.stop();
    await valkey.stop();
    await postgres.stop();
  };
}
