import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { parseKeyRing, parseSecretKey } from './keys.js';

export interface SealedValue {
  ciphertext: Uint8Array<ArrayBuffer>;
  iv: Uint8Array<ArrayBuffer>;
  authTag: Uint8Array<ArrayBuffer>;
  keyVersion: number;
}

const bytes = (buffer: Buffer): Uint8Array<ArrayBuffer> => {
  const copy = new Uint8Array(new ArrayBuffer(buffer.length));
  copy.set(buffer);
  return copy;
};

/**
 * AES-256-GCM for identity and tax numbers. Each value is bound to its store and field through the
 * additional authenticated data, so a ciphertext copied into another row fails to decrypt. Blind
 * indexes are keyed HMACs of the normalised value: equal numbers match, but the index alone cannot
 * be reversed without the key.
 */
@Injectable()
export class FieldCrypto {
  private readonly ring: Map<number, Buffer>;
  private readonly current: number;
  private readonly indexKey: Buffer;

  constructor(@InjectEnv() env: Env) {
    this.ring = parseKeyRing(env.FIELD_ENCRYPTION_KEYS);
    this.current = Math.max(...this.ring.keys());
    this.indexKey = parseSecretKey(env.BLIND_INDEX_KEY);
  }

  get currentVersion(): number {
    return this.current;
  }

  seal(plaintext: string, context: string): SealedValue {
    const key = this.ring.get(this.current);
    if (!key) throw new Error('No current encryption key');
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(context, 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return {
      ciphertext: bytes(ciphertext),
      iv: bytes(iv),
      authTag: bytes(cipher.getAuthTag()),
      keyVersion: this.current,
    };
  }

  open(sealed: SealedValue, context: string): string {
    const key = this.ring.get(sealed.keyVersion);
    if (!key)
      throw new Error(`Encryption key version ${String(sealed.keyVersion)} is not configured`);
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(sealed.iv));
    decipher.setAAD(Buffer.from(context, 'utf8'));
    decipher.setAuthTag(Buffer.from(sealed.authTag));
    return Buffer.concat([
      decipher.update(Buffer.from(sealed.ciphertext)),
      decipher.final(),
    ]).toString('utf8');
  }

  /** The same value gives the same index for one field kind, and different kinds never collide. */
  blindIndex(kind: string, normalised: string): string {
    return createHmac('sha256', this.indexKey).update(`${kind}\u0000${normalised}`).digest('hex');
  }
}
