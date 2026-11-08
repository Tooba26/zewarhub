import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { HibpChecker, LocalListChecker } from './breached-passwords.js';

const sha1 = (value: string) => createHash('sha1').update(value).digest('hex').toUpperCase();

function fakeFetch(body: string, seen: string[] = [], ok = true): typeof fetch {
  return ((url: string) => {
    seen.push(url);
    return Promise.resolve(new Response(body, { status: ok ? 200 : 503 }));
  }) as unknown as typeof fetch;
}

describe('breached-password checks', () => {
  it('sends only the first five characters of the hash', async () => {
    const seen: string[] = [];
    await new HibpChecker(fakeFetch('', seen)).isBreached('a perfectly ordinary phrase');
    const hash = sha1('a perfectly ordinary phrase');
    expect(seen).toEqual([`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`]);
  });

  it('flags a password whose hash suffix is in the range, and ignores padding entries', async () => {
    const hash = sha1('summer2026summer');
    const body = `0000000000000000000000000000000000A:0\r\n${hash.slice(5)}:42\r\n`;
    expect(await new HibpChecker(fakeFetch(body)).isBreached('summer2026summer')).toBe(true);
    const padding = `${hash.slice(5)}:0\r\n`;
    expect(await new HibpChecker(fakeFetch(padding)).isBreached('summer2026summer')).toBe(false);
  });

  it('allows the password when the service is down, rather than blocking every sign-up', async () => {
    expect(await new HibpChecker(fakeFetch('', [], false)).isBreached('anything at all')).toBe(
      false,
    );
  });

  it('knows common passwords locally, without any network call', async () => {
    const checker = new LocalListChecker();
    expect(await checker.isBreached('Password1234')).toBe(true);
    expect(await checker.isBreached('a quiet gold bangle 42')).toBe(false);
  });
});
