import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.js';

const valid = {
  DATABASE_URL: 'postgresql://zewar_app:secret@localhost:5432/zewarhub',
  VALKEY_URL: 'redis://localhost:6379',
  BETTER_AUTH_SECRET: 'test_only_secret_that_is_long_enough_123',
  WEB_ORIGIN: 'http://localhost:3000',
  SMTP_URL: 'smtp://localhost:1025',
  S3_ENDPOINT: 'http://localhost:8333',
  S3_ACCESS_KEY_ID: 'key',
  S3_SECRET_ACCESS_KEY: 'secret',
  S3_BUCKET_PRIVATE: 'private',
  S3_BUCKET_QUARANTINE: 'quarantine',
  S3_BUCKET_PUBLIC: 'public',
  FIELD_ENCRYPTION_KEYS: '1:' + Buffer.alloc(32, 1).toString('base64'),
  BLIND_INDEX_KEY: Buffer.alloc(32, 2).toString('base64'),
};

const devKey = Buffer.from('dev_only_field_key_32_bytes_long').toString('base64');

describe('parseEnv', () => {
  it('applies defaults', () => {
    const env = parseEnv(valid);
    expect(env.API_PORT).toBe(4000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.TRUST_PROXY_HOPS).toBe(0);
  });

  it('uses the mock AI provider by default, and needs a key for Claude', () => {
    expect(parseEnv(valid).AI_PROVIDER).toBe('mock');
    expect(parseEnv(valid).AI_MODEL).toBe('claude-opus-5-5');
    expect(() => parseEnv({ ...valid, AI_PROVIDER: 'anthropic' })).toThrow(/ANTHROPIC_API_KEY/);
    // Compose passes an empty value when no key is set.
    expect(() => parseEnv({ ...valid, AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: '' })).toThrow(
      /ANTHROPIC_API_KEY/,
    );
    expect(parseEnv({ ...valid, ANTHROPIC_API_KEY: '' }).ANTHROPIC_API_KEY).toBeUndefined();
    expect(
      parseEnv({ ...valid, AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'sk-test' }).AI_PROVIDER,
    ).toBe('anthropic');
  });

  it('coerces numeric values', () => {
    expect(parseEnv({ ...valid, API_PORT: '4100' }).API_PORT).toBe(4100);
  });

  it('names the missing variable', () => {
    expect(() => parseEnv({ VALKEY_URL: valid.VALKEY_URL })).toThrow(/DATABASE_URL/);
  });

  it('rejects a non-postgres database URL', () => {
    expect(() => parseEnv({ ...valid, DATABASE_URL: 'mysql://localhost/x' })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('does not reveal values in the error message', () => {
    const secret = 'mysql://user:hunter2@localhost/x';
    expect(() => parseEnv({ ...valid, DATABASE_URL: secret })).not.toThrow(/hunter2/);
  });

  it('refuses development placeholders in production', () => {
    expect(() =>
      parseEnv({
        ...valid,
        BETTER_AUTH_SECRET: 'a_real_secret_that_is_long_enough_for_production',
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://zewar_app:dev_only_pw@db:5432/zewarhub',
      }),
    ).toThrow(/development placeholder/);
  });

  it('allows development placeholders outside production', () => {
    expect(() =>
      parseEnv({
        ...valid,
        DATABASE_URL: 'postgresql://zewar_app:dev_only_pw@db:5432/zewarhub',
      }),
    ).not.toThrow();
  });

  it('refuses a placeholder auth secret in production', () => {
    expect(() =>
      parseEnv({
        ...valid,
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://app:real@db:5432/zewarhub',
        BETTER_AUTH_SECRET: 'dev_only_secret_that_is_long_enough_12345',
      }),
    ).toThrow(/BETTER_AUTH_SECRET/);
  });

  it('refuses to turn off auth rate limits in production', () => {
    expect(() =>
      parseEnv({
        ...valid,
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://app:real@db:5432/zewarhub',
        BETTER_AUTH_SECRET: 'a_real_secret_that_is_long_enough_for_production',
        SMS_PROVIDER: 'none',
        PASSWORD_BREACH_CHECK: 'hibp',
        MALWARE_SCANNER: 'clamd',
        CAPTCHA_PROVIDER: 'turnstile',
        TURNSTILE_SECRET_KEY: 'real',
        AI_PROVIDER: 'none',
        AUTH_RATE_LIMIT: 'off',
      }),
    ).toThrow(/AUTH_RATE_LIMIT/);
  });

  it('refuses the development SMS mailbox and weak password checks in production', () => {
    const production = {
      ...valid,
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://app:real@db:5432/zewarhub',
      BETTER_AUTH_SECRET: 'a_real_secret_that_is_long_enough_for_production',
    };
    expect(() => parseEnv({ ...production, PASSWORD_BREACH_CHECK: 'hibp' })).toThrow(
      /SMS_PROVIDER/,
    );
    expect(() =>
      parseEnv({ ...production, SMS_PROVIDER: 'none', MALWARE_SCANNER: 'clamd' }),
    ).toThrow(/PASSWORD_BREACH_CHECK/);
    expect(() =>
      parseEnv({
        ...production,
        SMS_PROVIDER: 'none',
        PASSWORD_BREACH_CHECK: 'hibp',
        MALWARE_SCANNER: 'clamd',
        CAPTCHA_PROVIDER: 'turnstile',
        TURNSTILE_SECRET_KEY: 'real',
        AI_PROVIDER: 'none',
      }),
    ).not.toThrow();
    expect(() =>
      parseEnv({ ...production, SMS_PROVIDER: 'none', PASSWORD_BREACH_CHECK: 'hibp' }),
    ).toThrow(/MALWARE_SCANNER/);
  });

  it('checks the encryption key ring', () => {
    expect(() => parseEnv({ ...valid, FIELD_ENCRYPTION_KEYS: '1:c2hvcnQ=' })).toThrow(
      /FIELD_ENCRYPTION_KEYS/,
    );
    expect(() => parseEnv({ ...valid, FIELD_ENCRYPTION_KEYS: 'not-a-ring' })).toThrow(
      /FIELD_ENCRYPTION_KEYS/,
    );
    expect(() => parseEnv({ ...valid, BLIND_INDEX_KEY: 'c2hvcnQ=' })).toThrow(/BLIND_INDEX_KEY/);
  });

  it('refuses placeholder encryption keys in production', () => {
    const production = {
      ...valid,
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://app:real@db:5432/zewarhub',
      BETTER_AUTH_SECRET: 'a_real_secret_that_is_long_enough_for_production',
      SMS_PROVIDER: 'none',
      PASSWORD_BREACH_CHECK: 'hibp',
      MALWARE_SCANNER: 'clamd',
      CAPTCHA_PROVIDER: 'turnstile',
      TURNSTILE_SECRET_KEY: 'real',
      AI_PROVIDER: 'none',
    };
    expect(() => parseEnv(production)).not.toThrow();
    expect(() => parseEnv({ ...production, FIELD_ENCRYPTION_KEYS: '1:' + devKey })).toThrow(
      /FIELD_ENCRYPTION_KEYS/,
    );
  });

  it('refuses the mock AI provider in production', () => {
    const production = {
      ...valid,
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://app:real@db:5432/zewarhub',
      BETTER_AUTH_SECRET: 'a_real_secret_that_is_long_enough_for_production',
      SMS_PROVIDER: 'none',
      PASSWORD_BREACH_CHECK: 'hibp',
      MALWARE_SCANNER: 'clamd',
      CAPTCHA_PROVIDER: 'turnstile',
      TURNSTILE_SECRET_KEY: 'real',
    };
    expect(() => parseEnv({ ...production, AI_PROVIDER: 'mock' })).toThrow(/AI_PROVIDER/);
    expect(() => parseEnv({ ...production, AI_PROVIDER: 'none' })).not.toThrow();
    expect(() =>
      parseEnv({ ...production, AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'sk-real' }),
    ).not.toThrow();
  });
});

describe('screening and report settings', () => {
  const production = {
    ...valid,
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://app:real@db:5432/zewarhub',
    BETTER_AUTH_SECRET: 'a_real_secret_that_is_long_enough_for_production',
    SMS_PROVIDER: 'none',
    PASSWORD_BREACH_CHECK: 'hibp',
    MALWARE_SCANNER: 'clamd',
    CAPTCHA_PROVIDER: 'turnstile',
    TURNSTILE_SECRET_KEY: 'real',
    AI_PROVIDER: 'none',
  };

  it('refuses fixture website checks and the mock CAPTCHA in production', () => {
    expect(() => parseEnv(production)).not.toThrow();
    expect(() => parseEnv({ ...production, WEBSITE_CHECKS: 'fixtures' })).toThrow(/WEBSITE_CHECKS/);
    expect(() => parseEnv({ ...production, CAPTCHA_PROVIDER: 'mock' })).toThrow(/CAPTCHA_PROVIDER/);
    const withoutKey = { ...production, TURNSTILE_SECRET_KEY: undefined };
    expect(() => parseEnv(withoutKey)).toThrow(/CAPTCHA_PROVIDER/);
  });
});
