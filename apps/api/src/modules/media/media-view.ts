import { Injectable } from '@nestjs/common';
import {
  disclosureMismatch,
  suggestedDisclosure,
  type AiSignal,
  type MediaItem,
  type MediaRejectReason,
  type MediaUrls,
} from '@zewarhub/contracts';
import type { Prisma } from '../../generated/prisma/client.js';
import { StorageService } from '../../platform/storage/storage.service.js';

export const VIEW_SECONDS = 60 * 60;

export const MEDIA_INCLUDE = {
  renditions: true,
  signals: { orderBy: { createdAt: 'asc' } },
  disputes: { orderBy: { openedAt: 'desc' }, take: 1 },
} satisfies Prisma.MediaAssetInclude;

export type MediaRow = Prisma.MediaAssetGetPayload<{ include: typeof MEDIA_INCLUDE }>;

/** Media the store still shows, in order. */
export const LIVE_MEDIA = {
  where: { removedAt: null },
  orderBy: { position: 'asc' },
  include: MEDIA_INCLUDE,
} satisfies Prisma.Product$mediaArgs;

export const mediaKey = (storeId: string, mediaId: string, name: string) =>
  `media/${storeId}/${mediaId}/${name}`;
export const mediaQuarantineKey = (storeId: string, mediaId: string) =>
  `media/${storeId}/${mediaId}`;

export function signalsOf(row: Pick<MediaRow, 'signals'>): AiSignal[] {
  return row.signals.map((s) => ({
    kind: s.kind as AiSignal['kind'],
    suggests: s.suggests,
    detail: s.detail,
    score: s.score,
  }));
}

@Injectable()
export class MediaView {
  constructor(private readonly storage: StorageService) {}

  async urls(row: Pick<MediaRow, 'renditions' | 'status'>): Promise<MediaUrls> {
    const urls: MediaUrls = { thumb: null, medium: null, large: null, video: null, poster: null };
    if (row.status !== 'READY') return urls;
    for (const r of row.renditions) {
      if (r.name in urls) {
        urls[r.name as keyof MediaUrls] = await this.storage.presignView(
          'private',
          r.storageKey,
          r.contentType,
          VIEW_SECONDS,
        );
      }
    }
    return urls;
  }

  async item(row: MediaRow): Promise<MediaItem> {
    const signals = signalsOf(row);
    const suggested = suggestedDisclosure(signals);
    const dispute = row.disputes[0];
    return {
      id: row.id,
      kind: row.kind,
      status: row.status,
      rejectReason: (row.rejectReason as MediaRejectReason | null) ?? null,
      fileName: row.fileName,
      position: row.position,
      aiDisclosure: row.aiDisclosure,
      altEn: row.altEn,
      altUr: row.altUr,
      width: row.width,
      height: row.height,
      durationMs: row.durationMs,
      urls: await this.urls(row),
      signals,
      suggested,
      mismatch: disclosureMismatch(row.aiDisclosure, suggested),
      dispute: dispute
        ? {
            id: dispute.id,
            status: dispute.status,
            declared: dispute.declared,
            suggested: dispute.suggested,
            corrected: dispute.corrected,
            note: dispute.note,
            openedAt: dispute.openedAt.toISOString(),
            resolvedAt: dispute.resolvedAt?.toISOString() ?? null,
          }
        : null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  items(rows: MediaRow[]): Promise<MediaItem[]> {
    return Promise.all(rows.map((row) => this.item(row)));
  }

  /** The first ready photo's thumbnail. */
  async cover(
    rows: { kind: string; status: string; renditions: { name: string; storageKey: string }[] }[],
  ): Promise<string | null> {
    const first = rows.find((r) => r.kind === 'IMAGE' && r.status === 'READY');
    const thumb = first?.renditions.find((r) => r.name === 'thumb');
    if (!thumb) return null;
    return this.storage.presignView('private', thumb.storageKey, 'image/webp', VIEW_SECONDS);
  }
}
