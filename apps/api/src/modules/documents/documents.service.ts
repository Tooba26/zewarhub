import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  EDITABLE_STATUSES,
  MAX_DOCUMENT_BYTES,
  type CreateUpload,
  type DownloadLink,
  type FileSummary,
  type RejectReason,
  type UploadTicket,
} from '@zewarhub/contracts';
import type { Principal, StoreAccess } from '../../platform/auth/access.decorators.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { InjectEnv } from '../../platform/config/config.module.js';
import type { Env } from '../../platform/config/env.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { StorageService } from '../../platform/storage/storage.service.js';
import { TenantDb, type TenantTx } from '../../platform/tenancy/tenant-db.js';

const UPLOAD_WINDOW_SECONDS = 5 * 60;

export const quarantineKey = (storeId: string, fileId: string) => `${storeId}/${fileId}`;
export const documentKey = (storeId: string, fileId: string) => `documents/${storeId}/${fileId}`;

/** A name for display only. It never becomes part of a storage path. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const cleaned = base
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/["<>|?*:]/g, '_')
    .trim()
    .slice(0, 200);
  return cleaned || 'document';
}

type FileRow = Awaited<ReturnType<TenantTx['storedFile']['findFirstOrThrow']>>;

function summary(row: FileRow, locked = false): FileSummary {
  return {
    id: row.id,
    fileName: row.fileName,
    contentType: row.declaredType,
    sizeBytes: row.sizeBytes,
    status: row.status,
    rejectReason: (row.rejectReason as RejectReason | null) ?? null,
    createdAt: row.createdAt.toISOString(),
    locked,
  };
}

/**
 * Files attached to an application are evidence while ZewarHub has it: from submission until it
 * comes back to the seller. They can be removed again once the application is editable.
 */
async function lockedFileIds(tx: TenantTx, storeId: string): Promise<Set<string>> {
  const store = await tx.store.findUniqueOrThrow({
    where: { id: storeId },
    select: { status: true },
  });
  if (EDITABLE_STATUSES.includes(store.status)) return new Set();
  const attached = await tx.applicationDocument.findMany({
    where: { storeId },
    select: { fileId: true },
  });
  return new Set(attached.map((a) => a.fileId));
}

