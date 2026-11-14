import { Injectable } from '@nestjs/common';
import {
  MAX_PENDING_EXPORTS,
  presetRange,
  type AnalyticsRange,
  type AnalyticsSummary,
  type RangePreset,
  type DownloadLink,
  type ExportRequest,
  type Forecast,
  type ForecastDays,
  type ReportExport,
} from '@zewarhub/contracts';
import type { ReportExport as ExportRow } from '../../generated/prisma/client.js';
import type { Principal, StoreAccess } from '../../platform/auth/access.decorators.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { InjectEnv } from '../../platform/config/config.module.js';
import type { Env } from '../../platform/config/env.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { StorageService } from '../../platform/storage/storage.service.js';
import { TenantDb } from '../../platform/tenancy/tenant-db.js';
import { storeForecast } from '../ai/forecast.js';
import { chooseSource, storeClock, summary } from './report-data.js';

/** Recent exports listed on the page. Older ones stay in the table until they expire. */
const LIST_SIZE = 20;
const LINK_SECONDS = 120;

const notFound = () => new AppException('NOT_FOUND', 404, 'Not found');

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

export function exportView(row: ExportRow): ReportExport {
  return {
    id: row.id,
    kind: row.kind,
    locale: row.locale === 'ur' ? 'ur' : 'en',
    from: isoDay(row.rangeFrom),
    to: isoDay(row.rangeTo),
    status: row.status,
    dataSource: row.dataSource,
    fileName: row.fileName,
    sizeBytes: row.sizeBytes,
    rowCount: row.rowCount,
    createdAt: row.createdAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
  };
}

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly outbox: OutboxService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    @InjectEnv() private readonly env: Env,
  ) {}

  /** Demo rows never count in production, even if some were copied in. */
  get allowSeed(): boolean {
    return this.env.NODE_ENV !== 'production';
  }

  /** The dashboard, for a range or for a preset ending on the store's own today. */
  async summary(
    principal: Principal,
    access: StoreAccess,
    range: AnalyticsRange | RangePreset,
  ): Promise<AnalyticsSummary> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const clock = await storeClock(tx, storeId);
      if (!clock) throw notFound();
      const source = await chooseSource(tx, storeId, this.allowSeed);
      const resolved = typeof range === 'string' ? presetRange(range, clock.today) : range;
      return summary(tx, storeId, clock, resolved, source);
    });
  }

  forecast(
    principal: Principal,
    access: StoreAccess,
    metric: 'revenue' | 'orders',
    days: ForecastDays,
  ): Promise<Forecast> {
    return this.tenantDb.run({ userId: principal.userId, storeId: access.storeId }, (tx) =>
      storeForecast(tx, access.storeId, metric, days, this.allowSeed),
    );
  }

  async requestExport(
    principal: Principal,
    access: StoreAccess,
    input: ExportRequest,
  ): Promise<ReportExport> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      // Serialises requests from one store, so the limit below cannot be raced past.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('exports:' || ${storeId}))`;
      const pending = await tx.reportExport.count({
        where: { storeId, status: { in: ['QUEUED', 'RUNNING'] } },
      });
      if (pending >= MAX_PENDING_EXPORTS) {
        throw new AppException(
          'RATE_LIMITED',
          429,
          'Too many exports in progress',
          `Wait for one of your ${String(MAX_PENDING_EXPORTS)} exports to finish.`,
        );
      }
      const row = await tx.reportExport.create({
        data: {
          storeId,
          requestedBy: principal.userId,
          kind: input.kind,
          locale: input.locale,
          rangeFrom: new Date(`${input.from}T00:00:00Z`),
          rangeTo: new Date(`${input.to}T00:00:00Z`),
        },
      });
      await this.outbox.enqueue(tx, 'report.export', { exportId: row.id, storeId });
      await this.audit.record(
        {
          action: 'analytics.export_requested',
          outcome: 'success',
          actorUserId: principal.userId,
          metadata: { storeId, exportId: row.id, kind: input.kind, from: input.from, to: input.to },
        },
        tx,
      );
      return exportView(row);
    });
  }

  async listExports(principal: Principal, access: StoreAccess): Promise<ReportExport[]> {
    const { storeId } = access;
    const rows = await this.tenantDb.run({ userId: principal.userId, storeId }, (tx) =>
      tx.reportExport.findMany({
        where: { storeId },
        orderBy: { createdAt: 'desc' },
        take: LIST_SIZE,
      }),
    );
    return rows.map(exportView);
  }

  async getExport(principal: Principal, access: StoreAccess, id: string): Promise<ReportExport> {
    const { storeId } = access;
    const row = await this.tenantDb.run({ userId: principal.userId, storeId }, (tx) =>
      tx.reportExport.findFirst({ where: { id, storeId } }),
    );
    if (!row) throw notFound();
    return exportView(row);
  }

  /** A short-lived link to a finished export. Every request is logged. */
  async link(
    principal: Principal,
    access: StoreAccess,
    id: string,
    ip: string | undefined,
  ): Promise<DownloadLink> {
    const { storeId } = access;
    const row = await this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const found = await tx.reportExport.findFirst({ where: { id, storeId } });
      if (!found) throw notFound();
      await this.audit.record(
        {
          action: 'analytics.export_downloaded',
          outcome: found.status === 'READY' ? 'success' : 'failure',
          actorUserId: principal.userId,
          ipAddress: ip,
          metadata: { storeId, exportId: id },
        },
        tx,
      );
      return found;
    });
    const expired = row.expiresAt !== null && row.expiresAt.getTime() <= Date.now();
    if (row.status === 'EXPIRED' || (row.status === 'READY' && expired)) {
      throw new AppException('EXPORT_EXPIRED', 410, 'This export has expired', 'Request it again.');
    }
    if (row.status !== 'READY' || !row.storageKey || !row.fileName) {
      throw new AppException('EXPORT_NOT_READY', 409, 'This export is not ready yet');
    }
    const contentType = row.kind === 'SUMMARY_PDF' ? 'application/pdf' : 'text/csv';
    const url = await this.storage.presignDownload(
      'private',
      row.storageKey,
      row.fileName,
      contentType,
      LINK_SECONDS,
    );
    return { url, expiresAt: new Date(Date.now() + LINK_SECONDS * 1000).toISOString() };
  }
}
