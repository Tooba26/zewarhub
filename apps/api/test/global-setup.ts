import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { GenericContainer, Wait } from 'testcontainers';
import type { TestProject } from 'vitest/node';
import * as local from '../../../scripts/local/services.mjs';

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
const OWNER_PASSWORD = 'test_only_owner_password';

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

interface Services {
  ownerUrl: string;
  /** Null when the app role's password was already set while creating the cluster. */
  setAppPassword: ((sql: string) => Promise<void>) | null;
  valkeyUrl: string;
  smtpUrl: string;
  mailpitApiUrl: string;
  s3Endpoint: string;
  stop: () => Promise<void>;
}

const S3_IDENTITIES = JSON.stringify({
  identities: [
    {
      name: 'test',
      credentials: [{ accessKey: TEST_S3_KEY, secretKey: TEST_S3_SECRET }],
      actions: ['Admin', 'Read', 'Write', 'List', 'Tagging'],
    },
  ],
});

/** CI and Linux: throwaway containers through Testcontainers. */
async function containerServices(): Promise<Services> {
  const postgres = await new PostgreSqlContainer(POSTGRES_IMAGE)
    .withDatabase('zewarhub')
    .withUsername('zewar_owner')
    .withPassword(OWNER_PASSWORD)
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
    .withCopyContentToContainer([{ content: S3_IDENTITIES, target: '/etc/seaweedfs/s3.json' }])
    .withExposedPorts(8333, 9333)
    .withWaitStrategy(Wait.forHttp('/cluster/healthz', 9333))
    .start();

  return {
    ownerUrl: postgres.getConnectionUri(),
    setAppPassword: async (sql) => {
      const result = await postgres.exec([
        'psql',
        '-U',
        'zewar_owner',
        '-d',
        'zewarhub',
        '-c',
        sql,
      ]);
      if (result.exitCode !== 0) throw new Error(result.output);
    },
    valkeyUrl: `redis://${valkey.getHost()}:${String(valkey.getMappedPort(6379))}`,
    smtpUrl: `smtp://${mailpit.getHost()}:${String(mailpit.getMappedPort(1025))}`,
    mailpitApiUrl: `http://${mailpit.getHost()}:${String(mailpit.getMappedPort(8025))}`,
    s3Endpoint: `http://${seaweedfs.getHost()}:${String(seaweedfs.getMappedPort(8333))}`,
    stop: async () => {
      await seaweedfs.stop();
      await mailpit.stop();
      await valkey.stop();
      await postgres.stop();
    },
  };
}

/**
 * Windows without Docker: the same programs from `.local/bin`, started fresh in a temporary folder
 * on free ports, so they never touch the local stack's data (Phase 2 plan, section 2).
 */
async function localServices(): Promise<Services> {
  if (!local.installed()) await local.install();
  const root = mkdtempSync(join(tmpdir(), 'zewarhub-it-'));
  const logs = join(root, 'logs');
  mkdirSync(logs);
  const [
    pg,
    redis,
    smtp,
    mailUi,
    master,
    masterGrpc,
    volume,
    volumeGrpc,
    filer,
    filerGrpc,
    s3,
    s3Grpc,
  ] = (await local.freePorts(12)) as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const weedPorts = { master, masterGrpc, volume, volumeGrpc, filer, filerGrpc, s3, s3Grpc };
  const pgData = join(root, 'postgres');
  const pids: number[] = [];

  const stop = async () => {
    for (const pid of pids) local.killTree(pid);
    try {
      local.stopPostgres({ dataDir: pgData });
    } catch {
      // Not started.
    }
    // Windows releases file handles a moment after a process exits.
    await new Promise((ok) => setTimeout(ok, 500));
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  };

  try {
    local.initPostgres({
      dataDir: pgData,
      port: pg,
      owner: 'zewar_owner',
      ownerPassword: OWNER_PASSWORD,
      database: 'zewarhub',
      appPassword: APP_PASSWORD,
    });
    pids.push(
      local.startRedis({
        dataDir: join(root, 'redis'),
        port: redis,
        log: join(logs, 'redis.log'),
        persist: false,
      }),
      local.startMailpit({
        smtpPort: smtp,
        uiPort: mailUi,
        log: join(logs, 'mailpit.log'),
        cwd: root,
      }),
    );
    const s3Config = join(root, 's3.json');
    writeFileSync(s3Config, S3_IDENTITIES);
    pids.push(
      local.startSeaweedfs({
        dataDir: join(root, 'seaweedfs'),
        ports: weedPorts,
        s3Config,
        allowedOrigin: 'http://localhost:3000',
        log: join(logs, 'seaweedfs.log'),
        volumeSizeMb: 64,
      }),
    );
    await local.waitFor('Redis', () => local.redisReady(redis));
    await local.waitFor('Mailpit', () => local.httpOk(`http://127.0.0.1:${String(mailUi)}/livez`));
    await local.waitFor('SeaweedFS', () =>
      local.httpOk(`http://127.0.0.1:${String(master)}/cluster/healthz`),
    );
  } catch (error) {
    await stop();
    throw error;
  }

  return {
    ownerUrl: `postgresql://zewar_owner:${OWNER_PASSWORD}@127.0.0.1:${String(pg)}/zewarhub`,
    setAppPassword: null,
    valkeyUrl: `redis://127.0.0.1:${String(redis)}`,
    smtpUrl: `smtp://127.0.0.1:${String(smtp)}`,
    mailpitApiUrl: `http://127.0.0.1:${String(mailUi)}`,
    s3Endpoint: `http://127.0.0.1:${String(s3)}`,
    stop,
  };
}

/**
 * Which services back the tests: INTEGRATION_SERVICES=local or containers. Windows defaults to
 * local once `pnpm local:setup` has run; everything else (CI included) uses containers.
 */
function mode(): 'local' | 'containers' {
  const chosen = process.env['INTEGRATION_SERVICES'];
  if (chosen === 'local' || chosen === 'containers') return chosen;
  return process.platform === 'win32' && local.installed() ? 'local' : 'containers';
}

/** Real PostgreSQL and Valkey, set up the way deployment does it: migrated by the owner role. */
export default async function setup(project: TestProject) {
  // The video tests run ffmpeg by name; the test workers inherit this.
  if (process.platform === 'win32' && local.installed()) {
    Object.assign(process.env, local.withFfmpeg(process.env));
  }
  const services = mode() === 'local' ? await localServices() : await containerServices();
  try {
    const s3 = new S3Client({
      endpoint: services.s3Endpoint,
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

    const apiRoot = resolve(import.meta.dirname, '..');
    execFileSync(
      process.execPath,
      [resolve(apiRoot, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy'],
      {
        cwd: apiRoot,
        env: { ...process.env, DATABASE_MIGRATION_URL: services.ownerUrl },
        stdio: 'pipe',
      },
    );
    await services.setAppPassword?.(`ALTER ROLE zewar_app LOGIN PASSWORD '${APP_PASSWORD}'`);
  } catch (error) {
    await services.stop();
    throw error;
  }

  const appUrl = new URL(services.ownerUrl);
  appUrl.username = 'zewar_app';
  appUrl.password = APP_PASSWORD;

  project.provide('appDatabaseUrl', appUrl.toString());
  project.provide('ownerDatabaseUrl', services.ownerUrl);
  project.provide('smtpUrl', services.smtpUrl);
  project.provide('mailpitApiUrl', services.mailpitApiUrl);
  project.provide('s3Endpoint', services.s3Endpoint);
  project.provide('valkeyUrl', services.valkeyUrl);

  return services.stop;
}