@Injectable()
export class DocumentsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly storage: StorageService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    @InjectEnv() private readonly env: Env,
  ) {}

  async createUpload(
    principal: Principal,
    access: StoreAccess,
    input: CreateUpload,
  ): Promise<UploadTicket> {
    const fileId = randomUUID();
    await this.tenantDb.run({ userId: principal.userId, storeId: access.storeId }, (tx) =>
      tx.storedFile.create({
        data: {
          id: fileId,
          storeId: access.storeId,
          uploadedBy: principal.userId,
          purpose: input.purpose,
          fileName: cleanFileName(input.fileName),
          declaredType: input.contentType,
          sizeBytes: input.sizeBytes,
        },
      }),
    );
    const post = await this.storage.presignUpload(
      quarantineKey(access.storeId, fileId),
      input.contentType,
      // Never more than the size the uploader declared, and never more than the global limit.
      Math.min(input.sizeBytes, MAX_DOCUMENT_BYTES),
      UPLOAD_WINDOW_SECONDS,
    );
    return {
      fileId,
      url: post.url,
      fields: post.fields,
      expiresAt: new Date(Date.now() + UPLOAD_WINDOW_SECONDS * 1000).toISOString(),
    };
  }

  /** Called after the browser's upload. Queues the file for checking; it is unusable until then. */
  async completeUpload(principal: Principal, access: StoreAccess, fileId: string) {
    const size = await this.storage.size('quarantine', quarantineKey(access.storeId, fileId));
    return this.tenantDb.run({ userId: principal.userId, storeId: access.storeId }, async (tx) => {
      const file = await tx.storedFile.findFirst({
        where: { id: fileId, storeId: access.storeId, deletedAt: null },
      });
      if (!file) throw new AppException('NOT_FOUND', 404, 'Not found');
      if (file.status !== 'AWAITING_UPLOAD') return summary(file);
      if (size === null) {
        throw new AppException('CONFLICT', 409, 'Upload not received', 'Upload the file first.');
      }
      // Not every storage provider enforces the signed size limit, so it is checked here too.
      if (size > file.sizeBytes) {
        const rejected = await tx.storedFile.update({
          where: { id: fileId },
          data: { status: 'REJECTED', rejectReason: 'TOO_LARGE', scannedAt: new Date() },
        });
        await this.storage.remove('quarantine', quarantineKey(access.storeId, fileId));
        return summary(rejected);
      }
      const updated = await tx.storedFile.update({
        where: { id: fileId },
        data: { status: 'SCANNING' },
      });
      await this.outbox.enqueue(tx, 'file.uploaded', { fileId, storeId: access.storeId });
      await this.audit.record(
        {
          action: 'file.uploaded',
          outcome: 'success',
          actorUserId: principal.userId,
          metadata: { storeId: access.storeId, fileId, sizeBytes: size },
        },
        tx,
      );
      return summary(updated);
    });
  }

  async list(principal: Principal, access: StoreAccess): Promise<FileSummary[]> {
    const [rows, locked] = await this.tenantDb.run(
      { userId: principal.userId, storeId: access.storeId },
      (tx) =>
        Promise.all([
          tx.storedFile.findMany({
            // Certificate scans belong to their products and are listed there.
            where: {
              storeId: access.storeId,
              purpose: 'VERIFICATION_DOCUMENT',
              status: { not: 'AWAITING_UPLOAD' },
              deletedAt: null,
            },
            orderBy: { createdAt: 'desc' },
            take: 100,
          }),
          lockedFileIds(tx, access.storeId),
        ]),
    );
    return rows.map((row) => summary(row, locked.has(row.id)));
  }

  async get(principal: Principal, access: StoreAccess, fileId: string): Promise<FileSummary> {
    const [row, locked] = await this.tenantDb.run(
      { userId: principal.userId, storeId: access.storeId },
      (tx) =>
        Promise.all([
          tx.storedFile.findFirst({
            where: { id: fileId, storeId: access.storeId, deletedAt: null },
          }),
          lockedFileIds(tx, access.storeId),
        ]),
    );
    if (!row) throw new AppException('NOT_FOUND', 404, 'Not found');
    return summary(row, locked.has(row.id));
  }

  /**
   * Removes a document. The stored bytes are deleted; the record is kept, marked as removed, so the
   * audit trail and access log still make sense.
   */
  async remove(principal: Principal, access: StoreAccess, fileId: string): Promise<void> {
    const file = await this.tenantDb.run(
      { userId: principal.userId, storeId: access.storeId },
      async (tx) => {
        const found = await tx.storedFile.findFirst({
          where: { id: fileId, storeId: access.storeId, deletedAt: null },
        });
        if (!found) throw new AppException('NOT_FOUND', 404, 'Not found');
        if ((await lockedFileIds(tx, access.storeId)).has(fileId)) {
          throw new AppException(
            'CONFLICT',
            409,
            'Document in review',
            'This document is part of an application under review, so it cannot be removed now.',
          );
        }
        await tx.storedFile.update({ where: { id: fileId }, data: { deletedAt: new Date() } });
        // A removed file no longer counts as an application document.
        await tx.applicationDocument.deleteMany({ where: { storeId: access.storeId, fileId } });
        await this.audit.record(
          {
            action: 'file.removed',
            outcome: 'success',
            actorUserId: principal.userId,
            metadata: { storeId: access.storeId, fileId, status: found.status },
          },
          tx,
        );
        return found;
      },
    );
    // After the record is marked, so a failure here never leaves a readable file behind a removed
    // record. A leftover object is unreachable, because links need a record that is not removed.
    await this.storage.remove('quarantine', quarantineKey(access.storeId, fileId));
    if (file.storageKey) await this.storage.remove('private', file.storageKey);
  }

  /** A link valid for a minute or so, recorded in the access log in the same transaction. */
  async ownerLink(
    principal: Principal,
    access: StoreAccess,
    fileId: string,
    ipAddress: string | undefined,
  ): Promise<DownloadLink> {
    return this.tenantDb.run({ userId: principal.userId, storeId: access.storeId }, async (tx) => {
      const file = await tx.storedFile.findFirst({
        where: { id: fileId, storeId: access.storeId, deletedAt: null },
      });
      return this.issueLink(tx, file, principal.userId, 'owner', ipAddress);
    });
  }

  /** Platform staff, through the audited cross-store path, with a stated reason. */
  async staffLink(
    principal: Principal,
    storeId: string,
    fileId: string,
    reason: string,
    ipAddress: string | undefined,
    requestId: string | undefined,
  ): Promise<DownloadLink> {
    return this.tenantDb.platform(
      { userId: principal.userId, reason: `document.view: ${reason}`, requestId },
      async (tx) => {
        const file = await tx.storedFile.findFirst({
          where: { id: fileId, storeId, deletedAt: null },
        });
        return this.issueLink(tx, file, principal.userId, `staff: ${reason}`, ipAddress);
      },
    );
  }

  private async issueLink(
    tx: TenantTx,
    file: FileRow | null,
    userId: string,
    reason: string,
    ipAddress: string | undefined,
  ): Promise<DownloadLink> {
    if (!file) throw new AppException('NOT_FOUND', 404, 'Not found');
    // Only checked files ever leave storage. Pending and rejected files have no link at all.
    if (file.status !== 'CLEAN' || !file.storageKey) {
      throw new AppException('CONFLICT', 409, 'Not available', 'This file has not passed checks.');
    }
    await tx.documentAccessLog.create({
      data: {
        fileId: file.id,
        storeId: file.storeId,
        accessedBy: userId,
        reason,
        ipAddress: ipAddress ?? null,
      },
    });
    const seconds = this.env.DOCUMENT_LINK_SECONDS;
    const url = await this.storage.presignDownload(
      'private',
      file.storageKey,
      file.fileName,
      file.detectedType ?? file.declaredType,
      seconds,
    );
    return { url, expiresAt: new Date(Date.now() + seconds * 1000).toISOString() };
  }
}
