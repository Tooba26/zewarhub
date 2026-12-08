import { Injectable } from '@nestjs/common';
import {
  STYLE_FIELDS,
  measuredColourSchema,
  type StyleField,
  type StyleProfile,
  type StyleSource,
  type UpdateStyleProfile,
} from '@zewarhub/contracts';
import { z } from 'zod';
import type { Prisma, ProductStyleProfile } from '../../generated/prisma/client.js';
import type { Principal, StoreAccess } from '../../platform/auth/access.decorators.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { TenantDb, type TenantTx } from '../../platform/tenancy/tenant-db.js';

type OutboxWriter = Parameters<OutboxService['enqueue']>[0];

/**
 * Queues a draft of a product's style profile. Called in the same transaction as the change that
 * prompts it, so the draft never runs for a change that rolled back.
 */
export async function queueStyleProfile(
  outbox: OutboxService,
  tx: OutboxWriter,
  storeId: string,
  productId: string,
  force = false,
): Promise<void> {
  await outbox.enqueue(tx, 'ai.style-profile', { storeId, productId, force });
}

/** A seller can ask again once a draft has had this long to finish. */
const REDRAFT_WAIT_MS = 2 * 60 * 1000;

const measuredList = z.array(measuredColourSchema).catch([]);

const isField = (f: string): f is StyleField => (STYLE_FIELDS as readonly string[]).includes(f);

function record<T>(json: Prisma.JsonValue, check: (v: unknown) => v is T) {
  const out: Partial<Record<StyleField, T>> = {};
  if (json && typeof json === 'object' && !Array.isArray(json)) {
    for (const [key, value] of Object.entries(json)) {
      if (isField(key) && check(value)) out[key] = value;
    }
  }
  return out;
}

const isSource = (v: unknown): v is StyleSource =>
  v === 'RULES' || v === 'AI' || v === 'SELLER' || v === 'MEASURED';
const isNumber = (v: unknown): v is number => typeof v === 'number';

export function styleProfileView(productId: string, row: ProductStyleProfile | null): StyleProfile {
  if (!row) {
    return {
      productId,
      status: 'PENDING',
      pieceTypes: [],
      metalTone: null,
      styleFamily: null,
      heaviness: null,
      necklaceLength: null,
      earringType: null,
      occasions: [],
      stoneColours: [],
      sources: {},
      confidence: {},
      sellerFields: [],
      measuredColours: [],
      photosMeasured: 0,
      draftedAt: null,
      reviewedAt: null,
      version: 0,
    };
  }
  return {
    productId,
    status: row.status,
    pieceTypes: row.pieceTypes,
    metalTone: row.metalTone,
    styleFamily: row.styleFamily,
    heaviness: row.heaviness,
    necklaceLength: row.necklaceLength,
    earringType: row.earringType,
    occasions: row.occasions,
    stoneColours: row.stoneColours,
    sources: record(row.sources, isSource),
    confidence: record(row.confidence, isNumber),
    sellerFields: row.sellerFields.filter(isField),
    measuredColours: measuredList.parse(row.measuredColours),
    photosMeasured: row.photosMeasured,
    draftedAt: row.draftedAt?.toISOString() ?? null,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    version: row.version,
  };
}

function notFound() {
  return new AppException('NOT_FOUND', 404, 'Product not found');
}

function stale() {
  return new AppException(
    'CONFLICT',
    409,
    'Profile changed',
    'The style profile changed since you opened it. Reload to see the latest.',
  );
}

