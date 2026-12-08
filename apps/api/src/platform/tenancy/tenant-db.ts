import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../database/prisma.service.js';

export type TenantTx = Prisma.TransactionClient;

export interface TenantScope {
  /** Omitted for background jobs, which act for the store rather than for a person. */
  userId?: string | undefined;
  storeId?: string | undefined;
  /** The hash of a browser's outfit key, for outfits made without an account (M15). */
  guestKey?: string | undefined;
}

/**
 * The only way application code reaches store-owned tables. Every call runs in a transaction that
 * first tells PostgreSQL who is asking and for which store, so row-level security applies even if
 * a query forgets its own `where` clause. The settings are transaction-local, so a pooled
 * connection never carries them into another request.
 */
@Injectable()
export class TenantDb {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  run<T>(scope: TenantScope, work: (tx: TenantTx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.user_id', ${scope.userId ?? ''}, true),
                                set_config('app.store_id', ${scope.storeId ?? ''}, true),
                                set_config('app.guest_key', ${scope.guestKey ?? ''}, true)`;
      return work(tx);
    });
  }

  /** Switches the transaction to a store it has just created or joined. */
  async enterStore(tx: TenantTx, storeId: string): Promise<void> {
    await tx.$queryRaw`SELECT set_config('app.store_id', ${storeId}, true)`;
  }

  /**
   * Platform staff see across stores. Every use is written to the audit log in the same
   * transaction, with the reason, so cross-store access is never silent.
   */
  platform<T>(
    scope: { userId: string; reason: string; requestId?: string | undefined },
    work: (tx: TenantTx) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.user_id', ${scope.userId}, true),
                                set_config('app.platform_access', 'on', true)`;
      await this.audit.record(
        {
          action: 'platform.cross_store_access',
          outcome: 'success',
          actorUserId: scope.userId,
          requestId: scope.requestId,
          metadata: { reason: scope.reason },
        },
        tx,
      );
      return work(tx);
    });
  }

  /**
   * Background jobs that must look across stores, such as screening. There is no person, so the
   * audit entry has no actor; the job name is the reason. Nothing reached this way can change a
   * store's status: the status workflow needs a person, and the database enforces that.
   */
  system<T>(reason: string, work: (tx: TenantTx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.platform_access', 'on', true)`;
      await this.audit.record(
        {
          action: 'platform.system_access',
          outcome: 'success',
          metadata: { reason },
        },
        tx,
      );
      return work(tx);
    });
  }
}
