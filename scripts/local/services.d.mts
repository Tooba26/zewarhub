/** Types for services.mjs, which the API's integration tests import. */
export const REPO_ROOT: string;
export const LOCAL_DIR: string;
export const BIN: Record<
  | 'pgCtl'
  | 'initdb'
  | 'psql'
  | 'pgIsReady'
  | 'pgDump'
  | 'redisServer'
  | 'redisCli'
  | 'weed'
  | 'mailpit'
  | 'ffmpeg'
  | 'ffprobe',
  string
>;
export const FFMPEG_DIR: string;
export function withFfmpeg(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv;

export interface WeedPorts {
  master: number;
  masterGrpc: number;
  volume: number;
  volumeGrpc: number;
  filer: number;
  filerGrpc: number;
  s3: number;
  s3Grpc: number;
}

export function installed(): boolean;
export function install(log?: (line: string) => void): Promise<void>;
export function freePorts(count: number): Promise<number[]>;
export function portInUse(port: number): Promise<boolean>;
export function startDetached(
  exe: string,
  args: string[],
  options: { cwd: string; log: string; env?: NodeJS.ProcessEnv },
): number;
export function killTree(pid: number): void;
export function alive(pid: number): boolean;
export function waitFor(
  what: string,
  check: () => boolean | Promise<boolean>,
  timeoutMs?: number,
): Promise<void>;
export function httpOk(url: string): Promise<boolean>;
export function initPostgres(options: {
  dataDir: string;
  port: number;
  owner: string;
  ownerPassword: string;
  database: string;
  appPassword: string;
}): void;
export function startPostgres(options: { dataDir: string; log: string }): void;
export function stopPostgres(options: { dataDir: string }): void;
export function postgresReady(port: number): boolean;
export function startRedis(options: {
  dataDir: string;
  port: number;
  log: string;
  persist: boolean;
}): number;
export function redisReady(port: number): boolean;
export function stopRedis(port: number): void;
export function startSeaweedfs(options: {
  dataDir: string;
  ports: WeedPorts;
  s3Config: string;
  allowedOrigin: string;
  log: string;
  volumeSizeMb: number;
}): number;
export function createBuckets(options: {
  ports: Pick<WeedPorts, 'master' | 'filer'>;
  buckets: string[];
}): void;
export function startMailpit(options: {
  smtpPort: number;
  uiPort: number;
  log: string;
  cwd: string;
}): number;
