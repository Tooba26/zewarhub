import { hash, verify } from '@node-rs/argon2';
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { openAPI, phoneNumber, twoFactor } from 'better-auth/plugins';
import type { BreachedPasswordChecker } from './breached-passwords.js';
import { PAKISTAN_MOBILE, type SmsSender } from './sms.js';
import type { Redis } from 'ioredis';
import type { PrismaClient } from '../../generated/prisma/client.js';
import type { AuditService } from '../audit/audit.service.js';
import type { Env } from '../config/env.js';
import type { OutboxService } from '../outbox/outbox.service.js';
import { consumeRateLimit, valkeyRateLimitStorage } from './rate-limit-storage.js';

export const AUTH_BASE_PATH = '/v1/auth';

const LOCALES = new Set(['en', 'ur']);
const localeOf = (user: unknown) =>
  (user as { locale?: unknown }).locale === 'ur' ? ('ur' as const) : ('en' as const);

/**
 * Set by the API from Express's `req.ip`, which honours `TRUST_PROXY_HOPS`. Any copy sent by the
 * client is overwritten first, so this header cannot be spoofed to dodge rate limits.
 */
export const CLIENT_IP_HEADER = 'x-zewar-client-ip';

// OWASP's recommended argon2id settings: 19 MiB memory, 2 passes, 1 lane.
const ARGON2 = { memoryCost: 19_456, timeCost: 2, parallelism: 1, algorithm: 2 } as const;

/** Sign-in attempts per email address, whatever IP they come from. */
const PER_ACCOUNT_SIGN_IN = { window: 15 * 60, max: 10 };

/** Auth endpoints whose outcome belongs in the audit trail. */
const AUDITED = new Map([
  ['/sign-up/email', 'auth.sign_up'],
  ['/sign-in/email', 'auth.sign_in'],
  ['/sign-out', 'auth.sign_out'],
  ['/verify-email', 'auth.email_verified'],
  ['/request-password-reset', 'auth.password_reset_requested'],
  ['/reset-password', 'auth.password_reset'],
  ['/change-password', 'auth.password_changed'],
  ['/two-factor/enable', 'auth.two_factor_enrolment_started'],
  ['/two-factor/verify-totp', 'auth.two_factor_verified'],
  ['/two-factor/verify-backup-code', 'auth.two_factor_backup_code_used'],
  ['/two-factor/disable', 'auth.two_factor_disabled'],
  ['/revoke-sessions', 'auth.sessions_revoked'],
  ['/revoke-other-sessions', 'auth.other_sessions_revoked'],
  ['/phone-number/verify', 'auth.phone_verified'],
]);

export interface AuthDependencies {
  env: Env;
  prisma: PrismaClient;
  valkey: Redis;
  audit: AuditService;
  outbox: OutboxService;
  sms: SmsSender;
  breachedPasswords: BreachedPasswordChecker;
}

/** Where a new password arrives, by endpoint. */
const NEW_PASSWORD_FIELD = new Map([
  ['/sign-up/email', 'password'],
  ['/reset-password', 'newPassword'],
  ['/change-password', 'newPassword'],
]);

/** Links in emails open web pages, which then call the API. The token is passed along. */
/**
 * Customers and sellers sign in on separate pages. The web app names the page to come back to as
 * Better Auth's `callbackURL` (sign-up) or `redirectTo` (password reset), which Better Auth passes
 * on inside `url`. Only the portal is taken from it, never a whole address, so an emailed link can
 * point nowhere but our own pages.
 */
export function portalOf(url: string | undefined): 'seller' | 'customer' {
  if (!url) return 'customer';
  try {
    const callback = new URL(url, 'http://callback.invalid').searchParams.get('callbackURL') ?? '';
    return /\/sell\/|[?&]portal=seller(?:&|$)/.test(callback) ? 'seller' : 'customer';
  } catch {
    return 'customer';
  }
}

function webLink(env: Env, page: string, token: string, portal: 'seller' | 'customer'): string {
  const url = new URL(page, env.WEB_ORIGIN);
  url.searchParams.set('token', token);
  if (portal === 'seller') url.searchParams.set('portal', 'seller');
  return url.toString();
}

