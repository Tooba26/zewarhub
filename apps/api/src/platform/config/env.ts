import { z } from 'zod';
import { parseKeyRing, parseSecretKey } from '../crypto/keys.js';

/** Marks example values in `.env.example`. Production refuses to start with any of them. */
export const DEV_SECRET_MARKER = 'dev_only';

const postgresUrl = z
  .url()
  .refine((value) => /^postgres(ql)?:\/\//.test(value), 'must be a postgres:// URL');

const valkeyUrl = z.url().refine((value) => /^rediss?:\/\//.test(value), {
  message: 'must be a redis:// or rediss:// URL',
});

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    WORKER_HEALTH_PORT: z.coerce.number().int().min(0).max(65535).default(4001),
    /** Number of reverse proxies in front of the API. Client IPs for rate limits depend on it. */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
    DATABASE_URL: postgresUrl,
    VALKEY_URL: valkeyUrl,
    OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().min(50).default(1000),
    OUTBOX_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(100),
    RELEASE: z.string().min(1).default('dev'),
    /** Signs sessions and encrypts two-factor secrets. At least 32 random characters. */
    BETTER_AUTH_SECRET: z.string().min(32),
    /** The browser-facing origin. Only requests from here may change state, and email links point here. */
    WEB_ORIGIN: z.url(),
    /** Any SMTP server: Mailpit locally, a mail provider in production. */
    SMTP_URL: z.url().refine((value) => /^smtps?:\/\//.test(value), 'must be smtp:// or smtps://'),
    EMAIL_FROM: z.string().min(3).default('ZewarHub <no-reply@zewarhub.local>'),
    /** Where text messages go. `dev-mailbox` shows them in Mailpit and is refused in production. */
    SMS_PROVIDER: z.enum(['dev-mailbox', 'none']).default('dev-mailbox'),
    /** `hibp` checks the Have I Been Pwned range API. Production requires it. */
    PASSWORD_BREACH_CHECK: z.enum(['hibp', 'local', 'off']).default('local'),
    /** S3-compatible storage. Any provider works: SeaweedFS locally. */
    S3_ENDPOINT: z.url(),
    /** The address browsers use for uploads and downloads, if different from the API's. */
    S3_PUBLIC_ENDPOINT: z.url().optional(),
    S3_REGION: z.string().min(1).default('us-east-1'),
    S3_ACCESS_KEY_ID: z.string().min(1),
    S3_SECRET_ACCESS_KEY: z.string().min(1),
    S3_FORCE_PATH_STYLE: z.enum(['true', 'false']).default('true'),
    S3_BUCKET_PRIVATE: z.string().min(3),
    S3_BUCKET_QUARANTINE: z.string().min(3),
    S3_BUCKET_PUBLIC: z.string().min(3),
    /** `clamd` scans with ClamAV. `eicar-only` recognises only the EICAR test file: development only. */
    MALWARE_SCANNER: z.enum(['clamd', 'eicar-only']).default('eicar-only'),
    /** An ML service that scores photos for AI generation. Metadata checks always run. */
    AI_MEDIA_DETECTOR: z.enum(['none', 'mock']).default('none'),
    FFMPEG_PATH: z.string().min(1).default('ffmpeg'),
    FFPROBE_PATH: z.string().min(1).default('ffprobe'),
    CLAMD_HOST: z.string().default('localhost'),
    CLAMD_PORT: z.coerce.number().int().min(1).max(65535).default(3310),
    /** How long a document download link works. */
    DOCUMENT_LINK_SECONDS: z.coerce.number().int().min(1).max(300).default(60),
    /**
     * Where AI text comes from. `mock` is deterministic and refused in production; `none` turns AI
     * features off; `anthropic` calls Claude with ANTHROPIC_API_KEY.
     */
    AI_PROVIDER: z.enum(['mock', 'anthropic', 'none']).default('mock'),
    // Compose passes an empty value when no key is set; that means none.
    ANTHROPIC_API_KEY: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.string().min(1).optional(),
    ),
    AI_MODEL: z.string().min(1).default('claude-opus-5-5'),
    AI_EFFORT: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).default('medium'),
    /** Questions, summaries and suggestions a store may ask for per day. */
    AI_DAILY_REQUESTS: z.coerce.number().int().min(0).max(10_000).default(40),
    /**
     * Outfit matches all customers together may start in a day: the ceiling on that day's model
     * bill, at about $0.08 a match. Zero turns outfit matching off.
     */
    OUTFIT_DAILY_LIMIT: z.coerce.number().int().min(0).max(100_000).default(500),
    /** How long a finished report export can be downloaded before it is deleted. */
    REPORT_EXPORT_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(72),
    /**
     * Encrypts CNIC, NTN and similar fields: `version:base64` pairs of 32-byte keys. The highest
     * version encrypts; older ones only decrypt. See docs/deployment.md for rotation.
     */
    FIELD_ENCRYPTION_KEYS: z.string().superRefine((value, ctx) => {
      try {
        parseKeyRing(value);
      } catch (error) {
        ctx.addIssue({ code: 'custom', message: (error as Error).message });
      }
    }),
    /** Keys the blind indexes that match duplicates without decrypting. Base64, 32 bytes or more. */
    BLIND_INDEX_KEY: z.string().superRefine((value, ctx) => {
      try {
        parseSecretKey(value);
      } catch (error) {
        ctx.addIssue({ code: 'custom', message: (error as Error).message });
      }
    }),
    /** `live` checks sellers' websites over the internet; `fixtures` answers from rules (development only). */
    WEBSITE_CHECKS: z.enum(['live', 'fixtures']).default('live'),
    /** `turnstile` protects the public report form with Cloudflare Turnstile; `mock` is for development. */
    CAPTCHA_PROVIDER: z.enum(['mock', 'turnstile']).default('mock'),
    TURNSTILE_SECRET_KEY: z.string().min(1).optional(),
    /** Off only in tests that need many sign-ins. Never off in production. */
    AUTH_RATE_LIMIT: z.enum(['on', 'off']).default('on'),
  })
  .superRefine((env, ctx) => {
    // Checked everywhere: a Claude provider without a key would fail on the first question.
    if (env.AI_PROVIDER === 'anthropic' && !env.ANTHROPIC_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['ANTHROPIC_API_KEY'],
        message: 'is required when AI_PROVIDER is anthropic',
      });
    }
    if (env.NODE_ENV !== 'production') return;
    if (env.AI_PROVIDER === 'mock') {
      ctx.addIssue({
        code: 'custom',
        path: ['AI_PROVIDER'],
        message: 'mock is for development and tests only; use anthropic, or none to turn AI off',
      });
    }
    if (env.MALWARE_SCANNER !== 'clamd') {
      ctx.addIssue({
        code: 'custom',
        path: ['MALWARE_SCANNER'],
        message: 'must be clamd in production',
      });
    }
    if (env.S3_SECRET_ACCESS_KEY.includes(DEV_SECRET_MARKER)) {
      ctx.addIssue({
        code: 'custom',
        path: ['S3_SECRET_ACCESS_KEY'],
        message: 'contains a development placeholder, which is not allowed in production',
      });
    }
    if (env.AI_MEDIA_DETECTOR === 'mock') {
      ctx.addIssue({
        code: 'custom',
        path: ['AI_MEDIA_DETECTOR'],
        message: 'mock is for development and tests only',
      });
    }
    if (env.SMS_PROVIDER === 'dev-mailbox') {
      ctx.addIssue({
        code: 'custom',
        path: ['SMS_PROVIDER'],
        message: 'dev-mailbox is for development only',
      });
    }
    if (env.PASSWORD_BREACH_CHECK !== 'hibp') {
      ctx.addIssue({
        code: 'custom',
        path: ['PASSWORD_BREACH_CHECK'],
        message: 'must be hibp in production',
      });
    }
    if (env.WEBSITE_CHECKS !== 'live') {
      ctx.addIssue({
        code: 'custom',
        path: ['WEBSITE_CHECKS'],
        message: 'must be live in production',
      });
    }
    if (env.CAPTCHA_PROVIDER !== 'turnstile' || !env.TURNSTILE_SECRET_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['CAPTCHA_PROVIDER'],
        message: 'must be turnstile, with TURNSTILE_SECRET_KEY, in production',
      });
    }
    if (env.AUTH_RATE_LIMIT === 'off') {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_RATE_LIMIT'],
        message: 'must be on in production',
      });
    }
    // Keys are base64, so the placeholder marker is looked for in the decoded bytes.
    const decoded = [
      ...[...safeRing(env.FIELD_ENCRYPTION_KEYS).values()],
      Buffer.from(env.BLIND_INDEX_KEY, 'base64'),
    ];
    if (decoded.some((key) => key.toString('latin1').includes(DEV_SECRET_MARKER))) {
      ctx.addIssue({
        code: 'custom',
        path: ['FIELD_ENCRYPTION_KEYS'],
        message:
          'an encryption key is a development placeholder, which is not allowed in production',
      });
    }
    for (const key of ['DATABASE_URL', 'VALKEY_URL', 'BETTER_AUTH_SECRET'] as const) {
      if (env[key].includes(DEV_SECRET_MARKER)) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'contains a development placeholder, which is not allowed in production',
        });
      }
    }
  });

function safeRing(source: string): Map<number, Buffer> {
  try {
    return parseKeyRing(source);
  } catch {
    return new Map();
  }
}

export type Env = z.infer<typeof envSchema>;

/** Validates configuration at start-up. Error text names variables, never their values. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;
  const problems = result.error.issues
    .map((issue) => `  ${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('\n');
  throw new Error(`Invalid environment configuration:\n${problems}`);
}
