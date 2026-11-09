import { describe, expect, it } from 'vitest';
import type { Env } from '../config/env.js';
import { FieldCrypto } from './field-crypto.js';

const key = (fill: number) => Buffer.alloc(32, fill).toString('base64');
const crypto = (keys: string) =>
  new FieldCrypto({ FIELD_ENCRYPTION_KEYS: keys, BLIND_INDEX_KEY: key(9) } as Env);

describe('FieldCrypto', () => {
  it('round-trips a value and never stores it in the clear', () => {
    const fc = crypto(`1:${key(1)}`);
    const sealed = fc.seal('3520212345671', 'store-a:CNIC');
    expect(Buffer.from(sealed.ciphertext).toString('utf8')).not.toContain('3520212345671');
    expect(fc.open(sealed, 'store-a:CNIC')).toBe('3520212345671');
  });

  it('uses a fresh IV each time', () => {
    const fc = crypto(`1:${key(1)}`);
    const a = fc.seal('same', 'ctx');
    const b = fc.seal('same', 'ctx');
    expect(Buffer.from(a.iv).equals(Buffer.from(b.iv))).toBe(false);
    expect(Buffer.from(a.ciphertext).equals(Buffer.from(b.ciphertext))).toBe(false);
  });

  it('refuses a ciphertext moved to another store or field', () => {
    const fc = crypto(`1:${key(1)}`);
    const sealed = fc.seal('3520212345671', 'store-a:CNIC');
    expect(() => fc.open(sealed, 'store-b:CNIC')).toThrow();
    expect(() => fc.open(sealed, 'store-a:NTN')).toThrow();
  });

  it('refuses a tampered ciphertext', () => {
    const fc = crypto(`1:${key(1)}`);
    const sealed = fc.seal('3520212345671', 'ctx');
    sealed.ciphertext[0] = (sealed.ciphertext[0] ?? 0) ^ 1;
    expect(() => fc.open(sealed, 'ctx')).toThrow();
  });

  it('encrypts with the newest key and still opens values sealed with older ones', () => {
    const old = crypto(`1:${key(1)}`);
    const sealed = old.seal('1234567', 'ctx');
    const rotated = crypto(`1:${key(1)},2:${key(2)}`);
    expect(rotated.currentVersion).toBe(2);
    expect(rotated.seal('x', 'ctx').keyVersion).toBe(2);
    expect(rotated.open(sealed, 'ctx')).toBe('1234567');
  });

  it('matches equal values by blind index, separately per kind', () => {
    const fc = crypto(`1:${key(1)}`);
    expect(fc.blindIndex('CNIC', '3520212345671')).toBe(fc.blindIndex('CNIC', '3520212345671'));
    expect(fc.blindIndex('CNIC', '3520212345671')).not.toBe(fc.blindIndex('NTN', '3520212345671'));
    expect(fc.blindIndex('CNIC', '3520212345671')).not.toContain('3520212345671');
  });
});
