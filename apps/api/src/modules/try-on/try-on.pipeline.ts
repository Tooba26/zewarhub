import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  TRY_ON_MAX_BYTES,
  tryOnUploadedPayloadSchema,
  type TryOnRejectReason,
} from '@zewarhub/contracts';
import type { Job } from 'bullmq';
import { AuditService } from '../../platform/audit/audit.service.js';
import type { MalwareScanner } from '../../platform/scanning/scanner.js';
import { sniffMediaType } from '../../platform/scanning/sniff.js';
import { StorageService } from '../../platform/storage/storage.service.js';
import { TenantDb } from '../../platform/tenancy/tenant-db.js';
import { MALWARE_SCANNER } from '../documents/file-scan.processor.js';
import { prepareCutOut, sizeInMm } from './try-on-image.js';
import { TRY_ON_TYPE, tryOnKey, tryOnQuarantineKey } from './try-on-keys.js';

/**
 * Checks a seller's try-on cut-out in the same order as any upload: size, malware, real type,
 * then that it really is a cut-out. Only the trimmed, re-encoded image is ever shown.
 */
@Injectable()
export class TryOnPipeline {
  private readonly logger = new Logger(TryOnPipeline.name);

  constructor(
    private readonly tenantDb: TenantDb,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    @Inject(MALWARE_SCANNER) private readonly scanner: MalwareScanner,
  ) {}

  async process(job: Job): Promise<{ outcome: string }> {
    const { productId, storeId } = tryOnUploadedPayloadSchema.parse(job.data);
    try {
      return await this.run(productId, storeId);
    } catch (error) {
      const attempts = job.opts.attempts ?? 1;
      if (job.attemptsMade + 1 >= attempts) {
        await this.tenantDb.run({ storeId }, (tx) =>
          tx.tryOnAsset.updateMany({
            where: { productId, storeId, status: 'PROCESSING' },
            data: { status: 'FAILED', processedAt: new Date() },
          }),
        );
        this.logger.error({ err: error, productId, storeId }, 'Try-on processing failed');
      }
      throw error;
    }
  }

  async run(productId: string, storeId: string): Promise<{ outcome: string }> {
    const asset = await this.tenantDb.run({ storeId }, (tx) =>
      tx.tryOnAsset.findFirst({ where: { productId, storeId } }),
    );
    const source = tryOnQuarantineKey(storeId, productId);
    if (!asset) {
      // Removed by the store while waiting.
      await this.storage.remove('quarantine', source);
      return { outcome: 'removed' };
    }
    if (asset.status !== 'PROCESSING') return { outcome: 'skipped' };

    const reject = async (reason: TryOnRejectReason, detail: Record<string, string> = {}) => {
      await this.tenantDb.run({ storeId }, async (tx) => {
        await tx.tryOnAsset.updateMany({
          where: { productId, storeId, status: 'PROCESSING' },
          data: { status: 'REJECTED', rejectReason: reason, processedAt: new Date() },
        });
        await this.audit.record(
          {
            action: reason === 'MALWARE' ? 'try_on.malware_detected' : 'try_on.rejected',
            outcome: 'failure',
            actorUserId: asset.uploadedBy,
            metadata: { storeId, productId, reason, ...detail },
          },
          tx,
        );
      });
      await this.storage.remove('quarantine', source);
      this.logger.warn({ productId, storeId, reason }, 'Try-on image rejected');
      return { outcome: `rejected:${reason}` };
    };

    const content = await this.storage.read(
      'quarantine',
      source,
      Math.min(asset.sizeBytes, TRY_ON_MAX_BYTES),
    );
    if (content === 'TOO_LARGE') return reject('TOO_LARGE');
    if (content.length === 0) return reject('EMPTY');
    const verdict = await this.scanner.scan(content);
    if (!verdict.clean) return reject('MALWARE', { signature: verdict.signature });
    const detected = sniffMediaType(content);
    if (detected !== 'image/png' && detected !== 'image/webp') return reject('UNSUPPORTED_TYPE');

    const cut = await prepareCutOut(content);
    if (!cut.ok) return reject(cut.reason);

    const key = tryOnKey(storeId, productId);
    await this.storage.write('private', key, cut.bytes, TRY_ON_TYPE);
    const done = await this.tenantDb.run({ storeId }, (tx) =>
      tx.tryOnAsset.updateMany({
        where: { productId, storeId, status: 'PROCESSING' },
        data: {
          status: 'READY',
          rejectReason: null,
          storageKey: key,
          width: cut.width,
          height: cut.height,
          ...sizeInMm(asset.longSideMm, cut.width, cut.height),
          processedAt: new Date(),
        },
      }),
    );
    await this.storage.remove('quarantine', source);
    // Removed, or replaced by a newer upload, while this one was being checked.
    if (done.count === 0) return { outcome: 'superseded' };
    return { outcome: 'ready' };
  }
}
