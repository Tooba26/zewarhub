import { Injectable } from '@nestjs/common';
import { findTransition, type StoreStatus, type Transition } from '@zewarhub/contracts';
import { AuditService } from '../../platform/audit/audit.service.js';
import { InjectEnv } from '../../platform/config/config.module.js';
import type { Env } from '../../platform/config/env.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import type { TenantTx } from '../../platform/tenancy/tenant-db.js';

/**
 * The only kind of actor the workflow accepts. There is deliberately no system or automated actor:
 * risk scoring and other screening can inform a person, never change a status (plan section 6).
 * The database enforces the same rule with a trigger.
 */
export interface HumanActor {
  readonly kind: 'human';
  readonly userId: string;
  readonly as: 'OWNER' | 'REVIEWER' | 'ADMIN';
}

export function mayAct(transition: Transition, actor: HumanActor): boolean {
  switch (transition.by) {
    case 'OWNER':
      return actor.as === 'OWNER';
    case 'REVIEWER':
      return actor.as === 'REVIEWER' || actor.as === 'ADMIN';
    case 'ADMIN':
      return actor.as === 'ADMIN';
  }
}

/** Checks a requested change against the transition table. Throws a client-safe error otherwise. */
export function checkTransition(
  from: StoreStatus,
  to: StoreStatus,
  actor: HumanActor,
  reason: string | null | undefined,
): Transition {
  if ((actor as { kind?: unknown }).kind !== 'human' || !actor.userId) {
    throw new Error('Only a person can change a store status');
  }
  const transition = findTransition(from, to);
  if (!transition) {
    throw new AppException(
      'CONFLICT',
      409,
      'Status change not allowed',
      `A store cannot move from ${from} to ${to}.`,
    );
  }
  if (!mayAct(transition, actor)) {
    throw new AppException('FORBIDDEN', 403, 'Forbidden', 'Your role cannot make this change.');
  }
  if (transition.reason && !reason?.trim()) {
    throw new AppException('VALIDATION_FAILED', 400, 'Reason required', undefined, [
      { path: 'reason', message: 'A reason is required for this change.' },
    ]);
  }
  return transition;
}

export interface StatusChange {
  storeId: string;
  from: StoreStatus;
  to: StoreStatus;
  actor: HumanActor;
  reason?: string | null | undefined;
  submissionId?: string | undefined;
  requestId?: string | undefined;
}

@Injectable()
export class StoreWorkflow {
  constructor(
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    @InjectEnv() private readonly env: Env,
  ) {}

  /**
   * Changes a store's status inside the caller's transaction, which must already be scoped to the
   * store (owner) or be the platform path (staff). Records who did it, and tells the owner.
   */
  async change(tx: TenantTx, change: StatusChange): Promise<void> {
    const { storeId, from, to, actor } = change;
    checkTransition(from, to, actor, change.reason);
    const reason = change.reason?.trim() || null;

    // The event comes first: the database refuses a status change without one.
    await tx.storeStatusEvent.create({
      data: {
        storeId,
        fromStatus: from,
        toStatus: to,
        actorUserId: actor.userId,
        actorKind: actor.as === 'OWNER' ? 'OWNER' : 'STAFF',
        reason,
        submissionId: change.submissionId ?? null,
      },
    });
    // Conditional on the status read, so two people acting at once cannot both succeed.
    const updated = await tx.store.updateMany({
      where: { id: storeId, status: from },
      data: { status: to },
    });
    if (updated.count !== 1) {
      throw new AppException(
        'CONFLICT',
        409,
        'Status changed',
        'Someone else changed this store just now. Reload and try again.',
      );
    }

    await this.audit.record(
      {
        action: 'store.status_changed',
        outcome: 'success',
        actorUserId: actor.userId,
        requestId: change.requestId,
        metadata: { storeId, from, to, as: actor.as },
      },
      tx,
    );
    await this.notifyOwner(tx, storeId, from, to, reason);
  }

  private async notifyOwner(
    tx: TenantTx,
    storeId: string,
    from: StoreStatus,
    to: StoreStatus,
    reason: string | null,
  ): Promise<void> {
    if (to === 'DRAFT') return;
    const store = await tx.store.findUniqueOrThrow({
      where: { id: storeId },
      select: {
        name: true,
        memberships: { where: { role: 'OWNER' }, select: { user: true }, take: 1 },
      },
    });
    const owner = store.memberships[0]?.user;
    if (!owner) return;
    const locale = owner.locale === 'ur' ? 'ur' : 'en';
    const url = new URL(`/${locale}/seller/stores/${storeId}/application`, this.env.WEB_ORIGIN);
    await this.outbox.enqueue(tx, 'store.status-email', {
      to: owner.email,
      name: owner.name,
      locale,
      storeName: store.name,
      status: to,
      reopened: to === 'UNDER_REVIEW' && (from === 'REJECTED' || from === 'SUSPENDED'),
      reason,
      url: url.toString(),
    });
  }
}
