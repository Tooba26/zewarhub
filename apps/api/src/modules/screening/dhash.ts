import sharp from 'sharp';

/** Hashes differing in this many of 64 bits or fewer are treated as the same picture. Unrelated pictures differ in about 32. */
export const SAME_IMAGE_BITS = 8;

/**
 * A 64-bit difference hash: the image is shrunk to 9×8 grey pixels, and each bit records whether a
 * pixel is brighter than its right-hand neighbour. Re-saving, resizing or light edits barely change
 * it, so copies match without any external service. Heavier edits can defeat it.
 */
export async function differenceHash(image: Uint8Array): Promise<bigint> {
  const pixels = await sharp(image, { limitInputPixels: 40_000_000 })
    .rotate()
    .greyscale()
    .resize(9, 8, { fit: 'fill' })
    .raw()
    .toBuffer();
  let hash = 0n;
  for (let row = 0; row < 8; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      const left = pixels[row * 9 + col] ?? 0;
      const right = pixels[row * 9 + col + 1] ?? 0;
      hash = (hash << 1n) | (left > right ? 1n : 0n);
    }
  }
  // Stored as a signed 64-bit integer in PostgreSQL.
  return BigInt.asIntN(64, hash);
}

export function hammingDistance(a: bigint, b: bigint): number {
  let x = BigInt.asUintN(64, a ^ b);
  let count = 0;
  while (x) {
    count += Number(x & 1n);
    x >>= 1n;
  }
  return count;
}
