import { Injectable } from '@nestjs/common';
import {
  EDITABLE_PRODUCT_STATUSES,
  TRY_ON_UPLOAD_TYPE,
  type CreateTryOn,
  type PublicTryOn,
  type TryOnAsset,
  type TryOnRejectReason,
  type TryOnTicket,
} from '@zewarhub/contracts';
import type { TryOnAsset as TryOnRow } from '../../generated/prisma/client.js';
import type { Principal, StoreAccess } from '../../platform/auth/access.decorators.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { StorageService } from '../../platform/storage/storage.service.js';
import { TenantDb, type TenantTx } from '../../platform/tenancy/tenant-db.js';
import { TRY_ON_TYPE, TRY_ON_VIEW_SECONDS, tryOnKey, tryOnQuarantineKey } from './try-on-keys.js';

const UPLOAD_WINDOW_SECONDS = 10 * 60;

const notFound = () => new AppException('NOT_FOUND', 404, 'Not found');

/** Reads try-on images for customers. Shared with the storefront and outfit matching. */
@Injectable()
export class TryOnView {
  constructor(private readonly storage: StorageService) {}

  async link(row: Pick<TryOnRow, 'status' | 'storageKey'>): Promise<string | null> {
    if (row.status !== 'READY' || !row.storageKey) return null;
    return this.storage.presignView('private', row.storageKey, TRY_ON_TYPE, TRY_ON_VIEW_SECONDS);
  }

  /** Ready try-on images for some of one store's products. The caller is in that store's scope. */
  async ready(tx: TenantTx, storeId: string, productIds: string[]) {
    const found = new Map<string, PublicTryOn>();
    if (productIds.length === 0) return found;
    const rows = await tx.tryOnAsset.findMany({
      where: { storeId, productId: { in: productIds }, status: 'READY' },
    });
    for (const row of rows) {
      const url = await this.link(row);
      if (!url || row.widthMm === null || row.heightMm === null) continue;
      found.set(row.productId, {
        kind: row.kind,
        url,
        widthMm: row.widthMm,
        heightMm: row.heightMm,
      });
    }
    return found;
  }
}

@Injectable()
export class TryOnService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly storage: StorageService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly view: TryOnView,
  ) {}

  private async item(row: TryOnRow): Promise<TryOnAsset> {
    return {
      kind: row.kind,
      status: row.status,
      rejectReason: (row.rejectReason as TryOnRejectReason | null) ?? null,
      longSideMm: row.longSideMm,
      widthMm: row.widthMm,
      heightMm: row.heightMm,
      url: await this.view.link(row),
    };
  }

  private async product(tx: TenantTx, storeId: string, productId: string, forWrite = false) {
    const product = await tx.product.findFirst({
      where: { id: productId, storeId },
      select: { status: true },
    });
    if (!product) throw notFound();
    if (forWrite && !(EDITABLE_PRODUCT_STATUSES as readonly string[]).includes(product.status)) {
      throw new AppException('CONFLICT', 409, 'Product archived', 'Restore this product first.');
    }
  }

  async get(
    principal: Principal,
    access: StoreAccess,
    productId: string,
  ): Promise<TryOnAsset | null> {
    const { storeId } = access;
    const row = await this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      await this.product(tx, storeId, productId);
      return tx.tryOnAsset.findFirst({ where: { productId, storeId } });
    });
    return row ? this.item(row) : null;
  }

  /** Starts an upload. It replaces any image the piece already has. */
  async create(
    principal: Principal,
    access: StoreAccess,
    productId: string,
    input: CreateTryOn,
  ): Promise<TryOnTicket> {
    const { storeId } = access;
    await this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      await this.product(tx, storeId, productId, true);
      const fresh = {
        kind: input.kind,
        longSideMm: input.longSideMm,
        sizeBytes: input.sizeBytes,
        uploadedBy: principal.userId,
        status: 'AWAITING_UPLOAD' as const,
        rejectReason: null,
        widthMm: null,
        heightMm: null,
        width: null,
        height: null,
        storageKey: null,
        processedAt: null,
        createdAt: new Date(),
      };
      await tx.tryOnAsset.upsert({
        where: { productId },
        create: { productId, storeId, ...fresh },
        update: fresh,
      });
    });
    // The old image stops being shown at once, so it goes now rather than when the new one lands.
    await this.storage.remove('private', tryOnKey(storeId, productId));
    const post = await this.storage.presignUpload(
      tryOnQuarantineKey(storeId, productId),
      TRY_ON_UPLOAD_TYPE,
      input.sizeBytes,
      UPLOAD_WINDOW_SECONDS,
    );
    return {
      url: post.url,
      fields: post.fields,
      expiresAt: new Date(Date.now() + UPLOAD_WINDOW_SECONDS * 1000).toISOString(),
    };
  }

  /** Called after the browser's upload. The image is checked in the background. */
  async complete(
    principal: Principal,
    access: StoreAccess,
    productId: string,
  ): Promise<TryOnAsset> {
    const { storeId } = access;
    const size = await this.storage.size('quarantine', tryOnQuarantineKey(storeId, productId));
    const row = await this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const asset = await tx.tryOnAsset.findFirst({ where: { productId, storeId } });
      if (!asset) throw notFound();
      if (asset.status !== 'AWAITING_UPLOAD') return asset;
      if (size === null) {
        throw new AppException('CONFLICT', 409, 'Not uploaded', 'The image has not arrived yet.');
      }
      const updated = await tx.tryOnAsset.update({
        where: { productId },
        data: { status: 'PROCESSING' },
      });
      await this.outbox.enqueue(tx, 'media.try-on', { productId, storeId });
      await this.audit.record(
        {
          action: 'try_on.uploaded',
          outcome: 'success',
          actorUserId: principal.userId,
          metadata: { storeId, productId, kind: asset.kind },
        },
        tx,
      );
      return updated;
    });
    return this.item(row);
  }

  async remove(principal: Principal, access: StoreAccess, productId: string): Promise<void> {
    const { storeId } = access;
    await this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const gone = await tx.tryOnAsset.deleteMany({ where: { productId, storeId } });
      if (gone.count === 0) throw notFound();
      await this.audit.record(
        {
          action: 'try_on.removed',
          outcome: 'success',
          actorUserId: principal.userId,
          metadata: { storeId, productId },
        },
        tx,
      );
    });
    await this.storage.remove('private', tryOnKey(storeId, productId));
    await this.storage.remove('quarantine', tryOnQuarantineKey(storeId, productId));
  }
}
