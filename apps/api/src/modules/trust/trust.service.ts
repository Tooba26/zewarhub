import { Injectable } from '@nestjs/common';
import {
  perGramFromTola,
  perTolaFromGram,
  type MetalRate,
  type MetalRateInput,
  type PlatformSettings,
  type PricingRuleInput,
  type StorePolicies,
  type TrustScore,
  type VariantPricing,
  type VerificationDecision,
  type VerificationInput,
  type VerificationRecord,
} from '@zewarhub/contracts';
import type { ProductVerification } from '../../generated/prisma/client.js';
import type { Principal, StoreAccess } from '../../platform/auth/access.decorators.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { TenantDb, type TenantTx } from '../../platform/tenancy/tenant-db.js';
import {
  isStale,
  latestQuotes,
  latestRates,
  quoteContext,
  readSettings,
  requote,
} from './pricing.js';
import { refreshTrust } from './trust-score.js';

const RATE_HISTORY = 30;
/** Records waiting in the staff queue, oldest first. */
const QUEUE_SIZE = 50;

const notFound = () => new AppException('NOT_FOUND', 404, 'Not found');

export const verificationView = (v: ProductVerification): VerificationRecord => ({
  id: v.id,
  productId: v.productId,
  kind: v.kind,
  issuer: v.issuer,
  number: v.number,
  issuedOn: v.issuedOn ? v.issuedOn.toISOString().slice(0, 10) : null,
  level: v.level,
  hasDocument: v.fileId !== null,
  rejectedNote: v.rejectedNote,
  reviewedAt: v.reviewedAt?.toISOString() ?? null,
  createdAt: v.createdAt.toISOString(),
});

