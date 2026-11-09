import { Injectable } from '@nestjs/common';
import type {
  Appeal,
  AppealStatus,
  CreateAppeal,
  DecideAppeal,
  StaffAppeal,
  StoreStatus,
} from '@zewarhub/contracts';
import type { Principal, StoreAccess } from '../../platform/auth/access.decorators.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { InjectEnv } from '../../platform/config/config.module.js';
import type { Env } from '../../platform/config/env.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { TenantDb, type TenantTx } from '../../platform/tenancy/tenant-db.js';
import { StoreWorkflow } from './workflow.js';

export const APPEALABLE: readonly StoreStatus[] = ['REJECTED', 'SUSPENDED'];

interface AppealRow {
  id: string;
  storeId: string;
  against: StoreStatus;
  message: string;
  status: AppealStatus;
  response: string | null;
  createdAt: Date;
  decidedAt: Date | null;
}

export const appealView = (row: AppealRow): Appeal => ({
  id: row.id,
  storeId: row.storeId,
  against: row.against,
  message: row.message,
  status: row.status,
  response: row.response,
  createdAt: row.createdAt.toISOString(),
  decidedAt: row.decidedAt?.toISOString() ?? null,
});

/** The decision event an appeal would be against: the latest move into the current status. */
export async function latestDecision(tx: TenantTx, storeId: string, status: StoreStatus) {
  if (!APPEALABLE.includes(status)) return null;
  return tx.storeStatusEvent.findFirst({
    where: { storeId, toStatus: status },
    orderBy: { createdAt: 'desc' },
  });
}

/**
 * Appeals against a rejection or a suspension (plan addition P2). One per decision. Granting one
 * reopens the review through the normal workflow, with the admin as the person acting.
 */
@Injectable()
export class AppealsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly workflow: StoreWorkflow,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    @InjectEnv() private readonly env: Env,
  ) {}

  async create(principal: Principal, access: StoreAccess, input: CreateAppeal): Promise<Appeal> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const store = await tx.store.findUniqueOrThrow({ where: { id: storeId } });
      const decision = await latestDecision(tx, storeId, store.status);
      if (!decision) {
        throw new AppException(
          'CONFLICT',
          409,
          'Nothing to appeal',
          'Only a rejection or suspension can be appealed.',
        );
      }
      const existing = await tx.storeAppeal.findUnique({
        where: { statusEventId: decision.id },
      });
      if (existing) {
        throw new AppException('CONFLICT', 409, 'Already appealed', 'This decision has an appeal.');
      }
      const appeal = await tx.storeAppeal.create({
        data: {
          storeId,
          statusEventId: decision.id,
          against: store.status,
          message: input.message,
          createdBy: principal.userId,
        },
      });
      await this.audit.record(
        {
          action: 'appeal.created',
          outcome: 'success',
          actorUserId: principal.userId,
          metadata: { storeId, appealId: appeal.id, against: store.status },
        },
        tx,
      );
      return appealView(appeal);
    });
  }

  async list(
    principal: Principal,
    status: AppealStatus,
    requestId: string | undefined,
  ): Promise<{ items: StaffAppeal[]; open: number }> {
    return this.tenantDb.platform(
      { userId: principal.userId, reason: `appeals.list: ${status}`, requestId },
      async (tx) => {
        const [rows, open] = await Promise.all([
          tx.storeAppeal.findMany({
            where: { status },
            orderBy: { createdAt: status === 'OPEN' ? 'asc' : 'desc' },
            take: 100,
            include: { store: { select: { name: true, status: true } } },
          }),
          tx.storeAppeal.count({ where: { status: 'OPEN' } }),
        ]);
        const events = await tx.storeStatusEvent.findMany({
          where: { id: { in: rows.map((r) => r.statusEventId) } },
          select: { id: true, reason: true },
        });
        return {
          open,
          items: rows.map((row) => ({
            ...appealView(row),
            storeName: row.store.name,
            storeStatus: row.store.status,
            decisionReason: events.find((e) => e.id === row.statusEventId)?.reason ?? null,
          })),
        };
      },
    );
  }

  async decide(
    principal: Principal,
    appealId: string,
    input: DecideAppeal,
    requestId: string | undefined,
  ): Promise<Appeal> {
    return this.tenantDb.platform(
      { userId: principal.userId, reason: `appeals.decide: ${appealId}`, requestId },
      async (tx) => {
        const appeal = await tx.storeAppeal.findUnique({
          where: { id: appealId },
          include: {
            store: {
              include: {
                memberships: { where: { role: 'OWNER' }, take: 1, include: { user: true } },
              },
            },
          },
        });
        if (!appeal) throw new AppException('NOT_FOUND', 404, 'Not found');
        if (appeal.status !== 'OPEN') throw new AppException('CONFLICT', 409, 'Already decided');
        if (appeal.store.status !== appeal.against) {
          throw new AppException(
            'CONFLICT',
            409,
            'Store has moved on',
            'The store is no longer in the status this appeal is about.',
          );
        }
        if (appeal.store.memberships.some((m) => m.userId === principal.userId)) {
          throw new AppException('FORBIDDEN', 403, 'Conflict of interest');
        }

        if (input.outcome === 'GRANTED') {
          await this.workflow.change(tx, {
            storeId: appeal.storeId,
            from: appeal.against,
            to: 'UNDER_REVIEW',
            actor: { kind: 'human', userId: principal.userId, as: 'ADMIN' },
            reason: input.response,
            requestId,
          });
          if (appeal.against === 'SUSPENDED') {
            await tx.suspension.updateMany({
              where: { storeId: appeal.storeId, liftedAt: null },
              data: { liftedAt: new Date(), liftedBy: principal.userId },
            });
          }
          await tx.reviewAssignment.updateMany({
            where: { storeId: appeal.storeId, releasedAt: null },
            data: { releasedAt: new Date() },
          });
          await tx.reviewAssignment.create({
            data: { storeId: appeal.storeId, reviewerId: principal.userId },
          });
        }
        const decided = await tx.storeAppeal.update({
          where: { id: appealId },
          data: {
            status: input.outcome,
            response: input.response,
            decidedBy: principal.userId,
            decidedAt: new Date(),
          },
        });
        await this.audit.record(
          {
            action: 'appeal.decided',
            outcome: 'success',
            actorUserId: principal.userId,
            requestId,
            metadata: { appealId, storeId: appeal.storeId, outcome: input.outcome },
          },
          tx,
        );
        const owner = appeal.store.memberships[0]?.user;
        if (owner) {
          const locale = owner.locale === 'ur' ? 'ur' : 'en';
          await this.outbox.enqueue(tx, 'store.appeal-email', {
            to: owner.email,
            name: owner.name,
            locale,
            storeName: appeal.store.name,
            outcome: input.outcome,
            response: input.response,
            url: new URL(
              `/${locale}/seller/stores/${appeal.storeId}/application`,
              this.env.WEB_ORIGIN,
            ).toString(),
          });
        }
        return appealView(decided);
      },
    );
  }
}
