import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { prepareCutOut, sizeInMm } from './try-on-image.js';

const clear = { r: 0, g: 0, b: 0, alpha: 0 };
const gold = { r: 212, g: 175, b: 55, alpha: 1 };

/** A gold piece of the given size somewhere on a transparent canvas. */
const cutOut = async (
  canvas: number,
  piece: { width: number; height: number; left: number; top: number },
  format: 'png' | 'webp' = 'png',
) =>
  sharp({ create: { width: canvas, height: canvas, channels: 4, background: clear } })
    .composite([
      {
        input: await sharp({
          create: { width: piece.width, height: piece.height, channels: 4, background: gold },
        })
          .png()
          .toBuffer(),
        left: piece.left,
        top: piece.top,
      },
    ])
    [format]()
    .toBuffer();

describe('try-on cut-outs', () => {
  it('trims the empty margin, so the image is exactly as big as the piece', async () => {
    const out = await prepareCutOut(
      await cutOut(800, { width: 200, height: 400, left: 100, top: 300 }),
    );
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect([out.width, out.height]).toEqual([200, 400]);
    const meta = await sharp(out.bytes).metadata();
    expect(meta.format).toBe('webp');
    // An earring 40 mm long and half as wide.
    expect(sizeInMm(40, out.width, out.height)).toEqual({ widthMm: 20, heightMm: 40 });
  });

  it('shrinks a large cut-out and keeps its shape', async () => {
    const out = await prepareCutOut(
      await cutOut(3000, { width: 2000, height: 1000, left: 500, top: 500 }, 'webp'),
    );
    expect(out).toMatchObject({ ok: true, width: 1024, height: 512 });
    // A nine-megapixel image: slow on a small build machine.
  }, 30_000);

  it('turns away a photo whose background was not removed', async () => {
    const photo = await sharp({
      create: { width: 600, height: 600, channels: 3, background: { r: 250, g: 250, b: 250 } },
    })
      .png()
      .toBuffer();
    expect(await prepareCutOut(photo)).toEqual({ ok: false, reason: 'NOT_CUT_OUT' });
    // An alpha channel with nothing cut away is no better.
    const solid = await sharp({
      create: { width: 600, height: 600, channels: 4, background: gold },
    })
      .png()
      .toBuffer();
    expect(await prepareCutOut(solid)).toEqual({ ok: false, reason: 'NOT_CUT_OUT' });
  });

  it('turns away an image with nothing left, one too small to draw, and a file that is no image', async () => {
    const empty = await sharp({
      create: { width: 600, height: 600, channels: 4, background: clear },
    })
      .png()
      .toBuffer();
    expect(await prepareCutOut(empty)).toEqual({ ok: false, reason: 'NOT_CUT_OUT' });
    const tiny = await cutOut(300, { width: 40, height: 60, left: 10, top: 10 });
    expect(await prepareCutOut(tiny)).toEqual({ ok: false, reason: 'TOO_SMALL' });
    expect(await prepareCutOut(Buffer.from('not an image'))).toEqual({
      ok: false,
      reason: 'UNSUPPORTED_TYPE',
    });
  });
});
