import { createHash } from 'node:crypto';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import {
  fileUploadedPayloadSchema,
  MAX_DOCUMENT_BYTES,
  type RejectReason,
} from '@zewarhub/contracts';
import { Job } from 'bullmq';
import { AuditService } from '../../platform/audit/audit.service.js';
import type { MalwareScanner } from '../../platform/scanning/scanner.js';
import { sniffDocumentType } from '../../platform/scanning/sniff.js';
import { StorageService } from '../../platform/storage/storage.service.js';
import { TenantDb } from '../../platform/tenancy/tenant-db.js';
import type { MediaPipeline } from '../media/media-pipeline.js';
import type { TryOnPipeline } from '../try-on/try-on.pipeline.js';
import { differenceHash } from '../screening/dhash.js';
import { documentKey, quarantineKey } from './documents.service.js';

export const MALWARE_SCANNER = Symbol('MALWARE_SCANNER');
export const MEDIA_PIPELINE = Symbol('MEDIA_PIPELINE');
export const TRY_ON_PIPELINE = Symbol('TRY_ON_PIPELINE');

/**
 * Checks each uploaded file before anyone can open it, in this order: size, malware, real type.
 * A clean file moves from quarantine to private storage; a rejected one is deleted.
 *
 * If the scanner cannot give a verdict, the job fails and is retried with backoff. The file stays
 * in quarantine as "scanning" throughout: it never passes by default.
 */
@Processor('media')
export class FileScanProcessor extends WorkerHost {
  private readonly logger = new Logger(FileScanProcessor.name);

  constructor(
    private readonly tenantDb: TenantDb,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    @Inject(MALWARE_SCANNER) private readonly scanner: MalwareScanner,
    @Inject(MEDIA_PIPELINE) private readonly media: MediaPipeline,
    @Inject(TRY_ON_PIPELINE) private readonly tryOn: TryOnPipeline,
  ) {
    super();
  }

  /** One worker serves the media queue: verification documents and product media. */
  async process(job: Job): Promise<{ outcome: string }> {
    if (job.name === 'media.uploaded') return this.media.process(job);
    if (job.name === 'media.try-on') return this.tryOn.process(job);
    if (job.name !== 'file.uploaded') throw new Error(`Unsupported job: ${job.name}`);
    const { fileId, storeId } = fileUploadedPayloadSchema.parse(job.data);

    const file = await this.tenantDb.run({ storeId }, (tx) =>
      tx.storedFile.findFirst({ where: { id: fileId, storeId } }),
    );
    // Removed by the store while waiting: drop the upload without checking it.
    if (file?.deletedAt) {
      await this.storage.remove('quarantine', quarantineKey(storeId, fileId));
      return { outcome: 'removed' };
    }
    // Already decided, perhaps by an earlier delivery of this job.
    if (!file || file.status !== 'SCANNING') return { outcome: 'skipped' };

    const source = quarantineKey(storeId, fileId);
    const content = await this.storage.read(
      'quarantine',
      source,
      Math.min(file.sizeBytes, MAX_DOCUMENT_BYTES),
    );

    const reject = async (reason: RejectReason, detail: Record<string, string> = {}) => {
      await this.tenantDb.run({ storeId }, async (tx) => {
        await tx.storedFile.update({
          where: { id: fileId },
          data: { status: 'REJECTED', rejectReason: reason, scannedAt: new Date() },
        });
        await this.audit.record(
          {
            action: reason === 'MALWARE' ? 'file.malware_detected' : 'file.rejected',
            outcome: 'failure',
            actorUserId: file.uploadedBy,
            metadata: { storeId, fileId, reason, ...detail },
          },
          tx,
        );
      });
      await this.storage.remove('quarantine', source);
      this.logger.warn({ fileId, storeId, reason }, 'Upload rejected');
      return { outcome: `rejected:${reason}` };
    };

    if (content === 'TOO_LARGE') return reject('TOO_LARGE');
    if (content.length === 0) return reject('EMPTY');

    // Malware first: it is the most serious finding, and must be recorded even if the type is wrong.
    const verdict = await this.scanner.scan(content);
    if (!verdict.clean) return reject('MALWARE', { signature: verdict.signature });

    const detected = sniffDocumentType(content);
    if (!detected) return reject('UNSUPPORTED_TYPE');
    if (detected !== file.declaredType) return reject('TYPE_MISMATCH', { detected });

    const target = documentKey(storeId, fileId);
    await this.storage.write('private', target, content, detected);
    const dhash = detected.startsWith('image/') ? await this.fingerprint(fileId, content) : null;
    // The fingerprint is saved with the status, so screening never sees a clean photo without one.
    const count = await this.tenantDb.run({ storeId }, async (tx) => {
      const updated = await tx.storedFile.updateMany({
        // Only if the store has not removed it in the meantime.
        where: { id: fileId, deletedAt: null },
        data: {
          status: 'CLEAN',
          detectedType: detected,
          sizeBytes: content.length,
          sha256: createHash('sha256').update(content).digest('hex'),
          storageKey: target,
          scannedAt: new Date(),
        },
      });
      if (updated.count > 0 && dhash !== null) {
        await tx.imageFingerprint.createMany({
          data: [{ fileId, storeId, kind: 'DOCUMENT', dhash }],
          skipDuplicates: true,
        });
      }
      return updated.count;
    });
    await this.storage.remove('quarantine', source);
    if (count === 0) {
      await this.storage.remove('private', target);
      return { outcome: 'removed' };
    }
    this.logger.log({ fileId, storeId }, 'Upload passed checks');
    return { outcome: 'clean' };
  }

  /**
   * A perceptual hash, so screening can spot the same identity photo on another store. A picture
   * that cannot be decoded still passed every safety check, so it stays clean, just unhashed.
   */
  private async fingerprint(fileId: string, content: Uint8Array): Promise<bigint | null> {
    try {
      return await differenceHash(content);
    } catch (error) {
      this.logger.warn({ err: error, fileId }, 'Could not fingerprint image');
      return null;
    }
  }
}
