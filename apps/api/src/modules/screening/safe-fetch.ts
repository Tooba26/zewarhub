import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';

/**
 * Outbound requests to addresses that sellers supply. Every connection's IP is checked after DNS
 * resolution and before connecting, including on each redirect, so a hostname cannot point the
 * server at itself, its network or a cloud metadata service (server-side request forgery).
 */

const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 5000;
const MAX_BYTES = 256 * 1024;

export class BlockedAddressError extends Error {
  constructor(address: string) {
    super(`Refused to connect to a non-public address (${address})`);
  }
}

function ipv4Private(ip: string): boolean {
  const [a = 0, b = 0] = ip.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/** True for loopback, private, link-local, carrier-grade NAT, multicast and reserved ranges. */
export function isNonPublicAddress(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return ipv4Private(ip);
  if (version !== 6) return true;
  const lower = ip.toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (mapped?.[1]) return ipv4Private(mapped[1]);
  return (
    lower === '::' ||
    lower === '::1' ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('fe8') ||
    lower.startsWith('fe9') ||
    lower.startsWith('fea') ||
    lower.startsWith('feb') ||
    lower.startsWith('ff') ||
    lower.startsWith('64:ff9b') ||
    lower.startsWith('2001:db8')
  );
}

/** A DNS lookup that refuses non-public answers, used by the socket itself. */
function guardedLookup(
  hostname: string,
  options: object,
  callback: (
    error: NodeJS.ErrnoException | null,
    address: string | LookupAddress[],
    family?: number,
  ) => void,
) {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) {
      callback(error, '');
      return;
    }
    const list = addresses;
    const blocked = list.find((entry) => isNonPublicAddress(entry.address));
    if (blocked || list.length === 0) {
      callback(new BlockedAddressError(blocked?.address ?? hostname), '');
      return;
    }
    const wantsAll = (options as { all?: boolean }).all === true;
    if (wantsAll) callback(null, list);
    else callback(null, list[0]?.address ?? '', list[0]?.family);
  });
}

export interface SafeResponse {
  status: number;
  body: string;
  url: string;
}

/** GET over HTTPS only, with certificate checks, a small size limit and a short timeout. */
export async function safeGet(url: string, redirects = 0): Promise<SafeResponse> {
  const target = new URL(url);
  if (target.protocol !== 'https:') throw new Error('Only https:// is fetched');
  if (isIP(target.hostname) && isNonPublicAddress(target.hostname)) {
    throw new BlockedAddressError(target.hostname);
  }
  const response = await new Promise<{ status: number; location?: string; body: string }>(
    (resolve, reject) => {
      const req = httpsRequest(
        target,
        {
          method: 'GET',
          lookup: guardedLookup,
          timeout: TIMEOUT_MS,
          headers: { 'user-agent': 'ZewarHub-Verification/1.0', accept: '*/*' },
        },
        (res) => {
          let size = 0;
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > MAX_BYTES) {
              res.destroy();
              return;
            }
            chunks.push(chunk);
          });
          res.on('end', () => {
            resolve({
              status: res.statusCode ?? 0,
              ...(res.headers.location ? { location: res.headers.location } : {}),
              body: Buffer.concat(chunks).toString('utf8'),
            });
          });
          res.on('error', reject);
        },
      );
      req.on('timeout', () => req.destroy(new Error('Timed out')));
      req.on('error', reject);
      req.end();
    },
  );
  if (response.status >= 300 && response.status < 400 && response.location) {
    if (redirects >= MAX_REDIRECTS) throw new Error('Too many redirects');
    // Each hop is resolved and checked again.
    return safeGet(new URL(response.location, target).toString(), redirects + 1);
  }
  return { status: response.status, body: response.body, url: target.toString() };
}
