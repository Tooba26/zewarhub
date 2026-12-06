import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  disclosureMismatch,
  maxBytesFor,
  mediaUploadedPayloadSchema,
  suggestedDisclosure,
  type AiSignal,
  type MediaRejectReason,
} from '@zewarhub/contracts';
import type { Job } from 'bullmq';
import { AuditService } from '../../platform/audit/audit.service.js';
import { InjectEnv } from '../../platform/config/config.module.js';
import type { Env } from '../../platform/config/env.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import type { MalwareScanner } from '../../platform/scanning/scanner.js';
import { sameMediaFamily, sniffMediaType } from '../../platform/scanning/sniff.js';
import { StorageService } from '../../platform/storage/storage.service.js';
import { TenantDb } from '../../platform/tenancy/tenant-db.js';
import { MALWARE_SCANNER } from '../documents/file-scan.processor.js';
import { differenceHash } from '../screening/dhash.js';
import { queueStyleProfile } from '../style/style-profile.service.js';
import { imageSignals } from './ai-signals.js';
import { AI_MEDIA_DETECTOR, detectorSignal, type AiMediaDetector } from './detector.js';
import { processImage, type Rendition } from './image-processing.js';
import { mediaKey, mediaQuarantineKey } from './media-view.js';
import { processVideo } from './video-processing.js';

/**
 * Checks and prepares each product photo or video, in this order: size, malware, real type, AI
 * signals from the original, then re-encoding. Only the re-encoded files are ever shown.
 *
 * If something outside the file fails (the scanner, ffmpeg, storage), the job is retried; after
 * the last attempt the media is marked failed so the seller can try again. It never passes by
 * default.
 */
@Injectable()
export class MediaPipeline {
  private readonly logger = new Logger(MediaPipeline.name);

  constructor(
    private readonly tenantDb: TenantDb,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    @Inject(MALWARE_SCANNER) private readonly scanner: MalwareScanner,
    @Inject(AI_MEDIA_DETECTOR) private readonly detector: AiMediaDetector,
    @InjectEnv() private readonly env: Env,
    private readonly outbox: OutboxService,
  ) {}

  async process(job: Job): Promise<{ outcome: string }> {
    const { mediaId, storeId } = mediaUploadedPayloadSchema.parse(job.data);
    try {
      return await this.run(mediaId, storeId);
    } catch (error) {
      const attempts = job.opts.attempts ?? 1;
      if (job.attemptsMade + 1 >= attempts) {
        await this.tenantDb.run({ storeId }, (tx) =>
          tx.mediaAsset.updateMany({
            where: { id: mediaId, status: 'PROCESSING' },
            data: { status: 'FAILED', processedAt: new Date() },
          }),
        );
        this.logger.error({ err: error, mediaId, storeId }, 'Media processing failed');
      }
      throw error;
    }
  }

