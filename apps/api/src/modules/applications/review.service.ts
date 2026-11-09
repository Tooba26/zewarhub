import { Injectable } from '@nestjs/common';
import {
  QUEUE_FILTERS,
  staffTransitions,
  type QueueCounts,
  type RiskAssessment,
  type RiskBand,
  type RiskReason,
  type StoreMatch,
  type WebsiteCheck,
  type ReviewCase,
  type ReviewNote,
  type ReviewQueueItem,
  type SensitiveField,
  type StaffTransition,
  type StoreStatus,
  type SubmissionSnapshot,
} from '@zewarhub/contracts';
import type { Principal } from '../../platform/auth/access.decorators.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { FieldCrypto } from '../../platform/crypto/field-crypto.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { TenantDb, type TenantTx } from '../../platform/tenancy/tenant-db.js';
import { sealContext } from './applications.service.js';
import { appealView } from './appeals.service.js';
import { StoreWorkflow, type HumanActor } from './workflow.js';

const BAND_ORDER: Record<RiskBand, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };

type AssessmentRow = {
  id: string;
  version: number;
  ruleVersion: number;
  score: number;
  band: RiskBand;
  matches: unknown;
  website: unknown;
  createdAt: Date;
  reasons: { ruleId: string; points: number; evidence: unknown }[];
};

