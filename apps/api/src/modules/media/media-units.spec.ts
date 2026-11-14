import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { sameMediaFamily, sniffMediaType } from '../../platform/scanning/sniff.js';
import { imageSignals, toolSignals } from './ai-signals.js';
import { detectorSignal, MOCK_AI_MARKER, MockDetector } from './detector.js';
import { processImage } from './image-processing.js';

const photo = (width = 800, height = 600) =>
  sharp({ create: { width, height, channels: 3, background: { r: 180, g: 140, b: 60 } } });

const xmp = (sourceType: string, tool = 'Camera app') =>
  `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" xmlns:xmp="http://ns.adobe.com/xap/1.0/"
 Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/${sourceType}"
 xmp:CreatorTool="${tool}"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;

/** A JPEG with a JUMBF box in an APP11 segment, as Content Credentials are carried. */
function withC2pa(jpeg: Buffer, manifestText: string): Buffer {
  const body = Buffer.concat([
    Buffer.from('JP'),
    Buffer.from([0, 0, 0, 0, 0, 1]),
    Buffer.from([0, 0, 0, 0]),
    Buffer.from('jumb'),
    Buffer.from('jumdc2pa\0'),
    Buffer.from(manifestText, 'latin1'),
  ]);
  const length = body.length + 2;
  const segment = Buffer.concat([Buffer.from([0xff, 0xeb, length >> 8, length & 0xff]), body]);
  return Buffer.concat([jpeg.subarray(0, 2), segment, jpeg.subarray(2)]);
}

describe('media type sniffing', () => {
  it('recognises photos and videos by their first bytes', async () => {
    expect(sniffMediaType(await photo().jpeg().toBuffer())).toBe('image/jpeg');
    expect(sniffMediaType(await photo().png().toBuffer())).toBe('image/png');
    expect(sniffMediaType(await photo().webp().toBuffer())).toBe('image/webp');
    const box = (brand: string) =>
      Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from(`ftyp${brand}`), Buffer.alloc(12)]);
    expect(sniffMediaType(box('isom'))).toBe('video/mp4');
    expect(sniffMediaType(box('qt  '))).toBe('video/quicktime');
    const webm = Buffer.concat([
      Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82]),
      Buffer.from('webm'),
    ]);
    expect(sniffMediaType(webm)).toBe('video/webm');
  });

  it('refuses documents and anything unknown, even with a photo extension', () => {
    expect(sniffMediaType(Buffer.from('%PDF-1.7 ...'))).toBeNull();
    expect(sniffMediaType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(sniffMediaType(Buffer.from('MZ\x90\x00'))).toBeNull();
  });

  it('treats MP4 and QuickTime as one family, and nothing else', () => {
    expect(sameMediaFamily('video/quicktime', 'video/mp4')).toBe(true);
    expect(sameMediaFamily('image/png', 'image/jpeg')).toBe(false);
    expect(sameMediaFamily('video/mp4', 'video/webm')).toBe(false);
  });
});

describe('AI signals from metadata', () => {
  it('finds nothing in an ordinary photo', async () => {
    expect(imageSignals(await photo().jpeg().toBuffer(), 'image/jpeg')).toEqual([]);
  });

  it('reads the IPTC digital source type from XMP in JPEG, PNG and WebP', async () => {
    for (const [format, type] of [
      ['jpeg', 'image/jpeg'],
      ['png', 'image/png'],
      ['webp', 'image/webp'],
    ] as const) {
      const bytes = await photo()
        .withXmp(xmp('trainedAlgorithmicMedia'))
        .toFormat(format)
        .toBuffer();
      expect(imageSignals(bytes, type)).toContainEqual({
        kind: 'IPTC_AI_SOURCE',
        suggests: 'AI_GENERATED',
        detail: 'trainedAlgorithmicMedia',
        score: null,
      });
    }
  });

  it('tells an AI composite from a fully generated picture', async () => {
    const bytes = await photo()
      .withXmp(xmp('compositeWithTrainedAlgorithmicMedia'))
      .jpeg()
      .toBuffer();
    const signals = imageSignals(bytes, 'image/jpeg');
    expect(signals.map((s) => [s.kind, s.suggests])).toEqual([['IPTC_AI_SOURCE', 'AI_EDITED']]);
  });

  it('names AI tools found in EXIF or XMP tags', async () => {
    const exif = await photo()
      .withExif({ IFD0: { Software: 'Midjourney v7' } })
      .jpeg()
      .toBuffer();
    expect(imageSignals(exif, 'image/jpeg')).toEqual([
      { kind: 'AI_SOFTWARE_TAG', suggests: 'AI_GENERATED', detail: 'Midjourney', score: null },
    ]);
    const edited = await photo()
      .withXmp(xmp('digitalCapture', 'Adobe Photoshop 26 (Generative Fill)'))
      .jpeg()
      .toBuffer();
    expect(imageSignals(edited, 'image/jpeg').map((s) => s.detail)).toEqual(['Generative Fill']);
  });

  it('notices Content Credentials and the AI source type they declare', async () => {
    const bytes = withC2pa(
      await photo().jpeg().toBuffer(),
      'c2pa.actions digitalSourceType http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia softwareAgent OpenAI',
    );
    const signals = imageSignals(bytes, 'image/jpeg');
    expect(signals.map((s) => s.kind)).toEqual([
      'C2PA_MANIFEST',
      'C2PA_AI_SOURCE',
      'AI_SOFTWARE_TAG',
    ]);
    expect(signals[0]?.detail).toMatch(/not verified/);
  });

  it('ignores tool names that only appear in the picture data', async () => {
    const bytes = Buffer.concat([await photo().jpeg().toBuffer(), Buffer.from('Midjourney')]);
    expect(imageSignals(bytes, 'image/jpeg')).toEqual([]);
  });

  it('reads tool names from video tags', () => {
    expect(
      toolSignals('encoder=Lavf61\ncomment=Made with Stable Diffusion').map((s) => s.detail),
    ).toEqual(['Stable Diffusion']);
    expect(toolSignals('Lavf61 imagen de producto')).toEqual([]);
  });
});

describe('the detector port', () => {
  it('suggests AI only above the threshold, and records the score either way', async () => {
    const mock = new MockDetector();
    expect(await mock.score(Buffer.from('plain'))).toBeLessThan(0.5);
    expect(await mock.score(Buffer.from(`xx${MOCK_AI_MARKER}xx`))).toBeGreaterThan(0.9);
    expect(detectorSignal(0.97)).toMatchObject({ kind: 'DETECTOR', suggests: 'AI_GENERATED' });
    expect(detectorSignal(0.4)).toMatchObject({ kind: 'DETECTOR', suggests: null, score: 0.4 });
    expect(detectorSignal(null)).toBeNull();
  });
});

describe('image processing', () => {
  it('makes three WebP sizes without enlarging, and drops all metadata', async () => {
    const source = await photo(2400, 1600)
      .withExif({ IFD0: { Software: 'Midjourney', Artist: 'Seller' } })
      .withXmp(xmp('trainedAlgorithmicMedia'))
      .jpeg()
      .toBuffer();
    const result = await processImage(source);
    if (!result.ok) throw new Error(result.reason);
    expect(result).toMatchObject({ width: 2400, height: 1600 });
    expect(result.renditions.map((r) => [r.name, r.width, r.height])).toEqual([
      ['thumb', 400, 267],
      ['medium', 1000, 667],
      ['large', 2000, 1333],
    ]);
    for (const r of result.renditions) {
      const meta = await sharp(r.bytes).metadata();
      expect(meta.format).toBe('webp');
      expect(meta.exif).toBeUndefined();
      expect(meta.xmp).toBeUndefined();
      expect(imageSignals(r.bytes, 'image/webp')).toEqual([]);
    }
    const small = await processImage(await photo(500, 400).png().toBuffer());
    expect(small.ok && small.renditions.map((r) => r.width)).toEqual([400, 500, 500]);
  });

  it('measures rotated phone photos as they are seen', async () => {
    const sideways = await photo(900, 600).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const result = await processImage(sideways);
    expect(result.ok && [result.width, result.height]).toEqual([600, 900]);
    expect(result.ok && [result.renditions[0]?.width, result.renditions[0]?.height]).toEqual([
      267, 400,
    ]);
  });

  // Making a 40-megapixel picture takes several seconds on a shared CI runner.
  it(
    'refuses pictures that are too small, too large or not pictures at all',
    { timeout: 60_000 },
    async () => {
      expect(await processImage(await photo(299, 800).png().toBuffer())).toEqual({
        ok: false,
        reason: 'TOO_SMALL',
      });
      expect(await processImage(await photo(8000, 5001).jpeg().toBuffer())).toEqual({
        ok: false,
        reason: 'TOO_MANY_PIXELS',
      });
      const broken = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200)]);
      expect(await processImage(broken)).toEqual({ ok: false, reason: 'UNREADABLE' });
    },
  );
});