  private async run(mediaId: string, storeId: string): Promise<{ outcome: string }> {
    const media = await this.tenantDb.run({ storeId }, (tx) =>
      tx.mediaAsset.findFirst({ where: { id: mediaId, storeId } }),
    );
    const source = mediaQuarantineKey(storeId, mediaId);
    if (media?.removedAt) {
      await this.storage.remove('quarantine', source);
      return { outcome: 'removed' };
    }
    if (!media || media.status !== 'PROCESSING') return { outcome: 'skipped' };

    const content = await this.storage.read(
      'quarantine',
      source,
      Math.min(media.sizeBytes, maxBytesFor(media.declaredType)),
    );

    const reject = async (reason: MediaRejectReason, detail: Record<string, string> = {}) => {
      await this.tenantDb.run({ storeId }, async (tx) => {
        await tx.mediaAsset.updateMany({
          where: { id: mediaId, status: 'PROCESSING' },
          data: { status: 'REJECTED', rejectReason: reason, processedAt: new Date() },
        });
        await this.audit.record(
          {
            action: reason === 'MALWARE' ? 'media.malware_detected' : 'media.rejected',
            outcome: 'failure',
            actorUserId: media.uploadedBy,
            metadata: { storeId, mediaId, reason, ...detail },
          },
          tx,
        );
      });
      await this.storage.remove('quarantine', source);
      this.logger.warn({ mediaId, storeId, reason }, 'Media rejected');
      return { outcome: `rejected:${reason}` };
    };

    if (content === 'TOO_LARGE') return reject('TOO_LARGE');
    if (content.length === 0) return reject('EMPTY');

    const verdict = await this.scanner.scan(content);
    if (!verdict.clean) return reject('MALWARE', { signature: verdict.signature });

    const detected = sniffMediaType(content);
    if (!detected) return reject('UNSUPPORTED_TYPE');
    if (!sameMediaFamily(media.declaredType, detected)) {
      return reject('TYPE_MISMATCH', { detected });
    }
    const isVideo = detected.startsWith('video/');
    if (isVideo !== (media.kind === 'VIDEO')) return reject('TYPE_MISMATCH', { detected });

    let renditions: Rendition[];
    let width: number;
    let height: number;
    let durationMs: number | null = null;
    let signals: AiSignal[];
    let dhash: bigint | null = null;
    if (isVideo) {
      const video = await processVideo(content, {
        ffmpeg: this.env.FFMPEG_PATH,
        ffprobe: this.env.FFPROBE_PATH,
      });
      if (!video.ok) return reject(video.reason);
      ({ renditions, width, height, durationMs, signals } = video);
    } else {
      // Signals come from the original: re-encoding removes the metadata they live in.
      signals = imageSignals(content, detected);
      const image = await processImage(content);
      if (!image.ok) return reject(image.reason);
      ({ renditions, width, height } = image);
      const scored = detectorSignal(await this.detector.score(content));
      if (scored) signals.push(scored);
      dhash = await differenceHash(content).catch(() => null);
    }

    const written: string[] = [];
    for (const r of renditions) {
      const key = mediaKey(storeId, mediaId, r.name);
      await this.storage.write('private', key, r.bytes, r.contentType);
      written.push(key);
    }

    const suggested = suggestedDisclosure(signals);
    const saved = await this.tenantDb.run({ storeId }, async (tx) => {
      const updated = await tx.mediaAsset.updateMany({
        // Only if the store has not removed it in the meantime.
        where: { id: mediaId, status: 'PROCESSING', removedAt: null },
        data: {
          status: 'READY',
          detectedType: detected,
          sizeBytes: content.length,
          sha256: createHash('sha256').update(content).digest('hex'),
          width,
          height,
          durationMs,
          processedAt: new Date(),
        },
      });
      if (updated.count === 0) return false;
      // A new photo of a live piece can show more of how it looks.
      if (!isVideo) {
        const product = await tx.mediaAsset.findUniqueOrThrow({
          where: { id: mediaId },
          select: { productId: true, product: { select: { status: true } } },
        });
        if (product.product.status === 'PUBLISHED') {
          await queueStyleProfile(this.outbox, tx, storeId, product.productId);
        }
      }
      await tx.mediaRendition.createMany({
        data: renditions.map((r) => ({
          mediaId,
          storeId,
          name: r.name,
          storageKey: mediaKey(storeId, mediaId, r.name),
          contentType: r.contentType,
          width: r.width,
          height: r.height,
          sizeBytes: r.bytes.length,
        })),
      });
      if (signals.length > 0) {
        await tx.mediaAiSignal.createMany({
          data: signals.map((s) => ({
            mediaId,
            storeId,
            kind: s.kind,
            suggests: s.suggests,
            detail: s.detail,
            score: s.score,
          })),
        });
      }
      if (dhash !== null) {
        await tx.imageFingerprint.createMany({
          data: [{ fileId: mediaId, storeId, kind: 'PRODUCT', dhash }],
          skipDuplicates: true,
        });
      }
      // The seller sees a warning, and staff get a dispute to decide. Nothing is blocked.
      const current = await tx.mediaAsset.findUniqueOrThrow({
        where: { id: mediaId },
        select: { aiDisclosure: true },
      });
      if (suggested && disclosureMismatch(current.aiDisclosure, suggested)) {
        await tx.aiDisclosureDispute.create({
          data: { storeId, mediaId, declared: current.aiDisclosure, suggested },
        });
        await this.audit.record(
          {
            action: 'media.dispute_opened',
            outcome: 'success',
            metadata: { storeId, mediaId, declared: current.aiDisclosure, suggested },
          },
          tx,
        );
      }
      return true;
    });
    await this.storage.remove('quarantine', source);
    if (!saved) {
      await Promise.allSettled(written.map((key) => this.storage.remove('private', key)));
      return { outcome: 'removed' };
    }
    this.logger.log({ mediaId, storeId, signals: signals.length }, 'Media ready');
    return { outcome: 'ready' };
  }
}