function assessmentView(row: AssessmentRow): RiskAssessment {
  return {
    id: row.id,
    version: row.version,
    ruleVersion: row.ruleVersion,
    score: row.score,
    band: row.band,
    reasons: row.reasons.map((r) => ({
      rule: r.ruleId as RiskReason['rule'],
      points: r.points,
      evidence: r.evidence as Record<string, unknown>,
    })),
    matches: row.matches as StoreMatch[],
    website: (row.website as WebsiteCheck | null) ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

const notFound = () => new AppException('NOT_FOUND', 404, 'Not found');
const staffRole = (principal: Principal): 'REVIEWER' | 'ADMIN' =>
  principal.platformRole === 'ADMIN' ? 'ADMIN' : 'REVIEWER';

const member = (user: { id: string; name: string }) => ({ id: user.id, name: user.name });

/**
 * The staff side of the application workflow. Every call goes through the audited platform path,
 * which records who looked across stores and why.
 */
@Injectable()
export class ReviewService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly crypto: FieldCrypto,
    private readonly audit: AuditService,
    private readonly workflow: StoreWorkflow,
  ) {}

  async queue(
    principal: Principal,
    status: StoreStatus,
    requestId: string | undefined,
  ): Promise<{ items: ReviewQueueItem[]; counts: QueueCounts }> {
    return this.tenantDb.platform(
      { userId: principal.userId, reason: `review.queue: ${status}`, requestId },
      async (tx) => {
        const [stores, grouped] = await Promise.all([
          tx.store.findMany({
            where: { status },
            // Oldest first: whoever has waited longest is seen first.
            orderBy: { statusChangedAt: 'asc' },
            take: 100,
            include: {
              application: { select: { city: true, storeTypes: true } },
              submissions: {
                orderBy: { number: 'desc' },
                take: 1,
                select: { number: true, submittedAt: true },
              },
              assignments: {
                where: { releasedAt: null },
                take: 1,
                include: { reviewer: { select: { id: true, name: true } } },
              },
              riskAssessments: {
                orderBy: { version: 'desc' },
                take: 1,
                select: { score: true, band: true },
              },
            },
          }),
          tx.store.groupBy({ by: ['status'], _count: { _all: true } }),
        ]);
        const counts = Object.fromEntries(
          QUEUE_FILTERS.map((s) => [s, 0]),
        ) as unknown as QueueCounts;
        for (const row of grouped) {
          if (row.status in counts) counts[row.status as keyof QueueCounts] = row._count._all;
        }
        const sorted = [...stores].sort(
          (a, b) =>
            BAND_ORDER[a.riskAssessments[0]?.band ?? 'LOW'] -
            BAND_ORDER[b.riskAssessments[0]?.band ?? 'LOW'],
        );
        return {
          counts,
          items: sorted.map((store) => ({
            storeId: store.id,
            storeName: store.name,
            storeTypes: store.application?.storeTypes.length
              ? store.application.storeTypes
              : [store.storeType],
            status: store.status,
            city: store.application?.city ?? null,
            submissionNumber: store.submissions[0]?.number ?? null,
            submittedAt: store.submissions[0]?.submittedAt.toISOString() ?? null,
            since: store.statusChangedAt.toISOString(),
            assignee: store.assignments[0] ? member(store.assignments[0].reviewer) : null,
            risk: store.riskAssessments[0] ?? null,
          })),
        };
      },
    );
  }

  async getCase(
    principal: Principal,
    storeId: string,
    requestId: string | undefined,
  ): Promise<ReviewCase> {
    return this.tenantDb.platform(
      { userId: principal.userId, reason: `review.case: ${storeId}`, requestId },
      (tx) => this.loadCase(tx, principal, storeId),
    );
  }

  async transition(
    principal: Principal,
    storeId: string,
    input: StaffTransition,
    requestId: string | undefined,
  ): Promise<ReviewCase> {
    return this.tenantDb.platform(
      {
        userId: principal.userId,
        reason: `review.transition: ${storeId} > ${input.to}`,
        requestId,
      },
      async (tx) => {
        const store = await tx.store.findUnique({ where: { id: storeId } });
        if (!store) throw notFound();
        await this.refuseOwnStore(tx, principal, storeId);

        const actor: HumanActor = {
          kind: 'human',
          userId: principal.userId,
          as: staffRole(principal),
        };
        if (input.to === 'MORE_INFO_REQUIRED' && !input.items?.length) {
          throw new AppException('VALIDATION_FAILED', 400, 'Say what is needed', undefined, [
            { path: 'items', message: 'List at least one thing the seller must provide.' },
          ]);
        }
        const report = input.reportId
          ? await tx.storeReport.findFirst({ where: { id: input.reportId, storeId } })
          : null;
        if (input.reportId && (!report || input.to !== 'SUSPENDED')) {
          throw new AppException('VALIDATION_FAILED', 400, 'Invalid report', undefined, [
            { path: 'reportId', message: 'Link only a report about this store, when suspending.' },
          ]);
        }
        await this.workflow.change(tx, {
          storeId,
          from: store.status,
          to: input.to,
          actor,
          reason: input.reason,
          requestId,
        });

        if (input.to === 'SUSPENDED') {
          await tx.suspension.create({
            data: {
              storeId,
              reason: input.reason?.trim() ?? '',
              reportId: report?.id ?? null,
              suspendedBy: principal.userId,
            },
          });
          if (report?.status === 'OPEN') {
            await tx.storeReport.update({
              where: { id: report.id },
              data: {
                status: 'ACTIONED',
                resolutionNote: input.reason?.trim() ?? null,
                resolvedBy: principal.userId,
                resolvedAt: new Date(),
              },
            });
          }
        }
        if (store.status === 'SUSPENDED') {
          await tx.suspension.updateMany({
            where: { storeId, liftedAt: null },
            data: { liftedAt: new Date(), liftedBy: principal.userId },
          });
        }

        if (input.to === 'MORE_INFO_REQUIRED') {
          await tx.informationRequest.create({
            data: {
              storeId,
              requestedBy: principal.userId,
              message: input.reason?.trim() ?? '',
              items: input.items ?? [],
            },
          });
        }
        if (input.to === 'UNDER_REVIEW') {
          // Whoever opens the review owns the case until it leaves review.
          await tx.reviewAssignment.updateMany({
            where: { storeId, releasedAt: null },
            data: { releasedAt: new Date() },
          });
          await tx.reviewAssignment.create({ data: { storeId, reviewerId: principal.userId } });
        } else {
          await tx.reviewAssignment.updateMany({
            where: { storeId, releasedAt: null },
            data: { releasedAt: new Date() },
          });
        }
        return this.loadCase(tx, principal, storeId);
      },
    );
  }

  async addNote(
    principal: Principal,
    storeId: string,
    body: string,
    requestId: string | undefined,
  ): Promise<ReviewNote> {
    return this.tenantDb.platform(
      { userId: principal.userId, reason: `review.note: ${storeId}`, requestId },
      async (tx) => {
        const store = await tx.store.findUnique({ where: { id: storeId }, select: { id: true } });
        if (!store) throw notFound();
        const note = await tx.reviewNote.create({
          data: { storeId, authorId: principal.userId, body },
          include: { author: { select: { id: true, name: true } } },
        });
        await this.audit.record(
          {
            action: 'review.note_added',
            outcome: 'success',
            actorUserId: principal.userId,
            requestId,
            metadata: { storeId, noteId: note.id },
          },
          tx,
        );
        return {
          id: note.id,
          body: note.body,
          author: member(note.author),
          createdAt: note.createdAt.toISOString(),
        };
      },
    );
  }

  /** Shows a full CNIC or NTN, once, with a stated reason that goes in the audit log. */
  async reveal(
    principal: Principal,
    storeId: string,
    field: SensitiveField,
    reason: string,
    requestId: string | undefined,
  ): Promise<{ value: string }> {
    return this.tenantDb.platform(
      { userId: principal.userId, reason: `sensitive.reveal: ${field}: ${reason}`, requestId },
      async (tx) => {
        const row = await tx.storeSensitiveField.findUnique({
          where: { storeId_field: { storeId, field } },
        });
        if (!row) throw notFound();
        await this.refuseOwnStore(tx, principal, storeId);
        await this.audit.record(
          {
            action: 'sensitive.revealed',
            outcome: 'success',
            actorUserId: principal.userId,
            requestId,
            metadata: { storeId, field, reason },
          },
          tx,
        );
        return { value: this.crypto.open(row, sealContext(storeId, field)) };
      },
    );
  }

  /** Staff never review a store they belong to. */
  private async refuseOwnStore(tx: TenantTx, principal: Principal, storeId: string) {
    const membership = await tx.storeMembership.findFirst({
      where: { storeId, userId: principal.userId },
      select: { id: true },
    });
    if (membership) {
      throw new AppException(
        'FORBIDDEN',
        403,
        'Conflict of interest',
        'You belong to this store, so another member of staff must review it.',
      );
    }
  }

  private async loadCase(tx: TenantTx, principal: Principal, storeId: string): Promise<ReviewCase> {
    const store = await tx.store.findUnique({
      where: { id: storeId },
      include: {
        memberships: { where: { role: 'OWNER' }, take: 1, include: { user: true } },
        submissions: { orderBy: { number: 'desc' }, take: 1 },
        statusEvents: {
          orderBy: { createdAt: 'asc' },
          take: 200,
          include: { actor: { select: { id: true, name: true } } },
        },
        infoRequests: { orderBy: { createdAt: 'desc' }, take: 50 },
        reviewNotes: {
          orderBy: { createdAt: 'asc' },
          take: 200,
          include: { author: { select: { id: true, name: true } } },
        },
        assignments: {
          where: { releasedAt: null },
          take: 1,
          include: { reviewer: { select: { id: true, name: true } } },
        },
        riskAssessments: { orderBy: { version: 'desc' }, take: 1, include: { reasons: true } },
        reports: { orderBy: { createdAt: 'desc' }, take: 20 },
        appeals: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    if (!store) throw notFound();
    const owner = store.memberships[0]?.user;
    const submission = store.submissions[0];
    const snapshot = submission?.snapshot as unknown as SubmissionSnapshot | undefined;

    const fileIds = snapshot?.documents.map((d) => d.fileId) ?? [];
    const files = await tx.storedFile.findMany({
      where: { id: { in: fileIds }, storeId },
      select: { id: true, status: true, deletedAt: true },
    });
    const documentStatus: ReviewCase['documentStatus'] = {};
    for (const id of fileIds) {
      const file = files.find((f) => f.id === id);
      documentStatus[id] = !file || file.deletedAt ? 'REMOVED' : file.status;
    }

    const ownStore = await tx.storeMembership.count({
      where: { storeId, userId: principal.userId },
    });

    return {
      store: {
        id: store.id,
        name: store.name,
        status: store.status,
        createdAt: store.createdAt.toISOString(),
      },
      owner: {
        name: owner?.name ?? '',
        email: owner?.email ?? '',
        phoneNumber: owner?.phoneNumber ?? null,
        phoneVerified: owner?.phoneNumberVerified ?? false,
        twoFactorEnabled: owner?.twoFactorEnabled ?? false,
      },
      submission:
        submission && snapshot
          ? {
              id: submission.id,
              number: submission.number,
              submittedAt: submission.submittedAt.toISOString(),
              snapshot,
            }
          : null,
      documentStatus,
      history: store.statusEvents.map((event) => ({
        id: event.id,
        from: event.fromStatus,
        to: event.toStatus,
        reason: event.reason,
        actor: member(event.actor),
        at: event.createdAt.toISOString(),
      })),
      requests: store.infoRequests.map((request) => ({
        id: request.id,
        message: request.message,
        items: request.items,
        createdAt: request.createdAt.toISOString(),
        resolvedAt: request.resolvedAt?.toISOString() ?? null,
      })),
      notes: store.reviewNotes.map((note) => ({
        id: note.id,
        body: note.body,
        author: member(note.author),
        createdAt: note.createdAt.toISOString(),
      })),
      assignee: store.assignments[0] ? member(store.assignments[0].reviewer) : null,
      risk: store.riskAssessments[0] ? assessmentView(store.riskAssessments[0]) : null,
      reports: store.reports.map((r) => ({
        id: r.id,
        storeId: r.storeId,
        storeName: store.name,
        storeStatus: store.status,
        category: r.category,
        details: r.details,
        reporterEmail: r.reporterEmail,
        status: r.status,
        resolutionNote: r.resolutionNote,
        createdAt: r.createdAt.toISOString(),
        resolvedAt: r.resolvedAt?.toISOString() ?? null,
      })),
      appeal: store.appeals[0] ? appealView(store.appeals[0]) : null,
      actions: ownStore
        ? []
        : staffTransitions(store.status, staffRole(principal)).map((t) => ({
            to: t.to,
            reason: t.reason,
          })),
    };
  }
}