export function createAuth({
  env,
  prisma,
  valkey,
  audit,
  outbox,
  sms,
  breachedPasswords,
}: AuthDependencies) {
  const auth = betterAuth({
    appName: 'ZewarHub',
    secret: env.BETTER_AUTH_SECRET,
    // The browser reaches the API through the web app's `/api` proxy, but the API itself serves
    // `/v1/auth`. Origin checks use `trustedOrigins`, not this URL.
    baseURL: `http://localhost:${String(env.API_PORT)}`,
    basePath: AUTH_BASE_PATH,
    trustedOrigins: [env.WEB_ORIGIN],
    telemetry: { enabled: false },
    database: prismaAdapter(prisma, { provider: 'postgresql' }),

    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 30 * 60,
      password: {
        hash: (password) => hash(password, ARGON2),
        verify: ({ hash: stored, password }) => verify(stored, password),
      },
      sendResetPassword: async ({ user, token, url }) => {
        const locale = localeOf(user);
        await outbox.enqueue(prisma, 'auth.reset-password', {
          to: user.email,
          name: user.name,
          locale,
          url: webLink(env, `/${locale}/reset-password`, token, portalOf(url)),
        });
      },
    },

    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: false,
      expiresIn: 24 * 60 * 60,
      sendVerificationEmail: async ({ user, token, url }) => {
        const locale = localeOf(user);
        await outbox.enqueue(prisma, 'auth.verify-email', {
          to: user.email,
          name: user.name,
          locale,
          url: webLink(env, `/${locale}/verify-email`, token, portalOf(url)),
        });
      },
    },

    user: {
      additionalFields: {
        // Never accepted from the client. Only an admin action can change it.
        platformRole: { type: 'string', required: false, input: false, defaultValue: 'NONE' },
        locale: { type: 'string', required: false, input: true, defaultValue: 'en' },
      },
    },

    session: {
      expiresIn: 7 * 24 * 60 * 60,
      updateAge: 24 * 60 * 60,
      // Sensitive actions require a sign-in within this many seconds.
      freshAge: 10 * 60,
    },

    rateLimit: {
      enabled: env.AUTH_RATE_LIMIT === 'on',
      window: 60,
      max: 60,
      customStorage: valkeyRateLimitStorage(valkey),
      customRules: {
        '/sign-in/email': { window: 60, max: 5 },
        '/sign-up/email': { window: 60 * 60, max: 5 },
        '/request-password-reset': { window: 15 * 60, max: 3 },
        '/send-verification-email': { window: 15 * 60, max: 3 },
        '/reset-password': { window: 15 * 60, max: 5 },
        // Each code costs money to send, so this is the tightest limit.
        '/phone-number/send-otp': { window: 15 * 60, max: 3 },
        '/phone-number/verify': { window: 15 * 60, max: 10 },
      },
    },

    advanced: {
      cookiePrefix: 'zewar',
      useSecureCookies: env.NODE_ENV === 'production',
      defaultCookieAttributes: { sameSite: 'lax', httpOnly: true, path: '/' },
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
      // PostgreSQL generates UUIDv7 keys.
      database: { generateId: false },
    },

    // Phone numbers are verified on an existing account only. They are never a way to sign in.
    disabledPaths: [
      '/sign-in/phone-number',
      '/phone-number/request-password-reset',
      '/phone-number/reset-password',
    ],

    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        const passwordField = NEW_PASSWORD_FIELD.get(ctx.path);
        if (passwordField) {
          const candidate = (ctx.body as Record<string, unknown> | undefined)?.[passwordField];
          if (typeof candidate === 'string' && (await breachedPasswords.isBreached(candidate))) {
            throw new APIError('BAD_REQUEST', {
              code: 'PASSWORD_COMPROMISED',
              message: 'This password has appeared in a data breach. Choose a different one.',
            });
          }
        }
        if (ctx.path === '/phone-number/send-otp' || ctx.path === '/phone-number/verify') {
          if (!sms.available) {
            throw new APIError('SERVICE_UNAVAILABLE', {
              message: 'Phone verification is not available yet.',
            });
          }
          // Only a signed-in user may add a number. Without this, anyone could make the platform
          // send texts to any number, or use a code to sign in.
          const session = await getSessionFromCtx(ctx);
          if (!session) throw new APIError('UNAUTHORIZED');
          const update = (ctx.body as { updatePhoneNumber?: unknown } | undefined)
            ?.updatePhoneNumber;
          if (ctx.path === '/phone-number/verify' && update !== true) {
            throw new APIError('BAD_REQUEST', { message: 'updatePhoneNumber must be true' });
          }
          return;
        }
        if (ctx.path === '/sign-up/email') {
          const locale = (ctx.body as { locale?: unknown } | undefined)?.locale;
          if (locale !== undefined && (typeof locale !== 'string' || !LOCALES.has(locale))) {
            throw new APIError('BAD_REQUEST', { message: 'locale must be "en" or "ur"' });
          }
          return;
        }
        if (ctx.path !== '/sign-in/email' || env.AUTH_RATE_LIMIT === 'off') return;
        const raw = (ctx.body as { email?: unknown } | undefined)?.email;
        const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
        if (!email) return;
        const decision = await consumeRateLimit(
          valkey,
          `ratelimit:account-sign-in:${email}`,
          PER_ACCOUNT_SIGN_IN,
        );
        if (!decision.allowed) {
          throw new APIError('TOO_MANY_REQUESTS', {
            code: 'ACCOUNT_TEMPORARILY_LOCKED',
            message: 'Too many sign-in attempts for this account. Try again later.',
          });
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        const action = AUDITED.get(ctx.path);
        if (!action) return;
        const returned = ctx.context.returned;
        const failed = returned instanceof APIError;
        const body = ctx.body as { email?: unknown } | undefined;
        const actor = ctx.context.newSession?.user.id ?? ctx.context.session?.user.id ?? null;
        await audit.record({
          action,
          outcome: failed ? 'failure' : 'success',
          actorUserId: actor,
          ipAddress: ctx.headers?.get(CLIENT_IP_HEADER) ?? null,
          userAgent: ctx.headers?.get('user-agent') ?? null,
          metadata: {
            ...(typeof body?.email === 'string' ? { email: body.email.toLowerCase() } : {}),
            ...(failed ? { reason: String(returned.body?.code ?? returned.status) } : {}),
          },
        });
      }),
    },

    plugins: [
      twoFactor({ issuer: 'ZewarHub', allowPasswordless: false }),
      phoneNumber({
        otpLength: 6,
        expiresIn: 5 * 60,
        allowedAttempts: 3,
        phoneNumberValidator: (value) => PAKISTAN_MOBILE.test(value),
        sendOTP: async ({ phoneNumber: to, code }, ctx) => {
          const session = ctx ? await getSessionFromCtx(ctx) : null;
          const urdu = (session?.user as { locale?: unknown } | undefined)?.locale === 'ur';
          await sms.send(
            to,
            urdu
              ? `زیور ہب: آپ کا تصدیقی کوڈ ${code} ہے۔ یہ 5 منٹ میں ختم ہو جائے گا۔`
              : `ZewarHub: your verification code is ${code}. It expires in 5 minutes.`,
          );
        },
      }),
      openAPI({ disableDefaultReference: true }),
    ],
  });
  return auth;
}

export type Auth = ReturnType<typeof createAuth>;
