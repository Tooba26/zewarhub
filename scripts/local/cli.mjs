/* eslint-disable no-console -- a command-line tool that reports to the person running it */
/**
 * The local stack without Docker.
 *
 *   pnpm local:setup              download and verify the services (once; also run by local:up)
 *   pnpm local:up                 services, migrations and the built API, worker and web app
 *   pnpm local:up --services      services only, for `pnpm dev`
 *   pnpm local:up --e2e           as local:up, with the sign-in limits off for the browser tests
 *   pnpm local:up --no-build      skip the build step (use what is already built)
 *   pnpm local:status             what is running, and how much memory each part uses
 *   pnpm local:down               stop everything; data stays in .local/data
 *
 * It reads the same root `.env` as the Compose stack and uses the same host ports, so the two are
 * interchangeable (but cannot run at the same time).
 */
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import {
  BIN,
  LOCAL_DIR,
  REPO_ROOT,
  alive,
  createBuckets,
  httpOk,
  initPostgres,
  install,
  installed,
  killTree,
  portInUse,
  postgresReady,
  redisReady,
  startDetached,
  startMailpit,
  startPostgres,
  startRedis,
  startSeaweedfs,
  stopPostgres,
  stopRedis,
  waitFor,
  withFfmpeg,
} from './services.mjs';

const DATA = join(LOCAL_DIR, 'data');
const LOGS = join(LOCAL_DIR, 'logs');
const RUN = join(LOCAL_DIR, 'run');
const STATE_FILE = join(RUN, 'state.json');
const PG_DATA = join(DATA, 'postgres');

/** SeaweedFS's internal listeners. Only the S3 port is used by the app. */
const WEED_PORTS = {
  master: 19333,
  masterGrpc: 29333,
  volume: 18080,
  volumeGrpc: 28080,
  filer: 18888,
  filerGrpc: 28888,
  s3Grpc: 28333,
};

function loadDotEnv() {
  const file = join(REPO_ROOT, '.env');
  if (!existsSync(file)) {
    copyFileSync(join(REPO_ROOT, '.env.example'), file);
    console.log('Created .env from .env.example.');
  }
  return parseEnv(readFileSync(file, 'utf8'));
}

function readState() {
  try {
    return JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return { pids: {} };
  }
}

