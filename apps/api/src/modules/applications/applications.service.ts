import { Injectable } from '@nestjs/common';
import {
  APPLICATION_FIELD_KEYS,
  EDITABLE_STATUSES,
  type Application,
  type ApplicationDocument,
  type ApplicationValues,
  type SensitiveField,
  type SubmissionSnapshot,
  type SubmitApplication,
  type UpdateApplication,
} from '@zewarhub/contracts';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Principal, StoreAccess } from '../../platform/auth/access.decorators.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { FieldCrypto } from '../../platform/crypto/field-crypto.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { TenantDb, type TenantTx } from '../../platform/tenancy/tenant-db.js';
import { appealView, latestDecision } from './appeals.service.js';
import { applicationIssues, digitsOnly, EMPTY_VALUES } from './application-rules.js';
import { StoreWorkflow } from './workflow.js';

type ApplicationRow = NonNullable<Awaited<ReturnType<TenantTx['storeApplication']['findUnique']>>>;

export function valuesOf(row: ApplicationRow | null): ApplicationValues {
  if (!row) return { ...EMPTY_VALUES };
  return {
    storeTypes: row.storeTypes.length ? row.storeTypes : null,
    legalName: row.legalName,
    businessKind: row.businessKind,
    description: row.description,
    yearsInBusiness: row.yearsInBusiness,
    province: row.province,
    city: row.city,
    addressLine: row.addressLine,
    hasPhysicalShop: row.hasPhysicalShop,
    contactPhone: row.contactPhone,
    contactEmail: row.contactEmail,
    website: row.website,
    instagram: row.instagram,
    facebook: row.facebook,
  };
}

/** The sensitive-field context binds each ciphertext to its store and field. */
export const sealContext = (storeId: string, field: SensitiveField) => `${storeId}:${field}`;

const notEditable = () =>
  new AppException(
    'CONFLICT',
    409,
    'Application locked',
    'The application is with ZewarHub for review and cannot be changed now.',
  );

const staleVersion = () =>
  new AppException(
    'CONFLICT',
    409,
    'Application changed',
    'This application was changed somewhere else. Reload to see the latest version.',
  );

