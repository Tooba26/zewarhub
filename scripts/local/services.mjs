/**
 * Native Windows services for local development without Docker (Phase 2 plan, section 2).
 *
 * Used by the `pnpm local:*` commands and by the API integration tests when
 * INTEGRATION_SERVICES=local. Every binary is pinned by version and SHA-256 and lives under the
 * git-ignored `.local/` folder, so nothing is installed system-wide and no admin rights are needed.
 */
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  openSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const REPO_ROOT = resolve(import.meta.dirname, '../..');
export const LOCAL_DIR = join(REPO_ROOT, '.local');
const CACHE_DIR = join(LOCAL_DIR, 'cache');
const BIN_DIR = join(LOCAL_DIR, 'bin');

/**
 * Pinned downloads. The Redis, Mailpit and SeaweedFS hashes match the ones their projects publish
 * (release notes, asset digest and .md5 file), and so does ffmpeg's (asset digest). EDB publishes no checksum for the PostgreSQL zip, so
 * its hash was recorded from the official download on 2026-11-15.
 */
export const PACKAGES = {
  postgres: {
    version: '18.6',
    url: 'https://get.enterprisedb.com/postgresql/postgresql-18.6-1-windows-x64-binaries.zip',
    sha256: 'fbe23da234ee31547bf8a36d29dfd81e82b849df2d2b78d2eecb43d360252f8c',
    // Only the server and client tools; the zip also carries pgAdmin and StackBuilder.
    extract: ['pgsql/bin', 'pgsql/lib', 'pgsql/share'],
    dir: '',
  },
  redis: {
    version: '8.10.3',
    url: 'https://github.com/redis-windows/redis-windows/releases/download/8.10.3/Redis-8.10.3-Windows-x64-msys2.zip',
    sha256: 'af16df340525b431e9ec8dabfd625d5e7a233f82805b5418819904ea909c447f',
    extract: [],
    dir: '',
  },
  seaweedfs: {
    version: '4.52',
    url: 'https://github.com/seaweedfs/seaweedfs/releases/download/4.52/windows_amd64.zip',
    sha256: 'e3dfe6c441686887b8fdde4420aa2c11ad9c8ce152340bd053e8176e07851a26',
    extract: [],
    dir: 'seaweedfs',
  },
  // Product videos (M7). The API image installs Debian's ffmpeg; this is the gyan.dev release build.
  ffmpeg: {
    version: '9.0.2',
    url: 'https://github.com/GyanD/codexffmpeg/releases/download/9.0.2/ffmpeg-9.0.2-essentials_build.zip',
    sha256: '60f467265b1e312373dbcd92200c2618a74850f98d3d078e94296bb3fa2047ba',
    extract: [
      'ffmpeg-9.0.2-essentials_build/bin/ffmpeg.exe',
      'ffmpeg-9.0.2-essentials_build/bin/ffprobe.exe',
    ],
    dir: 'ffmpeg',
  },
  mailpit: {
    version: '1.33.0',
    url: 'https://github.com/axllent/mailpit/releases/download/v1.33.0/mailpit-windows-amd64.zip',
    sha256: '47122dd828ff80dcaef62b2952c478b178afadadf066c990489608e537121bfd',
    extract: [],
    dir: 'mailpit',
  },
};

export const BIN = {
  pgCtl: join(BIN_DIR, 'pgsql/bin/pg_ctl.exe'),
  initdb: join(BIN_DIR, 'pgsql/bin/initdb.exe'),
  psql: join(BIN_DIR, 'pgsql/bin/psql.exe'),
  pgIsReady: join(BIN_DIR, 'pgsql/bin/pg_isready.exe'),
  pgDump: join(BIN_DIR, 'pgsql/bin/pg_dump.exe'),
  redisServer: join(BIN_DIR, 'Redis-8.10.3-Windows-x64-msys2/redis-server.exe'),
  redisCli: join(BIN_DIR, 'Redis-8.10.3-Windows-x64-msys2/redis-cli.exe'),
  weed: join(BIN_DIR, 'seaweedfs/weed.exe'),
  mailpit: join(BIN_DIR, 'mailpit/mailpit.exe'),
  ffmpeg: join(BIN_DIR, 'ffmpeg/ffmpeg-9.0.2-essentials_build/bin/ffmpeg.exe'),
  ffprobe: join(BIN_DIR, 'ffmpeg/ffmpeg-9.0.2-essentials_build/bin/ffprobe.exe'),
};

