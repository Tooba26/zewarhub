import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { differenceHash, hammingDistance, SAME_IMAGE_BITS } from './dhash.js';
import { normaliseName, normalisePhone, registrableDomain } from './normalise.js';
import { isNonPublicAddress } from './safe-fetch.js';

/** A photo-like picture: smooth gradients with one bright shape, placed by the seed. */
function picture(seed: number, width = 200): Promise<Buffer> {
  const size = 64;
  const pixels = Buffer.alloc(size * size * 3);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = (y * size + x) * 3;
      const inShape = Math.hypot(x - ((seed * 13) % size), y - ((seed * 29) % size)) < 14;
      const base = seed % 2 === 0 ? x * 4 : y * 4;
      pixels[i] = inShape ? 250 : base % 256;
      pixels[i + 1] = inShape ? 240 : (255 - base) % 256;
      pixels[i + 2] = (x + y + seed * 40) % 256;
    }
  }
  return sharp(pixels, { raw: { width: size, height: size, channels: 3 } })
    .resize(width)
    .jpeg({ quality: 90 })
    .toBuffer();
}

describe('perceptual hash', () => {
  it('matches the same picture re-saved at another size and quality', async () => {
    const original = await picture(3);
    const resaved = await sharp(original).resize(120).jpeg({ quality: 55 }).toBuffer();
    const distance = hammingDistance(await differenceHash(original), await differenceHash(resaved));
    expect(distance).toBeLessThanOrEqual(SAME_IMAGE_BITS);
  });

  it('tells different pictures apart', async () => {
    const distance = hammingDistance(
      await differenceHash(await picture(3)),
      await differenceHash(await picture(8)),
    );
    expect(distance).toBeGreaterThan(SAME_IMAGE_BITS);
  });
});

describe('normalising identifiers', () => {
  it('finds the registrable domain, including Pakistani second levels', () => {
    expect(registrableDomain('https://shop.noor.com.pk/rings')).toBe('noor.com.pk');
    expect(registrableDomain('https://www.Noor.PK')).toBe('noor.pk');
    expect(registrableDomain('https://noor.example')).toBe('noor.example');
    expect(registrableDomain('https://127.0.0.1')).toBeNull();
    expect(registrableDomain('not a url')).toBeNull();
  });

  it('compares phones and names loosely', () => {
    expect(normalisePhone('0300 1234567')).toBe('+923001234567');
    expect(normalisePhone('+92 300 1234567')).toBe('+923001234567');
    expect(normaliseName('Noor Jewellers (Pvt.) Ltd')).toBe(normaliseName('noor jewellers'));
  });
});

describe('server-side request forgery guard', () => {
  it('refuses private, loopback, link-local and metadata addresses', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '::1',
      'fd00::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      'not-an-ip',
    ]) {
      expect(isNonPublicAddress(ip), ip).toBe(true);
    }
    expect(isNonPublicAddress('8.8.8.8')).toBe(false);
    expect(isNonPublicAddress('2606:4700:4700::1111')).toBe(false);
  });
});
