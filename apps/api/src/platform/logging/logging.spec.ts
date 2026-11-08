import { Writable } from 'node:stream';
import { pino } from 'pino';
import { describe, expect, it } from 'vitest';
import { LOG_REDACT_PATHS, resolveRequestId } from './logging.module.js';

function capture() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      lines.push(chunk.toString());
      done();
    },
  });
  const logger = pino({ redact: { paths: LOG_REDACT_PATHS, censor: '[redacted]' } }, stream);
  return { logger, output: () => lines.join('') };
}

describe('log redaction', () => {
  it('never writes cookies, authorization headers or session cookies being set', () => {
    const { logger, output } = capture();
    logger.info({
      req: {
        headers: { cookie: 'zewar.session_token=abc123secret', authorization: 'Bearer xyz789' },
      },
      res: { headers: { 'set-cookie': 'zewar.session_token=def456secret' } },
    });
    const text = output();
    expect(text).not.toContain('abc123secret');
    expect(text).not.toContain('xyz789');
    expect(text).not.toContain('def456secret');
    expect(text).toContain('[redacted]');
  });

  it('never writes passwords, one-time codes or two-factor secrets', () => {
    const { logger, output } = capture();
    logger.info({
      body: {
        password: 'hunter2hunter2',
        newPassword: 'n3w-passw0rd!',
        currentPassword: 'old-passw0rd!',
        code: '123456',
        backupCodes: ['AAAA-BBBB'],
        totpURI: 'otpauth://totp/x?secret=JBSWY3DP',
        token: 'reset-token-value',
      },
    });
    const text = output();
    for (const secret of [
      'hunter2hunter2',
      'n3w-passw0rd!',
      'old-passw0rd!',
      '123456',
      'AAAA-BBBB',
      'JBSWY3DP',
      'reset-token-value',
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it('accepts only well-formed request IDs from callers', () => {
    expect(resolveRequestId('abc12345-good')).toBe('abc12345-good');
    expect(resolveRequestId('bad\nid injected')).not.toContain('\n');
  });
});
