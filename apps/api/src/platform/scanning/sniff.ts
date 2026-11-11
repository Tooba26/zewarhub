import type { DocumentType } from '@zewarhub/contracts';

/**
 * Works out a file's real type from its first bytes. The name and the type the browser reported
 * are both chosen by the uploader, so neither is trusted.
 */
export function sniffDocumentType(bytes: Uint8Array): DocumentType | null {
  const starts = (...signature: number[]) =>
    signature.every((byte, index) => bytes[index] === byte);
  const ascii = (offset: number, text: string) =>
    Array.from({ length: text.length }, (_, index) => index).every(
      (index) => bytes[offset + index] === text.charCodeAt(index),
    );

  if (ascii(0, '%PDF-')) return 'application/pdf';
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'image/webp';
  return null;
}

export type SniffedMedia =
  'image/jpeg' | 'image/png' | 'image/webp' | 'video/mp4' | 'video/quicktime' | 'video/webm';

/** The real type of a product photo or video, from its first bytes. */
export function sniffMediaType(bytes: Uint8Array): SniffedMedia | null {
  const image = sniffDocumentType(bytes);
  if (image && image !== 'application/pdf') return image;
  const ascii = (offset: number, text: string) =>
    bytes.length >= offset + text.length &&
    Array.from(text).every((ch, i) => bytes[offset + i] === ch.charCodeAt(0));
  // ISO base media files start with a size and an 'ftyp' box naming the brand.
  if (ascii(4, 'ftyp')) return ascii(8, 'qt  ') ? 'video/quicktime' : 'video/mp4';
  // Matroska's EBML header; WebM names itself as the document type near the start.
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    const head = Buffer.from(bytes.subarray(0, 64)).toString('latin1');
    return head.includes('webm') ? 'video/webm' : null;
  }
  return null;
}

/** MP4 and QuickTime are the same container family, and phones label them loosely. */
export function sameMediaFamily(declared: string, detected: SniffedMedia): boolean {
  if (declared === detected) return true;
  const iso = ['video/mp4', 'video/quicktime'];
  return iso.includes(declared) && iso.includes(detected);
}
