import { createHash } from 'node:crypto';
import { Logger } from '@nestjs/common';

export interface BreachedPasswordChecker {
  isBreached(password: string): Promise<boolean>;
}

const sha1 = (value: string) => createHash('sha1').update(value).digest('hex').toUpperCase();

/**
 * Have I Been Pwned's range API. Only the first five characters of the password's SHA-1 hash leave
 * the server, so the service never learns the password. It needs no API key.
 *
 * If the service cannot be reached, the password is allowed and a warning is logged. Refusing every
 * sign-up during an outage would be worse, and length rules and rate limits still apply.
 */
export class HibpChecker implements BreachedPasswordChecker {
  private readonly logger = new Logger('BreachedPasswords');

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  async isBreached(password: string): Promise<boolean> {
    const hash = sha1(password);
    const prefix = hash.slice(0, 5);
    const suffix = hash.slice(5);
    try {
      const response = await this.fetchImpl(`https://api.pwnedpasswords.com/range/${prefix}`, {
        headers: { 'add-padding': 'true', 'user-agent': 'ZewarHub' },
        signal: AbortSignal.timeout(3000),
      });
      if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
      const body = await response.text();
      return body.split('\n').some((line) => {
        const [candidate, count] = line.trim().split(':');
        return candidate === suffix && Number(count) > 0;
      });
    } catch (error) {
      this.logger.warn({ err: error }, 'Breached-password check unavailable; password allowed');
      return false;
    }
  }
}

/**
 * Development and test stand-in, which makes no network calls. It knows a handful of passwords
 * that are long enough to pass the length rule but appear in every breach list.
 */
export class LocalListChecker implements BreachedPasswordChecker {
  private static readonly KNOWN = new Set(
    [
      'password1234',
      'password12345',
      '123456789012',
      'qwertyuiop12',
      'iloveyou1234',
      'pakistan1234',
      'pakistan123456',
      'zewarhub1234',
      'aaaaaaaaaaaa',
      'qwerty123456',
    ].map(sha1),
  );

  isBreached(password: string): Promise<boolean> {
    return Promise.resolve(LocalListChecker.KNOWN.has(sha1(password.toLowerCase())));
  }
}

export class DisabledChecker implements BreachedPasswordChecker {
  isBreached(): Promise<boolean> {
    return Promise.resolve(false);
  }
}
