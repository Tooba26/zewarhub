import {
  OUTFIT_PHOTO_MAX_SIDE,
  OUTFIT_PHOTO_MIN_SIDE,
  type RetakeReason,
} from '@zewarhub/contracts';
import sharp from 'sharp';

/** Photos above this many pixels are refused before decoding, so a crafted file cannot use up memory. */
const MAX_PIXELS = 50_000_000;
/** The side the sharpness and brightness checks are made at. */
const CHECK_SIDE = 512;
/** Average brightness (0 to 255) below which a dress cannot be read. */
export const MIN_BRIGHTNESS = 40;
/**
 * Variance of the Laplacian at 512 px. A sharp photo of cloth scores in the hundreds; one that is
 * out of focus or shaken scores in single figures. The line is set low so only clearly blurred
 * photos are turned away.
 */
export const MIN_SHARPNESS = 12;

export type PreparedPhoto =
  | { ok: true; bytes: Uint8Array; width: number; height: number }
  | { ok: false; reason: RetakeReason };

/** Sharpness and brightness of a photo, measured on a small greyscale copy. */
export async function photoMeasures(
  bytes: Uint8Array,
): Promise<{ sharpness: number; brightness: number }> {
  const { data, info } = await sharp(bytes, { limitInputPixels: MAX_PIXELS })
    .rotate()
    .resize(CHECK_SIDE, CHECK_SIDE, { fit: 'inside', withoutEnlargement: true })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  let total = 0;
  for (const v of data) total += v;
  const brightness = total / Math.max(1, data.length);
  // 4-neighbour Laplacian: strong where the picture has fine detail, flat where it is smeared.
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const l =
        (data[i - 1] ?? 0) +
        (data[i + 1] ?? 0) +
        (data[i - width] ?? 0) +
        (data[i + width] ?? 0) -
        4 * (data[i] ?? 0);
      sum += l;
      sumSq += l * l;
      n += 1;
    }
  }
  const mean = n === 0 ? 0 : sum / n;
  return { sharpness: n === 0 ? 0 : sumSq / n - mean * mean, brightness };
}

/**
 * Checks an outfit photo and re-encodes it. Re-encoding keeps only the pixels: the place it was
 * taken, the phone that took it and anything hidden after the image data are all dropped. A photo
 * that is too small, too dark or blurred is turned away with the reason, so the customer gets a
 * specific tip instead of a weak answer.
 */
export async function prepareOutfitPhoto(source: Uint8Array): Promise<PreparedPhoto> {
  let width: number;
  let height: number;
  try {
    const meta = await sharp(source, { limitInputPixels: MAX_PIXELS }).metadata();
    const turned = (meta.orientation ?? 1) >= 5;
    width = turned ? meta.height : meta.width;
    height = turned ? meta.width : meta.height;
  } catch {
    return { ok: false, reason: 'UNREADABLE' };
  }
  if (Math.min(width, height) < OUTFIT_PHOTO_MIN_SIDE) return { ok: false, reason: 'TOO_SMALL' };
  try {
    const { sharpness, brightness } = await photoMeasures(source);
    if (brightness < MIN_BRIGHTNESS) return { ok: false, reason: 'DARK' };
    if (sharpness < MIN_SHARPNESS) return { ok: false, reason: 'BLURRY' };
    const { data, info } = await sharp(source, { limitInputPixels: MAX_PIXELS })
      .rotate()
      .resize(OUTFIT_PHOTO_MAX_SIDE, OUTFIT_PHOTO_MAX_SIDE, {
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 85 })
      .toBuffer({ resolveWithObject: true });
    return { ok: true, bytes: data, width: info.width, height: info.height };
  } catch {
    return { ok: false, reason: 'UNREADABLE' };
  }
}
