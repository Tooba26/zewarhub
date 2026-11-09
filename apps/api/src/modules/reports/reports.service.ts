import { Inject, Injectable } from '@nestjs/common';
import type {
  CreateReport,
  PublicStore,
  ReportStatus,
  ResolveReport,
  StoreReport,
} from '@zewarhub/contracts';
import type { Redis } from 'ioredis';
import type { Principal } from '../../platform/auth/access.decorators.js';
import { AUTH_VALKEY } from '../../platform/auth/auth.tokens.js';
import { consumeRateLimit } from '../../platform/auth/rate-limit-storage.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { FieldCrypto } from '../../platform/crypto/field-crypto.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { TenantDb } from '../../platform/tenancy/tenant-db.js';
import { CAPTCHA, type CaptchaVerifier } from './captcha.js';

/** Stores the public can see: approved ones, and suspended ones shown as unavailable. */
const PUBLIC_STATUSES: readonly string[] = ['APPROVED', 'SUSPENDED'];
const REPORTS_PER_HOUR = 5;

const notFound = () => new AppException('NOT_FOUND', 404, 'Not found');

interface ReportRow {
  id: string;
  storeId: string;
  category: StoreReport['category'];
  details: string;
  reporterEmail: string | null;
  status: StoreReport['status'];
  resolutionNote: string | null;
  createdAt: Date;
  resolvedAt: Date | null;
  store: { name: string; status: string };
}

const toReport = (row: ReportRow): StoreReport => ({
  id: row.id,
  storeId: row.storeId,
  storeName: row.store.name,
  storeStatus: row.store.status as StoreReport['storeStatus'],
  category: row.category,
  details: row.details,
  reporterEmail: row.reporterEmail,
  status: row.status,
  resolutionNote: row.resolutionNote,
  createdAt: row.createdAt.toISOString(),
  resolvedAt: row.resolvedAt?.toISOString() ?? null,
});

/**
 * Report intake is separate from enforcement (plan section 4). A report goes into the staff queue
 * and does nothing else: suspending a store is always a person's decision, through the workflow.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    private readonly crypto: FieldCrypto,
    @Inject(CAPTCHA) private readonly captcha: CaptchaVerifier,
    @Inject(AUTH_VALKEY) private readonly valkey: Redis,
  ) {}

  async publicStore(storeId: string): Promise<PublicStore> {
    const store = await this.tenantDb.run({ storeId }, (tx) =>
      tx.store.findUnique({ where: { id: storeId }, include: { application: true } }),
    );
    if (!store || !PUBLIC_STATUSES.includes(store.status)) throw notFound();
    const available = store.status === 'APPROVED';
    return {
      id: store.id,
      name: store.name,
      // A suspended store shows its name only, with no accusation.
      storeTypes: available
        ? store.application?.storeTypes.length
          ? store.application.storeTypes
          : [store.storeType]
        : [],
      city: available ? (store.application?.city ?? null) : null,
      available,
    };
  }

  async create(storeId: string, input: CreateReport, ip: string | undefined): Promise<void> {
    await this.publicStore(storeId);
    const source = this.crypto.blindIndex('REPORT_SOURCE', ip ?? 'unknown');
    const limit = await consumeRateLimit(this.valkey, `ratelimit:report:${source}`, {
      window: 60 * 60,
      max: REPORTS_PER_HOUR,
    });
    if (!limit.allowed) {
      throw new AppException('RATE_LIMITED', 429, 'Too many reports', 'Try again later.');
    }
    if (!(await this.captcha.verify(input.captcha, ip))) {
      throw new AppException(
        'CAPTCHA_FAILED',
        400,
        'Check failed',
        'Complete the check and try again.',
      );
    }
    await this.tenantDb.run({ storeId }, async (tx) => {
      // Reporters cannot read reports back, so the row is written without returning it.
      const [{ id }] = await tx.$queryRaw<[{ id: string }]>`SELECT uuidv7()::text AS id`;
      await tx.storeReport.createMany({
        data: {
          id,
          storeId,
          category: input.category,
          details: input.details,
          reporterEmail: input.reporterEmail ?? null,
          sourceHash: source,
        },
      });
      await this.audit.record(
        {
          action: 'report.received',
          outcome: 'success',
          metadata: { storeId, reportId: id, category: input.category },
        },
        tx,
      );
    });
  }

  async list(
    principal: Principal,
    status: ReportStatus,
    requestId: string | undefined,
  ): Promise<{ items: StoreReport[]; open: number }> {
    return this.tenantDb.platform(
      { userId: principal.userId, reason: `reports.list: ${status}`, requestId },
      async (tx) => {
        const [rows, open] = await Promise.all([
          tx.storeReport.findMany({
            where: { status },
            orderBy: { createdAt: status === 'OPEN' ? 'asc' : 'desc' },
            take: 100,
            include: { store: { select: { name: true, status: true } } },
          }),
          tx.storeReport.count({ where: { status: 'OPEN' } }),
        ]);
        return { items: rows.map(toReport), open };
      },
    );
  }

  async resolve(
    principal: Principal,
    reportId: string,
    input: ResolveReport,
    requestId: string | undefined,
  ): Promise<StoreReport> {
    return this.tenantDb.platform(
      { userId: principal.userId, reason: `reports.resolve: ${reportId}`, requestId },
      async (tx) => {
        const report = await tx.storeReport.findUnique({ where: { id: reportId } });
        if (!report) throw notFound();
        if (report.status !== 'OPEN') throw new AppException('CONFLICT', 409, 'Already resolved');
        const updated = await tx.storeReport.update({
          where: { id: reportId },
          data: {
            status: input.outcome,
            resolutionNote: input.note,
            resolvedBy: principal.userId,
            resolvedAt: new Date(),
          },
          include: { store: { select: { name: true, status: true } } },
        });
        await this.audit.record(
          {
            action: 'report.resolved',
            outcome: 'success',
            actorUserId: principal.userId,
            requestId,
            metadata: { reportId, storeId: report.storeId, outcome: input.outcome },
          },
          tx,
        );
        return toReport(updated);
      },
    );
  }
}
