import { Global, Inject, Logger, Module, OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { AuditService } from '../audit/audit.service.js';
import { APP_ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { parseValkeyUrl } from '../queue/connection.js';
import { createAuth, type Auth } from './auth.js';
import { AuthController } from './auth.controller.js';
import { AUTH } from './auth.tokens.js';
import { TenantDb } from '../tenancy/tenant-db.js';
import { MailerService } from '../mail/mailer.service.js';
import {
  DisabledChecker,
  HibpChecker,
  LocalListChecker,
  type BreachedPasswordChecker,
} from './breached-passwords.js';
import { DevMailboxSms, UnavailableSms, type SmsSender } from './sms.js';

const AUTH_VALKEY = Symbol('AUTH_VALKEY');

class AuthValkeyCloser implements OnModuleDestroy {
  constructor(@Inject(AUTH_VALKEY) private readonly valkey: Redis) {}

  async onModuleDestroy(): Promise<void> {
    await this.valkey.quit().catch(() => undefined);
  }
}

@Global()
@Module({
  controllers: [AuthController],
  providers: [
    AuditService,
    TenantDb,
    {
      provide: AUTH_VALKEY,
      inject: [APP_ENV],
      useFactory: (env: Env) => {
        const valkey = new Redis({
          ...parseValkeyUrl(env.VALKEY_URL),
          lazyConnect: true,
          // Rate limits fail closed: with Valkey down, sign-in is refused rather than unlimited.
          maxRetriesPerRequest: 1,
          connectTimeout: 2000,
        });
        const logger = new Logger('AuthValkey');
        valkey.on('error', (error: Error) => {
          logger.warn({ err: error }, 'Valkey connection error');
        });
        return valkey;
      },
    },
    AuthValkeyCloser,
    MailerService,
    {
      provide: AUTH,
      inject: [APP_ENV, PrismaService, AUTH_VALKEY, AuditService, OutboxService, MailerService],
      useFactory: (
        env: Env,
        prisma: PrismaService,
        valkey: Redis,
        audit: AuditService,
        outbox: OutboxService,
        mailer: MailerService,
      ): Auth => {
        const sms: SmsSender =
          env.SMS_PROVIDER === 'dev-mailbox' ? new DevMailboxSms(mailer) : new UnavailableSms();
        const breachedPasswords: BreachedPasswordChecker =
          env.PASSWORD_BREACH_CHECK === 'hibp'
            ? new HibpChecker()
            : env.PASSWORD_BREACH_CHECK === 'local'
              ? new LocalListChecker()
              : new DisabledChecker();
        return createAuth({ env, prisma, valkey, audit, outbox, sms, breachedPasswords });
      },
    },
  ],
  exports: [AUTH, AuditService, TenantDb],
})
export class AuthModule {}
