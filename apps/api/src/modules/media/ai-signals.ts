import { inflateSync } from 'node:zlib';
import type { AiDisclosure, AiSignal } from '@zewarhub/contracts';

/**
 * AI-media signals read from a file's own metadata before it is re-encoded (plan section 7). They
 * are hints for people, never verdicts: metadata is easy to strip or forge, and its absence proves
 * nothing. Content Credentials (C2PA) are detected and read, but their signatures are not verified.
 */

type Segment = { kind: 'exif' | 'xmp' | 'c2pa' | 'text'; bytes: Uint8Array };

const MAX_INFLATED = 1024 * 1024;
const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');
const startsWith = (bytes: Uint8Array, offset: number, text: string) =>
  bytes.length >= offset + text.length &&
  Array.from(text).every((ch, i) => bytes[offset + i] === ch.charCodeAt(0));

function jpegSegments(bytes: Uint8Array): Segment[] {
  const out: Segment[] = [];
  let pos = 2;
  while (pos + 4 <= bytes.length) {
    if (bytes[pos] !== 0xff) break;
    const marker = bytes[pos + 1] ?? 0;
    if (marker === 0xff) {
      pos += 1;
      continue;
    }
    // Start of scan or end of image: the metadata is all before this.
    if (marker === 0xda || marker === 0xd9) break;
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      pos += 2;
      continue;
    }
    const length = ((bytes[pos + 2] ?? 0) << 8) | (bytes[pos + 3] ?? 0);
    if (length < 2) break;
    const payload = bytes.subarray(pos + 4, Math.min(bytes.length, pos + 2 + length));
    if (marker === 0xe1) {
      if (startsWith(payload, 0, 'Exif')) out.push({ kind: 'exif', bytes: payload });
      else if (startsWith(payload, 0, 'http://ns.adobe.com/'))
        out.push({ kind: 'xmp', bytes: payload });
    } else if (marker === 0xeb && startsWith(payload, 0, 'JP')) {
      out.push({ kind: 'c2pa', bytes: payload });
    } else if (marker === 0xfe || marker === 0xed) {
      out.push({ kind: 'text', bytes: payload });
    }
    pos += 2 + length;
  }
  return out;
}

function inflate(bytes: Uint8Array): Uint8Array | null {
  try {
    return inflateSync(bytes, { maxOutputLength: MAX_INFLATED });
  } catch {
    return null;
  }
}