@Injectable()
export class ApplicationsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly crypto: FieldCrypto,
    private readonly audit: AuditService,
    private readonly workflow: StoreWorkflow,
    private readonly outbox: OutboxService,
  ) {}

  async get(principal: Principal, access: StoreAccess): Promise<Application> {
    return this.tenantDb.run({ userId: principal.userId, storeId: access.storeId }, (tx) =>
      this.load(tx, principal, access.storeId),
    );
  }

  async update(
    principal: Principal,
    access: StoreAccess,
    input: UpdateApplication,
  ): Promise<Application> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const store = await tx.store.findUniqueOrThrow({ where: { id: storeId } });
      if (!EDITABLE_STATUSES.includes(store.status)) throw notEditable();

      const current = await tx.storeApplication.findUnique({ where: { storeId } });
      if ((current?.version ?? 0) !== input.version) throw staleVersion();

      const fields: Record<string, unknown> = {};
      const changed: string[] = [];
      for (const key of APPLICATION_FIELD_KEYS) {
        const value = input[key];
        if (value === undefined) continue;
        changed.push(key);
        // An empty list clears the store types; every other field clears to null.
        fields[key] = key === 'storeTypes' ? (value ?? []) : value;
      }

      const version = input.version + 1;
      if (current) {
        const saved = await tx.storeApplication.updateMany({
          where: { storeId, version: input.version },
          data: { ...fields, version, updatedBy: principal.userId },
        });
        if (saved.count !== 1) throw staleVersion();
      } else {
        await tx.storeApplication.create({
          data: {
            storeTypes: [store.storeType],
            ...fields,
            storeId,
            version,
            updatedBy: principal.userId,
          },
        });
      }

      if (input.cnic !== undefined) {
        await this.saveSensitive(tx, principal, storeId, 'CNIC', input.cnic);
        changed.push('cnic');
      }
      if (input.ntn !== undefined) {
        await this.saveSensitive(tx, principal, storeId, 'NTN', input.ntn);
        changed.push('ntn');
      }
      if (input.documents !== undefined) {
        await this.saveDocuments(tx, storeId, input.documents);
        changed.push('documents');
      }

      // Field names only. Values are personal data and stay out of the audit log.
      await this.audit.record(
        {
          action: 'application.updated',
          outcome: 'success',
          actorUserId: principal.userId,
          metadata: { storeId, fields: changed.join(',') },
        },
        tx,
      );
      return this.load(tx, principal, storeId);
    });
  }

  async submit(
    principal: Principal,
    access: StoreAccess,
    input: SubmitApplication,
  ): Promise<Application> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const store = await tx.store.findUniqueOrThrow({ where: { id: storeId } });
      if (!EDITABLE_STATUSES.includes(store.status)) throw notEditable();
      const row = await tx.storeApplication.findUnique({ where: { storeId } });
      if ((row?.version ?? 0) !== input.version) throw staleVersion();

      const values = valuesOf(row);
      const sensitive = await tx.storeSensitiveField.findMany({ where: { storeId } });
      const documents = await this.documents(tx, storeId);
      const issues = applicationIssues({
        values,
        hasCnic: sensitive.some((s) => s.field === 'CNIC'),
        phoneVerified: principal.phoneNumberVerified,
        documents,
      });
      if (issues.length) {
        throw new AppException(
          'APPLICATION_INCOMPLETE',
          422,
          'Application incomplete',
          'Some details are still needed before this application can be submitted.',
          issues.map((path) => ({ path, message: 'required' })),
        );
      }

      const files = await tx.storedFile.findMany({
        where: { id: { in: documents.map((d) => d.fileId) }, storeId },
        select: { id: true, sha256: true },
      });
      const snapshot: SubmissionSnapshot = {
        fields: values,
        cnicLast4: sensitive.find((s) => s.field === 'CNIC')?.last4 ?? null,
        ntnLast4: sensitive.find((s) => s.field === 'NTN')?.last4 ?? null,
        documents: documents.map((doc) => ({
          kind: doc.kind,
          fileId: doc.fileId,
          fileName: doc.fileName,
          sha256: files.find((f) => f.id === doc.fileId)?.sha256 ?? null,
        })),
      };
      const number = (await tx.applicationSubmission.count({ where: { storeId } })) + 1;
      const submission = await tx.applicationSubmission.create({
        data: {
          storeId,
          number,
          snapshot: snapshot as unknown as Prisma.InputJsonValue,
          submittedBy: principal.userId,
        },
      });
      await tx.informationRequest.updateMany({
        where: { storeId, resolvedAt: null },
        data: { resolvedAt: new Date(), resolvedSubmissionId: submission.id },
      });
      await this.workflow.change(tx, {
        storeId,
        from: store.status,
        to: 'SUBMITTED',
        actor: { kind: 'human', userId: principal.userId, as: 'OWNER' },
        submissionId: submission.id,
      });
      // Screening runs in the background and only records findings for reviewers.
      await this.outbox.enqueue(tx, 'store.screen', { storeId, trigger: 'submitted' });
      return this.load(tx, principal, storeId);
    });
  }

  private async saveSensitive(
    tx: TenantTx,
    principal: Principal,
    storeId: string,
    field: SensitiveField,
    value: string | null,
  ): Promise<void> {
    if (value === null) {
      await tx.storeSensitiveField.deleteMany({ where: { storeId, field } });
      return;
    }
    const digits = digitsOnly(value);
    const sealed = this.crypto.seal(digits, sealContext(storeId, field));
    const data = {
      ...sealed,
      blindIndex: this.crypto.blindIndex(field, digits),
      last4: digits.slice(-4),
      updatedBy: principal.userId,
    };
    await tx.storeSensitiveField.upsert({
      where: { storeId_field: { storeId, field } },
      create: { storeId, field, ...data },
      update: data,
    });
  }

  private async saveDocuments(
    tx: TenantTx,
    storeId: string,
    documents: { kind: ApplicationDocument['kind']; fileId: string }[],
  ): Promise<void> {
    const ids = documents.map((d) => d.fileId);
    if (new Set(ids).size !== ids.length) {
      throw new AppException('VALIDATION_FAILED', 400, 'Invalid documents', undefined, [
        { path: 'documents', message: 'Each file can be used for one document only.' },
      ]);
    }
    const files = await tx.storedFile.findMany({
      where: {
        id: { in: ids },
        storeId,
        deletedAt: null,
        purpose: 'VERIFICATION_DOCUMENT',
        status: { in: ['SCANNING', 'CLEAN'] },
      },
      select: { id: true },
    });
    if (files.length !== ids.length) {
      // Another store's file looks exactly like a missing one.
      throw new AppException('VALIDATION_FAILED', 400, 'Invalid documents', undefined, [
        { path: 'documents', message: 'Use documents uploaded to this store that passed checks.' },
      ]);
    }
    await tx.applicationDocument.deleteMany({ where: { storeId } });
    if (documents.length) {
      await tx.applicationDocument.createMany({
        data: documents.map((d) => ({ storeId, kind: d.kind, fileId: d.fileId })),
      });
    }
  }

  private async documents(tx: TenantTx, storeId: string): Promise<ApplicationDocument[]> {
    const rows = await tx.applicationDocument.findMany({
      where: { storeId, file: { deletedAt: null } },
      include: { file: { select: { fileName: true, status: true } } },
      orderBy: { kind: 'asc' },
    });
    return rows.map((row) => ({
      kind: row.kind,
      fileId: row.fileId,
      fileName: row.file.fileName,
      status: row.file.status,
    }));
  }

  private async load(tx: TenantTx, principal: Principal, storeId: string): Promise<Application> {
    const [store, row, sensitive, documents, request, events, latest] = await Promise.all([
      tx.store.findUniqueOrThrow({ where: { id: storeId } }),
      tx.storeApplication.findUnique({ where: { storeId } }),
      tx.storeSensitiveField.findMany({ where: { storeId }, select: { field: true, last4: true } }),
      this.documents(tx, storeId),
      tx.informationRequest.findFirst({
        where: { storeId, resolvedAt: null },
        orderBy: { createdAt: 'desc' },
      }),
      tx.storeStatusEvent.findMany({
        where: { storeId },
        orderBy: { createdAt: 'asc' },
        take: 100,
      }),
      tx.applicationSubmission.findFirst({
        where: { storeId },
        orderBy: { number: 'desc' },
        select: { submittedAt: true },
      }),
    ]);
    const values = row ? valuesOf(row) : { ...EMPTY_VALUES, storeTypes: [store.storeType] };
    const decision = await latestDecision(tx, storeId, store.status);
    const appeal = decision
      ? await tx.storeAppeal.findUnique({ where: { statusEventId: decision.id } })
      : await tx.storeAppeal.findFirst({ where: { storeId }, orderBy: { createdAt: 'desc' } });
    const editable = EDITABLE_STATUSES.includes(store.status);
    return {
      storeId,
      storeName: store.name,
      status: store.status,
      version: row?.version ?? 0,
      editable,
      fields: values,
      cnicLast4: sensitive.find((s) => s.field === 'CNIC')?.last4 ?? null,
      ntnLast4: sensitive.find((s) => s.field === 'NTN')?.last4 ?? null,
      documents,
      issues: editable
        ? applicationIssues({
            values,
            hasCnic: sensitive.some((s) => s.field === 'CNIC'),
            phoneVerified: principal.phoneNumberVerified,
            documents,
          })
        : [],
      openRequest: request
        ? {
            id: request.id,
            message: request.message,
            items: request.items,
            createdAt: request.createdAt.toISOString(),
            resolvedAt: null,
          }
        : null,
      history: events.map((event) => ({
        id: event.id,
        from: event.fromStatus,
        to: event.toStatus,
        reason: event.reason,
        by: event.actorKind === 'OWNER' ? 'owner' : 'staff',
        at: event.createdAt.toISOString(),
      })),
      submittedAt: latest?.submittedAt.toISOString() ?? null,
      appeal: appeal ? appealView(appeal) : null,
      canAppeal: Boolean(decision) && !appeal,
    };
  }
}
