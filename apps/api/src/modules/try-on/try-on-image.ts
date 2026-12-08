import { TRY_ON_MAX_SIDE, TRY_ON_MIN_SIDE, type TryOnRejectReason } from '@zewarhub/contracts';
import sharp from 'sharp';

/** Alpha below this is background; the browser tool writes 0 there. */
const SOLID_ALPHA = 32;
/** A cut-out has real background removed, and something left. */
const MIN_CLEAR_SHARE = 0.08;
const MIN_SOLID_SHARE = 0.01;

export type CutOut =
  | { ok: true; bytes: Buffer; width: number; height: number }
  | { ok: false; reason: TryOnRejectReason };

/**
 * Checks that an upload really is a cut-out, trims the empty margin so the image is exactly as
 * big as the piece, and re-encodes it. The piece's real size is tied to the trimmed image, so a
 * loose margin would draw it too small.
 */
export async function prepareCutOut(input: Uint8Array): Promise<CutOut> {
  let raw: { data: Buffer; info: { width: number; height: number } };
  try {
    const image = sharp(input, { limitInputPixels: 40_000_000 }).rotate();
    const meta = await image.metadata();
    if (!meta.hasAlpha) return { ok: false, reason: 'NOT_CUT_OUT' };
    raw = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  } catch {
    return { ok: false, reason: 'UNSUPPORTED_TYPE' };
  }
  const { data, info } = raw;
  const { width, height } = info;
  let solid = 0;
  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if ((data[(y * width + x) * 4 + 3] ?? 0) < SOLID_ALPHA) continue;
      solid += 1;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  const total = width * height;
  if (solid / total < MIN_SOLID_SHARE || 1 - solid / total < MIN_CLEAR_SHARE) {
    return { ok: false, reason: 'NOT_CUT_OUT' };
  }
  const box = { left, top, width: right - left + 1, height: bottom - top + 1 };
  if (Math.max(box.width, box.height) < TRY_ON_MIN_SIDE) return { ok: false, reason: 'TOO_SMALL' };

  const out = await sharp(data, { raw: { width, height, channels: 4 } })
    .extract(box)
    .resize(TRY_ON_MAX_SIDE, TRY_ON_MAX_SIDE, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 90, alphaQuality: 100 })
    .toBuffer({ resolveWithObject: true });
  return { ok: true, bytes: out.data, width: out.info.width, height: out.info.height };
}

/** The piece's real width and height, from its longest side and the trimmed image's shape. */
export function sizeInMm(longSideMm: number, width: number, height: number) {
  const scale = longSideMm / Math.max(width, height);
  return {
    widthMm: Math.max(1, Math.round(width * scale)),
    heightMm: Math.max(1, Math.round(height * scale)),
  };
}
