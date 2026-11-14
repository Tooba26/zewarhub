import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  disclosureMismatch,
  EDITABLE_PRODUCT_STATUSES,
  isVideoType,
  MAX_MEDIA_PER_PRODUCT,
  MAX_VIDEOS_PER_PRODUCT,
  maxBytesFor,
  suggestedDisclosure,
  type CreateMediaUpload,
  type MediaItem,
  type MediaUploadTicket,
  type ReorderMedia,
  type UpdateMedia,
} from '@zewarhub/contracts';
import type { Principal, StoreAccess } from '../../platform/auth/access.decorators.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { StorageService } from '../../platform/storage/storage.service.js';
import { TenantDb, type TenantTx } from '../../platform/tenancy/tenant-db.js';
import { cleanFileName } from '../documents/documents.service.js';
import { MEDIA_INCLUDE, MediaView, mediaQuarantineKey, signalsOf } from './media-view.js';

const UPLOAD_WINDOW_SECONDS = 10 * 60;

const notFound = () => new AppException('NOT_FOUND', 404, 'Not found');

@Injectable()
export class MediaService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly storage: StorageService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly view: MediaView,
  ) {}

  /** The product, locked so that two uploads at once cannot take the same place or pass a limit. */
  private async editableProduct(tx: TenantTx, storeId: string, productId: string) {
    const rows = await tx.$queryRaw<{ status: string }[]>`
      SELECT status::text AS status FROM products
      WHERE id = ${productId}::uuid AND store_id = ${storeId}::uuid
      FOR UPDATE`;
    const product = rows[0];
    if (!product) throw notFound();
    if (!(EDITABLE_PRODUCT_STATUSES as readonly string[]).includes(product.status)) {
      throw new AppException('CONFLICT', 409, 'Product archived', 'Restore this product first.');
    }
    return product;
  }

  async createUpload(
    principal: Principal,
    access: StoreAccess,
    productId: string,
    input: CreateMediaUpload,
  ): Promise<MediaUploadTicket> {
    const { storeId } = access;
    const mediaId = randomUUID();
    const video = isVideoType(input.contentType);
    await this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      await this.editableProduct(tx, storeId, productId);
      // Abandoned uploads stop counting once their signed form has expired.
      const live = await tx.mediaAsset.findMany({
        where: {
          productId,
          storeId,
          removedAt: null,
          OR: [
            { status: { in: ['PROCESSING', 'READY'] } },
            {
              status: 'AWAITING_UPLOAD',
              createdAt: { gte: new Date(Date.now() - UPLOAD_WINDOW_SECONDS * 1000) },
            },
          ],
        },
        select: { kind: true },
      });
      if (live.length >= MAX_MEDIA_PER_PRODUCT) {
        throw new AppException(
          'CONFLICT',
          409,
          'Too many files',
          `A product can have up to ${String(MAX_MEDIA_PER_PRODUCT)} photos and videos.`,
        );
      }
      if (video && live.filter((m) => m.kind === 'VIDEO').length >= MAX_VIDEOS_PER_PRODUCT) {
        throw new AppException(
          'CONFLICT',
          409,
          'Too many videos',
          `A product can have up to ${String(MAX_VIDEOS_PER_PRODUCT)} videos.`,
        );
      }
      const last = await tx.mediaAsset.aggregate({
        where: { productId, storeId },
        _max: { position: true },
      });
      await tx.mediaAsset.create({
        data: {
          id: mediaId,
          storeId,
          productId,
          uploadedBy: principal.userId,
          kind: video ? 'VIDEO' : 'IMAGE',
          fileName: cleanFileName(input.fileName),
          declaredType: input.contentType,
          sizeBytes: input.sizeBytes,
          position: (last._max.position ?? -1) + 1,
          aiDisclosure: input.aiDisclosure,
        },
      });
    });
    const post = await this.storage.presignUpload(
      mediaQuarantineKey(storeId, mediaId),
      input.contentType,
      Math.min(input.sizeBytes, maxBytesFor(input.contentType)),
      UPLOAD_WINDOW_SECONDS,
    );
    return {
      mediaId,
      url: post.url,
      fields: post.fields,
      expiresAt: new Date(Date.now() + UPLOAD_WINDOW_SECONDS * 1000).toISOString(),
    };
  }

  /** Called after the browser's upload. The file is checked and processed in the background. */
  async completeUpload(
    principal: Principal,
    access: StoreAccess,
    productId: string,
    mediaId: string,
  ): Promise<MediaItem> {
    const { storeId } = access;
    const size = await this.storage.size('quarantine', mediaQuarantineKey(storeId, mediaId));
    const row = await this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const media = await tx.mediaAsset.findFirst({
        where: { id: mediaId, productId, storeId, removedAt: null },
      });
      if (!media) throw notFound();
      if (media.status === 'AWAITING_UPLOAD') {
        if (size === null) {
          throw new AppException('CONFLICT', 409, 'Upload not received', 'Upload the file first.');
        }
        if (size > media.sizeBytes) {
          await tx.mediaAsset.update({
            where: { id: mediaId },
            data: { status: 'REJECTED', rejectReason: 'TOO_LARGE', processedAt: new Date() },
          });
          await this.storage.remove('quarantine', mediaQuarantineKey(storeId, mediaId));
        } else {
          await tx.mediaAsset.update({ where: { id: mediaId }, data: { status: 'PROCESSING' } });
          await this.outbox.enqueue(tx, 'media.uploaded', { mediaId, storeId });
          await this.audit.record(
            {
              action: 'media.uploaded',
              outcome: 'success',
              actorUserId: principal.userId,
              metadata: { storeId, productId, mediaId, sizeBytes: size },
            },
            tx,
          );
        }
      }
      return tx.mediaAsset.findUniqueOrThrow({ where: { id: mediaId }, include: MEDIA_INCLUDE });
    });
    return this.view.item(row);
  }

  async list(principal: Principal, access: StoreAccess, productId: string): Promise<MediaItem[]> {
    const { storeId } = access;
    const rows = await this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const exists = await tx.product.count({ where: { id: productId, storeId } });
      if (!exists) throw notFound();
      return tx.mediaAsset.findMany({
        where: { productId, storeId, removedAt: null, status: { not: 'AWAITING_UPLOAD' } },
        orderBy: { position: 'asc' },
        include: MEDIA_INCLUDE,
      });
    });
    return this.view.items(rows);
  }

  async get(
    principal: Principal,
    access: StoreAccess,
    productId: string,
    mediaId: string,
  ): Promise<MediaItem> {
    const { storeId } = access;
    const row = await this.tenantDb.run({ userId: principal.userId, storeId }, (tx) =>
      tx.mediaAsset.findFirst({
        where: { id: mediaId, productId, storeId, removedAt: null },
        include: MEDIA_INCLUDE,
      }),
    );
    if (!row) throw notFound();
    return this.view.item(row);
  }

  async update(
    principal: Principal,
    access: StoreAccess,
    productId: string,
    mediaId: string,
    input: UpdateMedia,
  ): Promise<MediaItem> {
    const { storeId } = access;
    const row = await this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      await this.editableProduct(tx, storeId, productId);
      const media = await tx.mediaAsset.findFirst({
        where: { id: mediaId, productId, storeId, removedAt: null },
        include: { signals: true, disputes: { orderBy: { openedAt: 'desc' }, take: 1 } },
      });
      if (!media) throw notFound();
      const next = input.aiDisclosure;
      const latest = media.disputes[0];
      // Staff corrected this disclosure; the seller cannot lower it again.
      if (
        next &&
        latest?.status === 'UPHELD' &&
        latest.corrected &&
        disclosureMismatch(next, latest.corrected)
      ) {
        throw new AppException(
          'CONFLICT',
          409,
          'Decided by staff',
          'ZewarHub staff reviewed this answer. It cannot be changed to say less AI was used.',
        );
      }
      await tx.mediaAsset.update({
        where: { id: mediaId },
        data: {
          ...(input.aiDisclosure ? { aiDisclosure: input.aiDisclosure } : {}),
          ...(input.altEn !== undefined ? { altEn: input.altEn } : {}),
          ...(input.altUr !== undefined ? { altUr: input.altUr } : {}),
        },
      });
      if (input.aiDisclosure && input.aiDisclosure !== media.aiDisclosure) {
        await this.audit.record(
          {
            action: 'media.disclosure_changed',
            outcome: 'success',
            actorUserId: principal.userId,
            metadata: {
              storeId,
              productId,
              mediaId,
              from: media.aiDisclosure,
              to: input.aiDisclosure,
            },
          },
          tx,
        );
        // Changing the answer to contradict the signals opens a dispute, as on upload.
        const suggested = suggestedDisclosure(signalsOf(media));
        if (
          suggested &&
          disclosureMismatch(input.aiDisclosure, suggested) &&
          latest?.status !== 'OPEN'
        ) {
          await tx.aiDisclosureDispute.create({
            data: { storeId, mediaId, declared: input.aiDisclosure, suggested },
          });
        }
      }
      return tx.mediaAsset.findUniqueOrThrow({ where: { id: mediaId }, include: MEDIA_INCLUDE });
    });
    return this.view.item(row);
  }

  /** Puts the product's media in the given order. The list must name each piece exactly once. */
  async reorder(
    principal: Principal,
    access: StoreAccess,
    productId: string,
    input: ReorderMedia,
  ): Promise<MediaItem[]> {
    const { storeId } = access;
    const rows = await this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      await this.editableProduct(tx, storeId, productId);
      const current = await tx.mediaAsset.findMany({
        where: { productId, storeId, removedAt: null, status: { not: 'AWAITING_UPLOAD' } },
        select: { id: true },
      });
      const wanted = new Set(input.order);
      if (
        wanted.size !== input.order.length ||
        wanted.size !== current.length ||
        current.some((m) => !wanted.has(m.id))
      ) {
        throw new AppException(
          'CONFLICT',
          409,
          'Media changed',
          'The photos changed while you were ordering them. Reload and try again.',
        );
      }
      for (const [position, id] of input.order.entries()) {
        await tx.mediaAsset.updateMany({ where: { id, storeId }, data: { position } });
      }
      return tx.mediaAsset.findMany({
        where: { productId, storeId, removedAt: null, status: { not: 'AWAITING_UPLOAD' } },
        orderBy: { position: 'asc' },
        include: MEDIA_INCLUDE,
      });
    });
    return this.view.items(rows);
  }

  /**
   * Removes a photo or video. The record stays, marked as removed, for disputes and the audit trail;
   * the stored files are deleted. A published product keeps at least one photo.
   */
  async remove(
    principal: Principal,
    access: StoreAccess,
    productId: string,
    mediaId: string,
  ): Promise<void> {
    const { storeId } = access;
    const keys = await this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const product = await this.editableProduct(tx, storeId, productId);
      const media = await tx.mediaAsset.findFirst({
        where: { id: mediaId, productId, storeId, removedAt: null },
        include: { renditions: true },
      });
      if (!media) throw notFound();
      if (product.status === 'PUBLISHED' && media.kind === 'IMAGE' && media.status === 'READY') {
        const others = await tx.mediaAsset.count({
          where: {
            productId,
            storeId,
            removedAt: null,
            kind: 'IMAGE',
            status: 'READY',
            id: { not: mediaId },
          },
        });
        if (others === 0) {
          throw new AppException(
            'PUBLISH_BLOCKED',
            422,
            'Live product incomplete',
            'A published product needs at least one photo. Add another first, or unpublish it.',
            [{ path: 'IMAGES', message: 'Not done' }],
          );
        }
      }
      await tx.mediaAsset.update({ where: { id: mediaId }, data: { removedAt: new Date() } });
      await tx.mediaRendition.deleteMany({ where: { mediaId, storeId } });
      await this.audit.record(
        {
          action: 'media.removed',
          outcome: 'success',
          actorUserId: principal.userId,
          metadata: { storeId, productId, mediaId },
        },
        tx,
      );
      return media.renditions.map((r) => r.storageKey);
    });
    await Promise.allSettled([
      ...keys.map((key) => this.storage.remove('private', key)),
      this.storage.remove('quarantine', mediaQuarantineKey(storeId, mediaId)),
    ]);
  }
}
