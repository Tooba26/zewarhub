import { MAX_IMAGE_PIXELS, MIN_IMAGE_SIDE, type MediaRejectReason } from '@zewarhub/contracts';
import sharp from 'sharp';

export const IMAGE_RENDITIONS = [
  { name: 'thumb', size: 400 },
  { name: 'medium', size: 1000 },
  { name: 'large', size: 2000 },
] as const;

export interface Rendition {
  name: string;
  bytes: Uint8Array;
  contentType: string;
  width: number;
  height: number;
}

export type ProcessedImage =
  | { ok: true; width: number; height: number; renditions: Rendition[] }
  | { ok: false; reason: MediaRejectReason };

/**
 * Re-encodes a photo into WebP sizes for the catalog. Decoding and re-encoding drops everything
 * but the pixels: EXIF, GPS position, XMP, Content Credentials and anything hidden after the image
 * data. The first frame of an animation is used. Nothing is enlarged.
 */
export async function processImage(bytes: Uint8Array): Promise<ProcessedImage> {
  let width: number;
  let height: number;
  try {
    const meta = await sharp(bytes, { limitInputPixels: false }).metadata();
    // Sideways photos are stored as shot, with a rotation flag; measure them as seen.
    const turned = (meta.orientation ?? 1) >= 5;
    width = turned ? meta.height : meta.width;
    height = turned ? meta.width : meta.height;
  } catch {
    return { ok: false, reason: 'UNREADABLE' };
  }
  if (width * height > MAX_IMAGE_PIXELS) return { ok: false, reason: 'TOO_MANY_PIXELS' };
  if (Math.min(width, height) < MIN_IMAGE_SIDE) return { ok: false, reason: 'TOO_SMALL' };

  try {
    const renditions: Rendition[] = [];
    for (const { name, size } of IMAGE_RENDITIONS) {
      const { data, info } = await sharp(bytes, { limitInputPixels: MAX_IMAGE_PIXELS })
        .rotate()
        .resize(size, size, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer({ resolveWithObject: true });
      renditions.push({
        name,
        bytes: data,
        contentType: 'image/webp',
        width: info.width,
        height: info.height,
      });
    }
    return { ok: true, width, height, renditions };
  } catch {
    return { ok: false, reason: 'UNREADABLE' };
  }
}

/** A poster frame from a video, as WebP. */
export async function posterFrom(png: Uint8Array): Promise<Rendition> {
  const { data, info } = await sharp(png, { limitInputPixels: MAX_IMAGE_PIXELS })
    .resize(1000, 1000, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer({ resolveWithObject: true });
  return {
    name: 'poster',
    bytes: data,
    contentType: 'image/webp',
    width: info.width,
    height: info.height,
  };
}