/** Put first on PATH so the API, worker and tests find ffmpeg and ffprobe. */
export const FFMPEG_DIR = join(BIN_DIR, 'ffmpeg/ffmpeg-9.0.2-essentials_build/bin');

/** The environment with FFMPEG_DIR first on PATH (Windows names the variable Path). */
export function withFfmpeg(env) {
  const key = Object.keys(env).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH';
  return { ...env, [key]: `${FFMPEG_DIR};${env[key] ?? ''}` };
}

/** True when every binary is in place. */
export function installed() {
  return Object.values(BIN).every((path) => existsSync(path));
}

async function sha256(file) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

/** Downloads, verifies and unpacks anything missing. Safe to run repeatedly. */
export async function install(log = console.log) {
  if (process.platform !== 'win32') {
    throw new Error(
      'The local stack targets Windows. On Linux or macOS, use Docker: pnpm stack:up',
    );
  }
  mkdirSync(CACHE_DIR, { recursive: true });
  mkdirSync(BIN_DIR, { recursive: true });
  // Windows' own bsdtar unpacks zip files; Git's GNU tar, often first on PATH, cannot.
  const tar = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'tar.exe');
  for (const [name, pkg] of Object.entries(PACKAGES)) {
    // Written after a successful unpack; a running service's files cannot be replaced anyway.
    const marker = join(BIN_DIR, `.${name}-${pkg.version}`);
    if (existsSync(marker)) continue;
    const archive = join(CACHE_DIR, pkg.url.split('/').pop());
    if (!existsSync(archive) || (await sha256(archive)) !== pkg.sha256) {
      log(`Downloading ${name} ${pkg.version}...`);
      const response = await fetch(pkg.url);
      if (!response.ok || !response.body) {
        throw new Error(`Download of ${name} failed: HTTP ${String(response.status)}`);
      }
      await pipeline(Readable.fromWeb(response.body), createWriteStream(archive));
      const actual = await sha256(archive);
      if (actual !== pkg.sha256) {
        rmSync(archive);
        throw new Error(`${name}: checksum mismatch (expected ${pkg.sha256}, got ${actual})`);
      }
    }
    const target = join(BIN_DIR, pkg.dir);
    mkdirSync(target, { recursive: true });
    log(`Unpacking ${name}...`);
    execFileSync(tar, ['-xf', archive, '-C', target, ...pkg.extract], { stdio: 'pipe' });
    writeFileSync(marker, pkg.sha256);
  }
  if (!installed()) throw new Error('Unpacked, but some binaries are missing');
}

/** Distinct free TCP ports on 127.0.0.1. */
export async function freePorts(count) {
  const servers = [];
  const ports = [];
  for (let i = 0; i < count; i += 1) {
    const server = createServer();
    await new Promise((ok, fail) => {
      server.once('error', fail);
      server.listen(0, '127.0.0.1', ok);
    });
    servers.push(server);
    ports.push(server.address().port);
  }
  await Promise.all(servers.map((server) => new Promise((ok) => server.close(ok))));
  return ports;
}

/** Resolves true if something is already listening on the port. */
export function portInUse(port) {
  return new Promise((ok) => {
    const server = createServer();
    server.once('error', () => ok(true));
    server.listen(port, '127.0.0.1', () => server.close(() => ok(false)));
  });
}