@Injectable()
export class StyleProfileService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
  ) {}

  private async product(tx: TenantTx, storeId: string, productId: string) {
    const product = await tx.product.findFirst({
      where: { id: productId, storeId },
      select: { id: true, status: true },
    });
    if (!product) throw notFound();
    return product;
  }

  async get(principal: Principal, access: StoreAccess, productId: string): Promise<StyleProfile> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      await this.product(tx, storeId, productId);
      const row = await tx.productStyleProfile.findFirst({ where: { productId, storeId } });
      return styleProfileView(productId, row);
    });
  }

  /**
   * The seller's corrections. Each field sent becomes the seller's and later drafts keep it.
   * Released fields go back to the AI, and a fresh draft is queued to refill them.
   */
  async update(
    principal: Principal,
    access: StoreAccess,
    productId: string,
    input: UpdateStyleProfile,
  ): Promise<StyleProfile> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const product = await this.product(tx, storeId, productId);
      if (product.status === 'ARCHIVED') {
        throw new AppException('CONFLICT', 409, 'Product archived');
      }
      const row = await tx.productStyleProfile.findFirst({ where: { productId, storeId } });
      if ((row?.version ?? 0) !== input.version) throw stale();

      const current = styleProfileView(productId, row);
      const sellerFields = new Set<StyleField>(current.sellerFields);
      let sources = { ...current.sources };
      const values: Record<string, unknown> = {};
      for (const field of STYLE_FIELDS) {
        const value = input[field];
        if (value === undefined) continue;
        values[field] = value;
        sellerFields.add(field);
        sources[field] = 'SELLER';
      }
      const released = input.release ?? [];
      for (const field of released) sellerFields.delete(field);
      sources = Object.fromEntries(
        Object.entries(sources).filter(([key]) => !released.includes(key as StyleField)),
      );
      const changed = [...Object.keys(values), ...released.map((f) => `-${f}`)];
      if (changed.length === 0) return current;

      const data = {
        ...values,
        sellerFields: [...sellerFields],
        sources: sources as Prisma.InputJsonValue,
        reviewedAt: new Date(),
        reviewedBy: principal.userId,
        updatedAt: new Date(),
      };
      if (row) {
        const saved = await tx.productStyleProfile.updateMany({
          where: { productId, storeId, version: input.version },
          data: { ...data, version: input.version + 1 },
        });
        if (saved.count !== 1) throw stale();
      } else {
        await tx.productStyleProfile.create({
          data: { productId, storeId, status: 'DRAFTED', ...data, version: 1 },
        });
      }
      if (released.length > 0) await queueStyleProfile(this.outbox, tx, storeId, productId, true);
      await this.audit.record(
        {
          action: 'catalog.style_profile.update',
          outcome: 'success',
          actorUserId: principal.userId,
          metadata: { storeId, productId, fields: changed.join(',') },
        },
        tx,
      );
      const updated = await tx.productStyleProfile.findFirst({ where: { productId, storeId } });
      return styleProfileView(productId, updated);
    });
  }

  /** Drafts again now, even if nothing changed. The seller's fields are still kept. */
  async redraft(
    principal: Principal,
    access: StoreAccess,
    productId: string,
  ): Promise<StyleProfile> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const product = await this.product(tx, storeId, productId);
      if (product.status === 'ARCHIVED') {
        throw new AppException('CONFLICT', 409, 'Product archived');
      }
      const row = await tx.productStyleProfile.findFirst({ where: { productId, storeId } });
      if (row?.status === 'PENDING' && Date.now() - row.updatedAt.getTime() < REDRAFT_WAIT_MS) {
        throw new AppException(
          'CONFLICT',
          409,
          'Already drafting',
          'A draft is on its way. It usually takes under a minute.',
        );
      }
      const saved = row
        ? await tx.productStyleProfile.update({
            where: { productId },
            data: { status: 'PENDING', updatedAt: new Date(), version: { increment: 1 } },
          })
        : await tx.productStyleProfile.create({ data: { productId, storeId, version: 1 } });
      await queueStyleProfile(this.outbox, tx, storeId, productId, true);
      await this.audit.record(
        {
          action: 'catalog.style_profile.redraft',
          outcome: 'success',
          actorUserId: principal.userId,
          metadata: { storeId, productId },
        },
        tx,
      );
      return styleProfileView(productId, saved);
    });
  }
}
