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