/** Starts a long-running program in the background with its output in a log file. */
export function startDetached(exe, args, { cwd, log, env }) {
  const out = openSync(log, 'a');
  const child = spawn(exe, args, {
    cwd,
    env: env ?? process.env,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', out, out],
  });
  child.unref();
  return child.pid;
}

export function killTree(pid) {
  try {
    execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'pipe' });
  } catch {
    // Already gone.
  }
}

export function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Polls until `check` resolves true, or throws with `what` after the timeout. */
export async function waitFor(what, check, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      if (await check()) return;
    } catch {
      // Not ready yet.
    }
    if (Date.now() > deadline) throw new Error(`${what} did not become ready in time`);
    await new Promise((ok) => setTimeout(ok, 500));
  }
}

export async function httpOk(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
  return response.ok;
}

// ---- PostgreSQL ---------------------------------------------------------------------------------

/**
 * Creates a cluster like the Compose one: the owner is the superuser, the database is created, and
 * the application role exists without bypassing row-level security. Small-machine settings.
 */
export function initPostgres({ dataDir, port, owner, ownerPassword, database, appPassword }) {
  const pwFile = join(dataDir, '..', `.pw-${String(process.pid)}`);
  mkdirSync(join(dataDir, '..'), { recursive: true });
  writeFileSync(pwFile, ownerPassword);
  try {
    execFileSync(
      BIN.initdb,
      [
        '-D',
        dataDir,
        '-U',
        owner,
        `--pwfile=${pwFile}`,
        '-A',
        'scram-sha-256',
        '-E',
        'UTF8',
        '--locale-provider=builtin',
        '--builtin-locale=C.UTF-8',
      ],
      { stdio: 'pipe' },
    );
  } finally {
    rmSync(pwFile, { force: true });
  }
  writeFileSync(
    join(dataDir, 'postgresql.auto.conf'),
    [
      `port = ${String(port)}`,
      "listen_addresses = '127.0.0.1'",
      'shared_buffers = 128MB',
      'max_connections = 100',
      'work_mem = 8MB',
      'maintenance_work_mem = 64MB',
      "timezone = 'UTC'",
      "log_timezone = 'UTC'",
      // Development only: faster commits, still crash-safe for the database files themselves.
      'synchronous_commit = off',
      '',
    ].join('\n'),
  );
  startPostgres({ dataDir, log: join(dataDir, '..', 'postgres-init.log') });
  const env = { ...process.env, PGPASSWORD: ownerPassword };
  execFileSync(
    BIN.psql,
    [
      '-h',
      '127.0.0.1',
      '-p',
      String(port),
      '-U',
      owner,
      '-d',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      `CREATE DATABASE "${database}"`,
      '-c',
      `CREATE ROLE zewar_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${appPassword.replaceAll("'", "''")}'`,
    ],
    { env, stdio: 'pipe' },
  );
}

/**
 * pg_ctl drops administrator rights itself, so this works from an admin account too. Its output
 * must not be a pipe: the server inherits it and the pipe would never close.
 */
export function startPostgres({ dataDir, log }) {
  execFileSync(BIN.pgCtl, ['start', '-D', dataDir, '-l', log, '-w', '-t', '60'], {
    stdio: 'ignore',
  });
}

export function stopPostgres({ dataDir }) {
  if (!existsSync(join(dataDir, 'postmaster.pid'))) return;
  execFileSync(BIN.pgCtl, ['stop', '-D', dataDir, '-m', 'fast', '-w'], { stdio: 'ignore' });
}