function pngSegments(bytes: Uint8Array): Segment[] {
  const out: Segment[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8;
  while (pos + 12 <= bytes.length) {
    const length = view.getUint32(pos);
    const type = latin1(bytes.subarray(pos + 4, pos + 8));
    const data = bytes.subarray(pos + 8, Math.min(bytes.length, pos + 8 + length));
    if (type === 'IEND') break;
    if (type === 'eXIf') out.push({ kind: 'exif', bytes: data });
    else if (type === 'caBX') out.push({ kind: 'c2pa', bytes: data });
    else if (type === 'tEXt') out.push({ kind: 'text', bytes: data });
    else if (type === 'zTXt' || type === 'iTXt') {
      const keywordEnd = data.indexOf(0);
      const keyword = keywordEnd > 0 ? latin1(data.subarray(0, keywordEnd)) : '';
      let text: Uint8Array | null = data;
      if (type === 'zTXt') {
        text = inflate(data.subarray(keywordEnd + 2));
      } else if (data[keywordEnd + 1] === 1) {
        // iTXt: keyword, flag, method, language, translated keyword, then the text.
        let at = keywordEnd + 3;
        for (let nulls = 0; nulls < 2 && at < data.length; at += 1) if (data[at] === 0) nulls += 1;
        text = inflate(data.subarray(at));
      }
      if (text) out.push({ kind: keyword === 'XML:com.adobe.xmp' ? 'xmp' : 'text', bytes: text });
    }
    pos += 12 + length;
  }
  return out;
}

function webpSegments(bytes: Uint8Array): Segment[] {
  const out: Segment[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 12;
  while (pos + 8 <= bytes.length) {
    const type = latin1(bytes.subarray(pos, pos + 4));
    const size = view.getUint32(pos + 4, true);
    const data = bytes.subarray(pos + 8, Math.min(bytes.length, pos + 8 + size));
    if (type === 'EXIF') out.push({ kind: 'exif', bytes: data });
    else if (type === 'XMP ') out.push({ kind: 'xmp', bytes: data });
    else if (type === 'C2PA') out.push({ kind: 'c2pa', bytes: data });
    pos += 8 + size + (size % 2);
  }
  return out;
}

export function metadataSegments(bytes: Uint8Array, type: string): Segment[] {
  if (type === 'image/jpeg') return jpegSegments(bytes);
  if (type === 'image/png') return pngSegments(bytes);
  if (type === 'image/webp') return webpSegments(bytes);
  return [];
}

// IPTC digital source types (cv.iptc.org/newscodes/digitalsourcetype).
const COMPOSITE_AI = /compositeWithTrainedAlgorithmicMedia/;
const GENERATED_AI = /(?<![A-Za-z])trainedAlgorithmicMedia/;

const TOOLS: { name: string; pattern: RegExp; suggests: AiDisclosure }[] = [
  { name: 'Midjourney', pattern: /\bmidjourney\b/i, suggests: 'AI_GENERATED' },
  { name: 'DALL-E', pattern: /\bdall[-·.\s]?e\b/i, suggests: 'AI_GENERATED' },
  { name: 'Stable Diffusion', pattern: /\bstable[\s-]?diffusion\b/i, suggests: 'AI_GENERATED' },
  { name: 'Ideogram', pattern: /\bideogram\b/i, suggests: 'AI_GENERATED' },
  { name: 'Leonardo.Ai', pattern: /\bleonardo\.ai\b/i, suggests: 'AI_GENERATED' },
  { name: 'NovelAI', pattern: /\bnovelai\b/i, suggests: 'AI_GENERATED' },
  { name: 'FLUX', pattern: /\bflux\.1\b/i, suggests: 'AI_GENERATED' },
  { name: 'Bing Image Creator', pattern: /\bbing image creator\b/i, suggests: 'AI_GENERATED' },
  { name: 'OpenAI', pattern: /\b(?:openai|chatgpt)\b/i, suggests: 'AI_GENERATED' },
  { name: 'Gemini', pattern: /\bgoogle gemini\b|\bgemini image\b/i, suggests: 'AI_GENERATED' },
  { name: 'Adobe Firefly', pattern: /\bfirefly\b/i, suggests: 'AI_EDITED' },
  { name: 'Generative Fill', pattern: /\bgenerative (?:fill|expand)\b/i, suggests: 'AI_EDITED' },
  { name: 'Magic Editor', pattern: /\bmagic editor\b/i, suggests: 'AI_EDITED' },
];

/** Known AI tools named in metadata text, such as a Software or CreatorTool tag. */
export function toolSignals(text: string): AiSignal[] {
  return TOOLS.filter((t) => t.pattern.test(text)).map((t) => ({
    kind: 'AI_SOFTWARE_TAG',
    suggests: t.suggests,
    detail: t.name,
    score: null,
  }));
}

function sourceTypeSignals(text: string, kind: 'C2PA_AI_SOURCE' | 'IPTC_AI_SOURCE'): AiSignal[] {
  const out: AiSignal[] = [];
  if (COMPOSITE_AI.test(text)) {
    out.push({
      kind,
      suggests: 'AI_EDITED',
      detail: 'compositeWithTrainedAlgorithmicMedia',
      score: null,
    });
  }
  if (GENERATED_AI.test(text)) {
    out.push({ kind, suggests: 'AI_GENERATED', detail: 'trainedAlgorithmicMedia', score: null });
  }
  return out;
}

/** Every signal found in a photo's metadata. Duplicates are merged. */
export function imageSignals(bytes: Uint8Array, type: string): AiSignal[] {
  const segments = metadataSegments(bytes, type);
  const textOf = (kinds: Segment['kind'][]) =>
    segments
      .filter((s) => kinds.includes(s.kind))
      .map((s) => Buffer.from(s.bytes).toString(s.kind === 'xmp' ? 'utf8' : 'latin1'))
      .join('\n');

  const signals: AiSignal[] = [];
  const c2pa = textOf(['c2pa']);
  if (c2pa) {
    signals.push({
      kind: 'C2PA_MANIFEST',
      suggests: null,
      detail: 'Content Credentials present (signature not verified)',
      score: null,
    });
    signals.push(...sourceTypeSignals(c2pa, 'C2PA_AI_SOURCE'));
  }
  signals.push(...sourceTypeSignals(textOf(['xmp']), 'IPTC_AI_SOURCE'));
  signals.push(...toolSignals(textOf(['exif', 'xmp', 'text', 'c2pa'])));

  const seen = new Set<string>();
  return signals.filter((s) => {
    const key = `${s.kind}:${s.detail}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
