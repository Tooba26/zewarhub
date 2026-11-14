import { Readable } from 'node:stream';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import {
  reportExportPayloadSchema,
  type AnalyticsRange,
  type DataSource,
} from '@zewarhub/contracts';
import { Job, Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { parseValkeyUrl } from '../../platform/queue/connection.js';
import { InjectEnv } from '../../platform/config/config.module.js';
import type { Env } from '../../platform/config/env.js';
import { StorageService } from '../../platform/storage/storage.service.js';
import { TenantDb } from '../../platform/tenancy/tenant-db.js';
import { flushDemand } from '../storefront/demand-flush.js';
import { dailyCsv, ordersCsv } from './export-files.js';
import { reportCopy } from './pdf/report-copy.js';
import { createSummaryPdf } from './pdf/summary-pdf.js';
import { chooseSource, storeClock, summary } from './report-data.js';

const HOUR_MS = 60 * 60 * 1000;
/** How often counted views and enquiries reach the reports. */
const DEMAND_FLUSH_MS = 5 * 60 * 1000;
/** Expired files removed per cleanup run; the next run takes the rest. */
const CLEANUP_BATCH = 200;

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

const KIND_FILES = {
  ORDERS_CSV: { stem: 'orders', ext: 'csv', type: 'text/csv; charset=utf-8' },
  DAILY_CSV: { stem: 'daily-totals', ext: 'csv', type: 'text/csv; charset=utf-8' },
  SUMMARY_PDF: { stem: 'sales-summary', ext: 'pdf', type: 'application/pdf' },
} as const;

export function exportFileName(
  kind: keyof typeof KIND_FILES,
  range: AnalyticsRange,
  source: DataSource | null,
  locale: 'en' | 'ur',
): string {
  const file = KIND_FILES[kind];
  const demo = source === 'SEED' ? '-demo' : '';
  const lang = kind === 'SUMMARY_PDF' && locale === 'ur' ? '-ur' : '';
  return `${file.stem}-${range.from}-to-${range.to}${demo}${lang}.${file.ext}`;
}

/**
 * Builds requested exports on the `reports` queue and removes expired ones every hour. Files are
 * streamed to private storage, so the worker never holds a whole export in memory.
 */
@Processor('reports', { concurrency: 1 })
export class ExportsProcessor
  extends WorkerHost
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(ExportsProcessor.name);
  /** Opened on the first flush, for the counts the API keeps in Valkey. */
  private valkey: Redis | undefined;

  constructor(
    private readonly tenantDb: TenantDb,
    private readonly storage: StorageService,
    @InjectQueue('reports') private readonly queue: Queue,
    @InjectEnv() private readonly env: Env,
  ) {
    super();
  }

  async onModuleDestroy(): Promise<void> {
    await this.valkey?.quit().catch(() => undefined);
  }

  async onApplicationBootstrap(): Promise<void> {
    // One schedule however many workers run: the scheduler ID is fixed.
    await this.queue.upsertJobScheduler(
      'report-cleanup',
      { every: HOUR_MS },
      { name: 'report.cleanup', data: {} },
    );
    await this.queue.upsertJobScheduler(
      'demand-flush',
      { every: DEMAND_FLUSH_MS },
      { name: 'demand.flush', data: {} },
    );
  }

  async process(job: Job): Promise<unknown> {
    if (job.name === 'report.cleanup') return this.cleanup();
    if (job.name === 'demand.flush') return this.flushDemand();
    if (job.name !== 'report.export') throw new Error(`Unsupported job: ${job.name}`);
    const { exportId, storeId } = reportExportPayloadSchema.parse(job.data);
    try {
      return await this.build(exportId, storeId);
    } catch (error) {
      const attempts = job.opts.attempts ?? 1;
      if (job.attemptsMade + 1 >= attempts) {
        await this.tenantDb.run({ storeId }, (tx) =>
          tx.reportExport.updateMany({
            where: { id: exportId, storeId, status: { in: ['QUEUED', 'RUNNING'] } },
            data: {
              status: 'FAILED',
              error: 'The file could not be built.',
              completedAt: new Date(),
            },
          }),
        );
      }
      throw error;
    }
  }

  private async build(exportId: string, storeId: string): Promise<{ status: string }> {
    const claimed = await this.tenantDb.run({ storeId }, async (tx) => {
      const row = await tx.reportExport.findFirst({ where: { id: exportId, storeId } });
      // A redelivered job for a finished export does nothing.
      if (!row || (row.status !== 'QUEUED' && row.status !== 'RUNNING')) return null;
      await tx.reportExport.update({ where: { id: exportId }, data: { status: 'RUNNING' } });
      const clock = await storeClock(tx, storeId);
      const source = await chooseSource(tx, storeId, this.env.NODE_ENV !== 'production');
      return clock ? { row, clock, source } : null;
    });
    if (!claimed) return { status: 'skipped' };

    const { row, clock, source } = claimed;
    const locale = row.locale === 'ur' ? 'ur' : 'en';
    const range = { from: isoDay(row.rangeFrom), to: isoDay(row.rangeTo) };
    const fileName = exportFileName(row.kind, range, source, locale);
    const file = KIND_FILES[row.kind];
    const key = `exports/${storeId}/${exportId}/${fileName}`;

    let rows = 0;
    if (row.kind === 'ORDERS_CSV') {
      if (source) {
        const csv = ordersCsv(this.tenantDb, storeId, range, source);
        await this.storage.upload('private', key, csv.stream, file.type);
        rows = csv.rows();
      } else {
        const header = `\uFEFF${reportCopy('en').ordersCsv.join(',')}\r\n`;
        await this.storage.upload('private', key, Readable.from([header]), file.type);
      }
    } else if (row.kind === 'DAILY_CSV') {
      const header = `\uFEFF${reportCopy('en').dailyCsv.join(',')}\r\n`;
      const csv = source
        ? await dailyCsv(this.tenantDb, storeId, range, source, clock.currency)
        : { text: header, rows: 0 };
      await this.storage.upload('private', key, Readable.from([csv.text]), file.type);
      rows = csv.rows;
    } else {
      const data = await this.tenantDb.run({ storeId }, (tx) =>
        summary(tx, storeId, clock, range, source),
      );
      const pdf = createSummaryPdf({
        summary: data,
        storeName: clock.name,
        locale,
        generatedAt: new Date(),
      });
      await this.storage.upload('private', key, Readable.from(pdf), file.type);
    }

    const size = await this.storage.size('private', key);
    const now = new Date();
    await this.tenantDb.run({ storeId }, (tx) =>
      tx.reportExport.update({
        where: { id: exportId },
        data: {
          status: 'READY',
          dataSource: source,
          storageKey: key,
          fileName,
          sizeBytes: size,
          rowCount: row.kind === 'SUMMARY_PDF' ? null : rows,
          completedAt: now,
          expiresAt: new Date(now.getTime() + this.env.REPORT_EXPORT_TTL_HOURS * HOUR_MS),
        },
      }),
    );
    return { status: 'ready' };
  }

  /** Moves counted views and enquiries into the analytics tables. */
  async flushDemand(): Promise<{ events: number }> {
    this.valkey ??= new Redis({ ...parseValkeyUrl(this.env.VALKEY_URL), maxRetriesPerRequest: 2 });
    return flushDemand(this.valkey, this.tenantDb);
  }

  /** Deletes expired files and marks their exports expired. Links to them stop working at once. */
  async cleanup(): Promise<{ expired: number }> {
    const due = await this.tenantDb.system('analytics.export-cleanup', (tx) =>
      tx.reportExport.findMany({
        where: { status: 'READY', expiresAt: { lte: new Date() } },
        select: { id: true, storageKey: true },
        take: CLEANUP_BATCH,
      }),
    );
    const removed: string[] = [];
    for (const item of due) {
      try {
        if (item.storageKey) await this.storage.remove('private', item.storageKey);
        removed.push(item.id);
      } catch (error) {
        // Left READY, so the next run tries again; downloads already refuse it as expired.
        this.logger.warn({ err: error, exportId: item.id }, 'Could not remove an expired export');
      }
    }
    if (removed.length > 0) {
      await this.tenantDb.system('analytics.export-cleanup', (tx) =>
        tx.reportExport.updateMany({
          where: { id: { in: removed }, status: 'READY' },
          data: { status: 'EXPIRED', storageKey: null },
        }),
      );
    }
    return { expired: removed.length };
  }
}