export function postgresReady(port) {
  try {
    execFileSync(BIN.pgIsReady, ['-h', '127.0.0.1', '-p', String(port)], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

// ---- Redis (the BullMQ queue and rate limits; Valkey in Compose and production) ------------------

/** This build reads Cygwin-style paths, so it runs from its data folder with relative paths. */
export function startRedis({ dataDir, port, log, persist }) {
  mkdirSync(dataDir, { recursive: true });
  const args = [
    '--port',
    String(port),
    '--bind',
    '127.0.0.1',
    // BullMQ requires noeviction, otherwise jobs can be silently lost under memory pressure.
    '--maxmemory-policy',
    'noeviction',
    '--dir',
    './',
  ];
  args.push(...(persist ? ['--appendonly', 'yes'] : ['--appendonly', 'no', '--save', '']));
  return startDetached(BIN.redisServer, args, { cwd: dataDir, log });
}

export function redisReady(port) {
  try {
    const out = execFileSync(BIN.redisCli, ['-h', '127.0.0.1', '-p', String(port), 'ping'], {
      stdio: 'pipe',
    });
    return out.toString().trim() === 'PONG';
  } catch {
    return false;
  }
}

export function stopRedis(port) {
  try {
    execFileSync(BIN.redisCli, ['-h', '127.0.0.1', '-p', String(port), 'shutdown'], {
      stdio: 'pipe',
    });
  } catch {
    // Not running, or already shutting down.
  }
}

// ---- SeaweedFS (S3 storage) ---------------------------------------------------------------------

/**
 * `ports` names every listener explicitly: the defaults (8080, 8888, 9333 and their gRPC ports at
 * +10000) collide with common local services, and +10000 overflows for high ports.
 */
export function startSeaweedfs({ dataDir, ports, s3Config, allowedOrigin, log, volumeSizeMb }) {
  mkdirSync(dataDir, { recursive: true });
  return startDetached(
    BIN.weed,
    [
      'server',
      `-dir=${dataDir}`,
      '-ip=127.0.0.1',
      '-ip.bind=127.0.0.1',
      `-master.port=${String(ports.master)}`,
      `-master.port.grpc=${String(ports.masterGrpc)}`,
      `-volume.port=${String(ports.volume)}`,
      `-volume.port.grpc=${String(ports.volumeGrpc)}`,
      `-filer.port=${String(ports.filer)}`,
      `-filer.port.grpc=${String(ports.filerGrpc)}`,
      '-s3',
      `-s3.port=${String(ports.s3)}`,
      `-s3.port.grpc=${String(ports.s3Grpc)}`,
      '-s3.port.iceberg=0',
      '-s3.port.lance=0',
      `-s3.config=${s3Config}`,
      `-s3.allowedOrigins=${allowedOrigin}`,
      `-master.volumeSizeLimitMB=${String(volumeSizeMb)}`,
      // The default cap of 8 runs out fast: the master grows several volumes per bucket. Volume
      // files only take the space they use, so a high cap costs nothing.
      '-volume.max=100',
    ],
    // Go only returns memory to Windows lazily; a soft heap limit keeps the idle footprint small
    // as volumes accumulate. It's a target, not a cap, so a burst of uploads can still exceed it.
    { cwd: dataDir, log, env: { ...process.env, GOMEMLIMIT: '128MiB' } },
  );
}

/** Creates buckets through the filer shell. Repeating is harmless. */
export function createBuckets({ ports, buckets }) {
  for (const bucket of buckets) {
    let output = '';
    try {
      output = execFileSync(
        BIN.weed,
        [
          'shell',
          `-master=127.0.0.1:${String(ports.master)}`,
          `-filer=127.0.0.1:${String(ports.filer)}`,
        ],
        { input: `s3.bucket.create -name ${bucket}\n`, stdio: 'pipe' },
      ).toString();
    } catch (error) {
      output = String(error.stdout ?? '') + String(error.stderr ?? '');
    }
    if (!output.includes(`created bucket ${bucket}`) && !output.includes('already exists')) {
      throw new Error(`Could not create bucket ${bucket}: ${output}`);
    }
  }
}

// ---- Mailpit ------------------------------------------------------------------------------------

export function startMailpit({ smtpPort, uiPort, log, cwd }) {
  return startDetached(
    BIN.mailpit,
    ['--smtp', `127.0.0.1:${String(smtpPort)}`, '--listen', `127.0.0.1:${String(uiPort)}`],
    { cwd, log },
  );
}