@Injectable()
export class TrustService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
  ) {}

  // ---- Settings and rates (staff) ----

  async settings(principal: Principal): Promise<PlatformSettings> {
    return this.tenantDb.run({ userId: principal.userId }, (tx) => readSettings(tx));
  }

  async updateSettings(principal: Principal, input: PlatformSettings): Promise<PlatformSettings> {
    return this.tenantDb.platform(
      { userId: principal.userId, reason: 'platform.settings' },
      async (tx) => {
        const before = await readSettings(tx);
        for (const [key, value] of Object.entries(input)) {
          await tx.platformSetting.updateMany({
            where: { key },
            data: { value, updatedBy: principal.userId, updatedAt: new Date() },
          });
        }
        await this.audit.record(
          {
            action: 'platform.settings_changed',
            outcome: 'success',
            actorUserId: principal.userId,
            metadata: {
              tolaMg: input.tolaMg,
              rateMaxAgeHours: input.rateMaxAgeHours,
              previousTolaMg: before.tolaMg,
              previousRateMaxAgeHours: before.rateMaxAgeHours,
            },
          },
          tx,
        );
        return readSettings(tx);
      },
    );
  }

  private async rateViews(tx: TenantTx, take: number): Promise<MetalRate[]> {
    const settings = await readSettings(tx);
    const rows = await tx.metalRate.findMany({ orderBy: { effectiveAt: 'desc' }, take });
    const names = new Map(
      (
        await tx.user.findMany({
          where: { id: { in: rows.flatMap((r) => (r.enteredBy ? [r.enteredBy] : [])) } },
          select: { id: true, name: true },
        })
      ).map((u) => [u.id, u.name]),
    );
    const now = new Date();
    const current = await latestRates(tx);
    return rows.map((r) => {
      const perGram = Number(r.perGramMinor);
      const latest = current.get(r.metal);
      return {
        id: r.id,
        metal: r.metal,
        perGramMinor: perGram,
        perTolaMinor: perTolaFromGram(perGram, settings.tolaMg),
        enteredUnit: r.enteredUnit,
        enteredMinor: Number(r.enteredMinor),
        source: r.source,
        enteredByName: r.enteredBy ? (names.get(r.enteredBy) ?? null) : null,
        effectiveAt: r.effectiveAt.toISOString(),
        stale: latest?.id === r.id ? isStale(latest, settings, now) : true,
      };
    });
  }

  /** Recent rates, newest first; the first of each metal is the one prices use. */
  async rates(principal: Principal): Promise<MetalRate[]> {
    return this.tenantDb.run({ userId: principal.userId }, (tx) =>
      this.rateViews(tx, RATE_HISTORY),
    );
  }

  /** A new rate. Prices that follow it are recalculated in the background. */
  async addRate(principal: Principal, input: MetalRateInput): Promise<MetalRate[]> {
    return this.tenantDb.platform(
      { userId: principal.userId, reason: 'pricing.rate' },
      async (tx) => {
        const settings = await readSettings(tx);
        const perGram =
          input.unit === 'GRAM'
            ? input.priceMinor
            : perGramFromTola(input.priceMinor, settings.tolaMg);
        const rate = await tx.metalRate.create({
          data: {
            metal: input.metal,
            perGramMinor: BigInt(perGram),
            enteredUnit: input.unit,
            enteredMinor: BigInt(input.priceMinor),
            tolaMg: settings.tolaMg,
            enteredBy: principal.userId,
          },
        });
        await this.audit.record(
          {
            action: 'pricing.rate_entered',
            outcome: 'success',
            actorUserId: principal.userId,
            metadata: {
              rateId: rate.id,
              metal: input.metal,
              unit: input.unit,
              priceMinor: input.priceMinor,
            },
          },
          tx,
        );
        await this.outbox.enqueue(tx, 'pricing.reprice', { metal: input.metal });
        return this.rateViews(tx, RATE_HISTORY);
      },
    );
  }

  // ---- Rule pricing (sellers) ----

  async pricing(
    principal: Principal,
    access: StoreAccess,
    productId: string,
  ): Promise<VariantPricing[]> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: productId, storeId },
        select: {
          variants: { orderBy: { position: 'asc' }, select: { id: true, priceMinor: true } },
        },
      });
      if (!product) throw notFound();
      const ids = product.variants.map((v) => v.id);
      const rules = new Map(
        (await tx.pricingRule.findMany({ where: { storeId, variantId: { in: ids } } })).map((r) => [
          r.variantId,
          r,
        ]),
      );
      const quotes = await latestQuotes(tx, storeId, ids);
      return product.variants.map((v) => {
        const rule = rules.get(v.id);
        return {
          variantId: v.id,
          priceMinor: Number(v.priceMinor),
          rule: rule
            ? {
                enabled: rule.enabled,
                makingChargeMinor: Number(rule.makingChargeMinor),
                makingPerGramMinor: Number(rule.makingPerGramMinor),
                gemstoneValueMinor: Number(rule.gemstoneValueMinor),
                markupBps: rule.markupBps,
              }
            : null,
          quote: quotes.get(v.id) ?? null,
        };
      });
    });
  }

  /** Saves a variant's rule and recalculates its price straight away. */
  async setRule(
    principal: Principal,
    access: StoreAccess,
    productId: string,
    variantId: string,
    input: PricingRuleInput,
  ): Promise<VariantPricing[]> {
    const { storeId } = access;
    await this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const variant = await tx.productVariant.findFirst({
        where: { id: variantId, productId, storeId },
        select: { product: { select: { productType: true } } },
      });
      if (!variant) throw notFound();
      if (variant.product.productType !== 'FINE_JEWELLERY') {
        throw new AppException(
          'VALIDATION_FAILED',
          400,
          'Only fine jewellery follows metal rates',
          undefined,
          [{ path: 'enabled', message: 'Only fine jewellery follows metal rates' }],
        );
      }
      const data = {
        enabled: input.enabled,
        makingChargeMinor: BigInt(input.makingChargeMinor),
        makingPerGramMinor: BigInt(input.makingPerGramMinor),
        gemstoneValueMinor: BigInt(input.gemstoneValueMinor),
        markupBps: input.markupBps,
        updatedBy: principal.userId,
        updatedAt: new Date(),
      };
      await tx.pricingRule.upsert({
        where: { variantId },
        create: { variantId, storeId, ...data },
        update: data,
      });
      if (input.enabled)
        await requote(tx, storeId, { variantIds: [variantId] }, await quoteContext(tx));
    });
    return this.pricing(principal, access, productId);
  }

  // ---- Policies and trust (sellers) ----

  async policies(principal: Principal, access: StoreAccess): Promise<StorePolicies | null> {
    const row = await this.tenantDb.run(
      { userId: principal.userId, storeId: access.storeId },
      (tx) => tx.storePolicy.findUnique({ where: { storeId: access.storeId } }),
    );
    return row
      ? {
          returnsEn: row.returnsEn,
          returnsUr: row.returnsUr,
          deliveryEn: row.deliveryEn,
          deliveryUr: row.deliveryUr,
        }
      : null;
  }

  async savePolicies(
    principal: Principal,
    access: StoreAccess,
    input: StorePolicies,
  ): Promise<StorePolicies> {
    const { storeId } = access;
    await this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const data = {
        returnsEn: input.returnsEn,
        returnsUr: input.returnsUr || null,
        deliveryEn: input.deliveryEn,
        deliveryUr: input.deliveryUr || null,
        updatedBy: principal.userId,
        updatedAt: new Date(),
      };
      await tx.storePolicy.upsert({
        where: { storeId },
        create: { storeId, ...data },
        update: data,
      });
      await refreshTrust(tx, storeId);
    });
    return (await this.policies(principal, access)) ?? input;
  }

  /** The score as it stands now. A new snapshot is kept only when something changed. */
  async trust(principal: Principal, access: StoreAccess): Promise<TrustScore> {
    const score = await this.tenantDb.run(
      { userId: principal.userId, storeId: access.storeId },
      (tx) => refreshTrust(tx, access.storeId),
    );
    if (!score) throw notFound();
    return score;
  }

  // ---- Certificates and hallmarks ----

  async verifications(
    principal: Principal,
    access: StoreAccess,
    productId: string,
  ): Promise<VerificationRecord[]> {
    const rows = await this.tenantDb.run(
      { userId: principal.userId, storeId: access.storeId },
      (tx) =>
        tx.productVerification.findMany({
          where: { storeId: access.storeId, productId },
          orderBy: { createdAt: 'asc' },
        }),
    );
    return rows.map(verificationView);
  }

  async addVerification(
    principal: Principal,
    access: StoreAccess,
    productId: string,
    input: VerificationInput,
  ): Promise<VerificationRecord> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: productId, storeId },
        select: { id: true },
      });
      if (!product) throw notFound();
      if (input.fileId) {
        const file = await tx.storedFile.findFirst({
          where: { id: input.fileId, storeId, purpose: 'PRODUCT_VERIFICATION', deletedAt: null },
        });
        if (file?.status !== 'CLEAN') {
          throw new AppException('VALIDATION_FAILED', 400, 'Validation failed', undefined, [
            { path: 'fileId', message: 'The document is not ready, or did not pass the checks' },
          ]);
        }
      }
      const row = await tx.productVerification.create({
        data: {
          storeId,
          productId,
          kind: input.kind,
          issuer: input.issuer,
          number: input.number,
          issuedOn: input.issuedOn ? new Date(`${input.issuedOn}T00:00:00Z`) : null,
          fileId: input.fileId,
          createdBy: principal.userId,
        },
      });
      return verificationView(row);
    });
  }

  async removeVerification(
    principal: Principal,
    access: StoreAccess,
    productId: string,
    id: string,
  ) {
    const removed = await this.tenantDb.run(
      { userId: principal.userId, storeId: access.storeId },
      (tx) =>
        tx.productVerification.deleteMany({ where: { id, productId, storeId: access.storeId } }),
    );
    if (removed.count === 0) throw notFound();
  }

  /** Records with a document waiting for staff, oldest first. */
  async verificationQueue(principal: Principal): Promise<
    (VerificationRecord & {
      storeId: string;
      storeName: string;
      productTitle: string;
      fileId: string;
    })[]
  > {
    return this.tenantDb.platform(
      { userId: principal.userId, reason: 'verifications.queue' },
      async (tx) => {
        const rows = await tx.productVerification.findMany({
          where: { level: 'SELLER_DECLARED', fileId: { not: null }, rejectedNote: null },
          orderBy: { createdAt: 'asc' },
          take: QUEUE_SIZE,
          include: { store: { select: { name: true } } },
        });
        const titles = new Map(
          (
            await tx.product.findMany({
              where: { id: { in: rows.map((r) => r.productId) } },
              select: { id: true, titleEn: true },
            })
          ).map((p) => [p.id, p.titleEn]),
        );
        return rows.map((r) => ({
          ...verificationView(r),
          storeId: r.storeId,
          storeName: r.store.name,
          productTitle: titles.get(r.productId) ?? '',
          fileId: r.fileId ?? '',
        }));
      },
    );
  }

  async decideVerification(
    principal: Principal,
    id: string,
    input: VerificationDecision,
  ): Promise<VerificationRecord> {
    return this.tenantDb.platform(
      { userId: principal.userId, reason: `verifications.decide: ${input.decision}` },
      async (tx) => {
        const row = await tx.productVerification.findUnique({ where: { id } });
        if (!row) throw notFound();
        if (input.decision === 'DOCUMENT_REVIEWED' && !row.fileId) {
          throw new AppException('CONFLICT', 409, 'There is no document to review');
        }
        const updated = await tx.productVerification.update({
          where: { id },
          data:
            input.decision === 'REJECTED'
              ? {
                  rejectedNote: input.note,
                  reviewedBy: principal.userId,
                  reviewedAt: new Date(),
                  level: 'SELLER_DECLARED',
                }
              : {
                  level: input.decision,
                  rejectedNote: null,
                  reviewNote: input.note ?? null,
                  reviewedBy: principal.userId,
                  reviewedAt: new Date(),
                },
        });
        await this.audit.record(
          {
            action: 'verification.decided',
            outcome: 'success',
            actorUserId: principal.userId,
            metadata: { verificationId: id, storeId: row.storeId, decision: input.decision },
          },
          tx,
        );
        return verificationView(updated);
      },
    );
  }
}
