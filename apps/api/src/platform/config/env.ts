import { z } from 'zod';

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
    WORKER_HEALTH_PORT: z.coerce.number().int().min(1).max(65535).default(4001),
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
    /** Off only in tests that need many sign-ins. Never off in production. */
    AUTH_RATE_LIMIT: z.enum(['on', 'off']).default('on'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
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
    if (env.AUTH_RATE_LIMIT === 'off') {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_RATE_LIMIT'],
        message: 'must be on in production',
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
