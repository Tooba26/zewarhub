/**
 * Field-encryption keys come as `version:base64key` pairs separated by commas, for example
 * `1:AAAA…,2:BBBB…`. The highest version encrypts new values; older versions stay listed until
 * every value they protect has been re-encrypted, which makes key rotation a matter of config.
 */
export function parseKeyRing(source: string): Map<number, Buffer> {
  const ring = new Map<number, Buffer>();
  for (const entry of source.split(',')) {
    const match = /^\s*(\d{1,4}):([A-Za-z0-9+/=]+)\s*$/.exec(entry);
    if (!match?.[1] || !match[2]) throw new Error('each key must be version:base64');
    const version = Number(match[1]);
    const key = Buffer.from(match[2], 'base64');
    if (version < 1) throw new Error('key versions start at 1');
    if (key.length !== 32) throw new Error('each key must be 32 bytes (AES-256)');
    if (ring.has(version)) throw new Error('key versions must be unique');
    ring.set(version, key);
  }
  return ring;
}

export function parseSecretKey(source: string, minBytes = 32): Buffer {
  const key = Buffer.from(source, 'base64');
  if (key.length < minBytes) throw new Error(`must be at least ${String(minBytes)} bytes, base64`);
  return key;
}
