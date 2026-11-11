import { Injectable } from '@nestjs/common';
import type { DisputeStatus, DisputeSummary, ResolveDispute } from '@zewarhub/contracts';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Principal } from '../../platform/auth/access.decorators.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { TenantDb } from '../../platform/tenancy/tenant-db.js';
import { MediaView, signalsOf } from './media-view.js';

const INCLUDE = {
  store: { select: { name: true } },
  media: {
    include: {
      renditions: true,
      signals: { orderBy: { createdAt: 'asc' } },
      product: { select: { id: true, titleEn: true } },
    },
  },
} satisfies Prisma.AiDisclosureDisputeInclude;

type DisputeRow = Prisma.AiDisclosureDisputeGetPayload<{ include: typeof INCLUDE }>;

/**
 * AI-disclosure disputes are decided by people. Upholding one corrects the media's disclosure;
 * dismissing one leaves it as the seller said. Either way the decision and its reason are kept.
 */
@Injectable()
export class DisputesService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    private readonly view: MediaView,
  ) {}

  private async summary(row: DisputeRow): Promise<DisputeSummary> {
    const urls = await this.view.urls(row.media);
    return {
      id: row.id,
      status: row.status,
      declared: row.declared,
      suggested: row.suggested,
      corrected: row.corrected,
      note: row.note,
      openedAt: row.openedAt.toISOString(),
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
      storeId: row.storeId,
      storeName: row.store.name,
      productId: row.media.product.id,
      productTitle: row.media.product.titleEn,
      mediaId: row.media.id,
      mediaKind: row.media.kind,
      previewUrl: urls.medium ?? urls.poster,
      signals: signalsOf(row.media),
      currentDisclosure: row.media.aiDisclosure,
    };
  }

  async list(
    principal: Principal,
    status: DisputeStatus,
    requestId?: string,
  ): Promise<DisputeSummary[]> {
    const rows = await this.tenantDb.platform(
      { userId: principal.userId, reason: 'admin.disputes.list', requestId },
      (tx) =>
        tx.aiDisclosureDispute.findMany({
          where: { status },
          orderBy: { openedAt: status === 'OPEN' ? 'asc' : 'desc' },
          take: 100,
          include: INCLUDE,
        }),
    );
    return Promise.all(rows.map((row) => this.summary(row)));
  }

  async resolve(
    principal: Principal,
    disputeId: string,
    input: ResolveDispute,
    requestId?: string,
  ): Promise<DisputeSummary> {
    const row = await this.tenantDb.platform(
      { userId: principal.userId, reason: 'admin.disputes.resolve', requestId },
      async (tx) => {
        const dispute = await tx.aiDisclosureDispute.findUnique({ where: { id: disputeId } });
        if (!dispute) throw new AppException('NOT_FOUND', 404, 'Not found');
        if (dispute.status !== 'OPEN') {
          throw new AppException('CONFLICT', 409, 'Already decided', 'This dispute was decided.');
        }
        const now = new Date();
        const decided = await tx.aiDisclosureDispute.updateMany({
          where: { id: disputeId, status: 'OPEN' },
          data: {
            status: input.outcome,
            resolvedAt: now,
            resolvedBy: principal.userId,
            note: input.note,
            corrected: input.outcome === 'UPHELD' ? input.corrected : null,
          },
        });
        if (decided.count !== 1) {
          throw new AppException('CONFLICT', 409, 'Already decided', 'This dispute was decided.');
        }
        if (input.outcome === 'UPHELD') {
          await tx.mediaAsset.updateMany({
            where: { id: dispute.mediaId, storeId: dispute.storeId },
            data: { aiDisclosure: input.corrected },
          });
        }
        await this.audit.record(
          {
            action: `media.dispute_${input.outcome.toLowerCase()}`,
            outcome: 'success',
            actorUserId: principal.userId,
            requestId,
            metadata: {
              storeId: dispute.storeId,
              mediaId: dispute.mediaId,
              disputeId,
              ...(input.outcome === 'UPHELD' ? { corrected: input.corrected } : {}),
            },
          },
          tx,
        );
        return tx.aiDisclosureDispute.findUniqueOrThrow({
          where: { id: disputeId },
          include: INCLUDE,
        });
      },
    );
    return this.summary(row);
  }
}