function writeState(state) {
  mkdirSync(RUN, { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

function logFile(name) {
  mkdirSync(LOGS, { recursive: true });
  const file = join(LOGS, `${name}.log`);
  rmSync(file, { force: true });
  return file;
}

function ports(env) {
  return {
    postgres: Number(env.POSTGRES_HOST_PORT ?? 55432),
    redis: Number(env.VALKEY_HOST_PORT ?? 56379),
    s3: Number(env.S3_HOST_PORT ?? 58333),
    mailUi: Number(env.MAILPIT_UI_HOST_PORT ?? 58025),
    smtp: Number(env.MAILPIT_SMTP_HOST_PORT ?? 51025),
    api: Number(env.API_PORT ?? 4000),
    worker: Number(env.WORKER_HEALTH_PORT ?? 4001),
    web: Number(env.WEB_HOST_PORT ?? 3000),
  };
}

async function ensureFree(port, what) {
  if (await portInUse(port)) {
    throw new Error(
      `Port ${String(port)} (${what}) is already in use. If the Docker stack is running, stop it ` +
        'first with: pnpm stack:down',
    );
  }
}

async function upServices(env, state) {
  const p = ports(env);

  if (postgresReady(p.postgres)) {
    console.log('PostgreSQL already running.');
  } else {
    await ensureFree(p.postgres, 'PostgreSQL');
    if (existsSync(join(PG_DATA, 'PG_VERSION'))) {
      startPostgres({ dataDir: PG_DATA, log: logFile('postgres') });
    } else {
      console.log('Creating the database cluster (first run)...');
      initPostgres({
        dataDir: PG_DATA,
        port: p.postgres,
        owner: env.POSTGRES_USER ?? 'zewar_owner',
        ownerPassword: env.POSTGRES_PASSWORD ?? 'dev_only_owner_password',
        database: env.POSTGRES_DB ?? 'zewarhub',
        appPassword: env.ZEWAR_APP_DB_PASSWORD ?? 'dev_only_app_password',
      });
    }
    console.log('PostgreSQL started.');
  }

  if (redisReady(p.redis)) {
    console.log('Redis already running.');
  } else {
    await ensureFree(p.redis, 'Redis');
    state.pids.redis = startRedis({
      dataDir: join(DATA, 'redis'),
      port: p.redis,
      log: logFile('redis'),
      persist: true,
    });
    await waitFor('Redis', () => redisReady(p.redis), 30_000);
    console.log('Redis started.');
  }

  const weedHealth = `http://127.0.0.1:${String(WEED_PORTS.master)}/cluster/healthz`;
  if (await httpOk(weedHealth).catch(() => false)) {
    console.log('SeaweedFS already running.');
  } else {
    await ensureFree(p.s3, 'S3 storage');
    const s3Config = join(RUN, 's3.json');
    mkdirSync(RUN, { recursive: true });
    writeFileSync(
      s3Config,
      JSON.stringify({
        identities: [
          {
            name: 'zewarhub-app',
            credentials: [
              {
                accessKey: env.S3_ACCESS_KEY_ID ?? 'dev_only_access_key',
                secretKey: env.S3_SECRET_ACCESS_KEY ?? 'dev_only_secret_key',
              },
            ],
            actions: ['Admin', 'Read', 'Write', 'List', 'Tagging'],
          },
        ],
      }),
    );
    state.pids.seaweedfs = startSeaweedfs({
      dataDir: join(DATA, 'seaweedfs'),
      ports: { ...WEED_PORTS, s3: p.s3 },
      s3Config,
      allowedOrigin: env.WEB_ORIGIN ?? 'http://localhost:3000',
      log: logFile('seaweedfs'),
      volumeSizeMb: 256,
    });
    await waitFor('SeaweedFS', () => httpOk(weedHealth), 60_000);
    console.log('SeaweedFS started.');
  }
  // The S3 gateway can lag the cluster health check by a few seconds.
  await waitFor(
    'Storage buckets',
    () => {
      createBuckets({
        ports: WEED_PORTS,
        buckets: [
          env.S3_BUCKET_PUBLIC ?? 'zewarhub-public',
          env.S3_BUCKET_PRIVATE ?? 'zewarhub-private',
          env.S3_BUCKET_QUARANTINE ?? 'zewarhub-quarantine',
        ],
      });
      return true;
    },
    60_000,
  );

  const mailHealth = `http://127.0.0.1:${String(p.mailUi)}/livez`;
  if (await httpOk(mailHealth).catch(() => false)) {
    console.log('Mailpit already running.');
  } else {
    await ensureFree(p.smtp, 'Mailpit SMTP');
    await ensureFree(p.mailUi, 'Mailpit');
    state.pids.mailpit = startMailpit({
      smtpPort: p.smtp,
      uiPort: p.mailUi,
      log: logFile('mailpit'),
      cwd: LOCAL_DIR,
    });
    await waitFor('Mailpit', () => httpOk(mailHealth), 30_000);
    console.log('Mailpit started.');
  }
}

function run(cmd, args, options = {}) {
  execFileSync(cmd, args, { stdio: 'inherit', cwd: REPO_ROOT, ...options });
}

/** pnpm is a .cmd shim on Windows, which Node only runs through a shell. */
function pnpm(args, options = {}) {
  execFileSync(`pnpm ${args.join(' ')}`, {
    stdio: 'inherit',
    cwd: REPO_ROOT,
    shell: true,
    ...options,
  });
}

async function upApps(env, state, { build, e2e }) {
  const p = ports(env);
  for (const [name, port] of [
    ['API', p.api],
    ['worker', p.worker],
    ['web app', p.web],
  ]) {
    await ensureFree(port, name);
  }

  if (build) {
    // One at a time: the web build alone peaks above 1 GB. Unchanged builds come from cache.
    console.log('Building the API and web app (cached when unchanged)...');
    pnpm([
      'exec',
      'turbo',
      'run',
      'build',
      '--filter=@zewarhub/api',
      '--filter=@zewarhub/web',
      '--concurrency=1',
    ]);
  }
  const apiDist = join(REPO_ROOT, 'apps/api/dist/main.js');
  const standalone = join(REPO_ROOT, 'apps/web/.next/standalone');
  if (!existsSync(apiDist) || !existsSync(standalone)) {
    throw new Error('No build found. Run without --no-build.');
  }
  // The standalone server serves static files only from its own folder, as the web image does.
  cpSync(join(REPO_ROOT, 'apps/web/.next/static'), join(standalone, 'apps/web/.next/static'), {
    recursive: true,
  });

  console.log('Applying migrations...');
  const apiDir = join(REPO_ROOT, 'apps/api');
  run(process.execPath, [join(apiDir, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy'], {
    cwd: apiDir,
    env: { ...process.env, ...env },
  });

  // As in Compose: the web server is the one proxy in front of the API, so the API trusts one hop
  // and sees each visitor's address (M11).
  const serverEnv = {
    ...withFfmpeg(process.env),
    ...env,
    TRUST_PROXY_HOPS: '1',
    RELEASE: 'local',
    ...(e2e ? { AUTH_RATE_LIMIT: 'off' } : {}),
  };
  state.pids.api = startDetached(process.execPath, ['dist/main.js'], {
    cwd: apiDir,
    log: logFile('api'),
    env: serverEnv,
  });
  state.pids.worker = startDetached(process.execPath, ['dist/worker.js'], {
    cwd: apiDir,
    log: logFile('worker'),
    env: serverEnv,
  });
  const apiUrl = `http://127.0.0.1:${String(p.api)}`;
  await waitFor('API', () => httpOk(`${apiUrl}/health/ready`), 90_000);
  await waitFor('Worker', () => httpOk(`http://127.0.0.1:${String(p.worker)}/health/live`), 60_000);
  console.log('API and worker started.');

  state.pids.web = startDetached(process.execPath, ['apps/web/server.js'], {
    cwd: standalone,
    log: logFile('web'),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(p.web),
      HOSTNAME: '127.0.0.1',
      API_INTERNAL_URL: apiUrl,
      STORAGE_PUBLIC_ORIGIN: env.STORAGE_PUBLIC_ORIGIN ?? `http://localhost:${String(p.s3)}`,
      DESIGN_GALLERY: 'true',
      ...(env.TURNSTILE_SITE_KEY ? { TURNSTILE_SITE_KEY: env.TURNSTILE_SITE_KEY } : {}),
    },
  });
  await waitFor('Web app', () => httpOk(`http://127.0.0.1:${String(p.web)}/healthz`), 90_000);
  state.apps = true;
  console.log('Web app started.');
}

async function up(flags) {
  if (!installed()) await install();
  const env = loadDotEnv();
  const state = readState();
  try {
    await upServices(env, state);
    writeState(state);
    if (!flags.has('--services')) {
      await upApps(env, state, { build: !flags.has('--no-build'), e2e: flags.has('--e2e') });
    }
  } finally {
    writeState(state);
  }
  const p = ports(env);
  console.log('');
  if (state.apps) {
    console.log(`Website:  http://localhost:${String(p.web)}/en`);
    console.log(`API:      http://localhost:${String(p.api)}/health/ready`);
  } else {
    console.log('Services are up. Start the apps with: pnpm dev');
  }
  console.log(`Mailbox:  http://localhost:${String(p.mailUi)}`);
  console.log('Logs:     .local/logs   Stop with: pnpm local:down');
}

function down() {
  const env = loadDotEnv();
  const p = ports(env);
  const state = readState();
  for (const name of ['web', 'worker', 'api', 'mailpit', 'seaweedfs']) {
    const pid = state.pids[name];
    if (pid && alive(pid)) {
      killTree(pid);
      console.log(`Stopped ${name}.`);
    }
  }
  if (redisReady(p.redis)) {
    stopRedis(p.redis);
    console.log('Stopped Redis.');
  }
  if (postgresReady(p.postgres)) {
    stopPostgres({ dataDir: PG_DATA });
    console.log('Stopped PostgreSQL.');
  }
  rmSync(STATE_FILE, { force: true });
}

/** Working-set memory of the given processes, from tasklist, in MB. */
function memoryMb(filter) {
  try {
    const out = execFileSync('tasklist', ['/FI', filter, '/FO', 'CSV', '/NH'], {
      stdio: 'pipe',
    }).toString();
    let kb = 0;
    for (const line of out.split(/\r?\n/)) {
      const match = /"([\d.,\s]+) K"$/.exec(line.trim());
      if (match) kb += Number(match[1].replace(/[^\d]/g, ''));
    }
    return Math.round(kb / 1024);
  } catch {
    return 0;
  }
}

function status() {
  const env = loadDotEnv();
  const p = ports(env);
  const state = readState();
  const rows = [
    ['PostgreSQL', postgresReady(p.postgres), memoryMb('IMAGENAME eq postgres.exe')],
    ['Redis', redisReady(p.redis), memoryMb('IMAGENAME eq redis-server.exe')],
    [
      'SeaweedFS',
      Boolean(state.pids.seaweedfs && alive(state.pids.seaweedfs)),
      memoryMb('IMAGENAME eq weed.exe'),
    ],
    [
      'Mailpit',
      Boolean(state.pids.mailpit && alive(state.pids.mailpit)),
      memoryMb('IMAGENAME eq mailpit.exe'),
    ],
  ];
  for (const name of ['api', 'worker', 'web']) {
    const pid = state.pids[name];
    const running = Boolean(pid && alive(pid));
    rows.push([name, running, running ? memoryMb(`PID eq ${String(pid)}`) : 0]);
  }
  let total = 0;
  for (const [name, running, mb] of rows) {
    total += running ? mb : 0;
    console.log(
      `${name.padEnd(11)} ${running ? 'running' : 'stopped'}  ${running ? `${String(mb)} MB` : ''}`,
    );
  }
  console.log(`${'Total'.padEnd(11)}          ${String(total)} MB`);
}

const [command, ...rest] = process.argv.slice(2);
const flags = new Set(rest);
try {
  if (command === 'setup') {
    await install();
    console.log(`Ready: binaries in ${join('.local', 'bin')}. Start with: pnpm local:up`);
  } else if (command === 'up') {
    await up(flags);
  } else if (command === 'down') {
    down();
  } else if (command === 'status') {
    status();
  } else {
    console.error(
      'Usage: node scripts/local/cli.mjs <setup|up|down|status> [--services] [--e2e] [--no-build]',
    );
    process.exit(2);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  console.error('Logs are in .local/logs.');
  process.exit(1);
}
