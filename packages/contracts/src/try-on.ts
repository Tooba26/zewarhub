import { z } from 'zod';

/**
 * Try-on (M15b): a preview drawn in the customer's own browser. Each piece needs a clean cut-out
 * on a transparent background and its real size, so it can be drawn at true scale.
 */

/** How a piece hangs. An earring image shows one of the pair; it is mirrored for the other ear. */
export const TRY_ON_KINDS = ['EARRING', 'NECKLACE', 'TIKKA'] as const;
export type TryOnKind = (typeof TRY_ON_KINDS)[number];

export const TRY_ON_STATUSES = [
  'AWAITING_UPLOAD',
  'PROCESSING',
  'READY',
  'REJECTED',
  'FAILED',
] as const;
export type TryOnStatus = (typeof TRY_ON_STATUSES)[number];

export const TRY_ON_REJECT_REASONS = [
  'TOO_LARGE',
  'EMPTY',
  'MALWARE',
  'UNSUPPORTED_TYPE',
  /** The background was not removed, or nothing was left of the piece. */
  'NOT_CUT_OUT',
  'TOO_SMALL',
] as const;
export type TryOnRejectReason = (typeof TRY_ON_REJECT_REASONS)[number];

/** Cut-outs are PNG: the one format every browser can write with transparency. */
export const TRY_ON_UPLOAD_TYPE = 'image/png';
export const TRY_ON_MAX_BYTES = 6 * 1024 * 1024;
/** The longest side kept, and the shortest a usable cut-out may have, in pixels. */
export const TRY_ON_MAX_SIDE = 1024;
export const TRY_ON_MIN_SIDE = 96;
export const TRY_ON_MIN_MM = 3;
export const TRY_ON_MAX_MM = 600;

export const createTryOnSchema = z
  .object({
    kind: z.enum(TRY_ON_KINDS),
    /** The longest side of the piece as the image shows it, in millimetres. */
    longSideMm: z.number().int().min(TRY_ON_MIN_MM).max(TRY_ON_MAX_MM),
    sizeBytes: z.number().int().min(1).max(TRY_ON_MAX_BYTES),
  })
  .strict();
export type CreateTryOn = z.infer<typeof createTryOnSchema>;

export interface TryOnTicket {
  url: string;
  fields: Record<string, string>;
  expiresAt: string;
}

/** What the seller sees of their try-on image. */
export interface TryOnAsset {
  kind: TryOnKind;
  status: TryOnStatus;
  rejectReason: TryOnRejectReason | null;
  longSideMm: number;
  widthMm: number | null;
  heightMm: number | null;
  /** A short-lived link to the checked image, once it is ready. */
  url: string | null;
}

/** What a customer's browser needs to draw the piece at true size. */
export interface PublicTryOn {
  kind: TryOnKind;
  url: string;
  widthMm: number;
  heightMm: number;
}

/** How many pieces can be tried on together. */
export const TRY_ON_MAX_PIECES = 4;
