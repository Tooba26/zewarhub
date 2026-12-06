import { STYLE_FIELDS, type StyleDraft } from '@zewarhub/contracts';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { MockProvider } from '../ai/mock-provider.js';
import {
  classify,
  combine,
  deltaE2000,
  dominantColours,
  foreground,
  hexToLab,
  labToHex,
  measuredMetalTone,
  pixelGrid,
  rgbToLab,
  stoneFamilies,
  type Lab,
  type PixelGrid,
} from './colour.js';
import { isJewellery, mergeProfile, ruleProfile, type ProductFacts } from './rules.js';
import { parseDraft, STYLE_JSON_SCHEMA, stylePrompt } from './style-profile.runner.js';

const close = (a: Lab, b: Lab, within = 0.5) => {
  a.forEach((v, i) => {
    expect(Math.abs(v - (b[i] ?? 0))).toBeLessThan(within);
  });
};

describe('colour science', () => {
  it('converts sRGB to CIELAB (D65)', () => {
    close(rgbToLab(255, 255, 255), [100, 0, 0]);
    close(rgbToLab(0, 0, 0), [0, 0, 0]);
    close(rgbToLab(255, 0, 0), [53.24, 80.09, 67.2]);
    close(rgbToLab(0, 128, 0), [46.23, -51.7, 49.9]);
  });

  it('round-trips through hex', () => {
    for (const hex of ['#d4af37', '#009b5a', '#be1432', '#f5f5f0', '#1a1a1a']) {
      expect(labToHex(hexToLab(hex))).toBe(hex);
    }
  });

  // Reference pairs from Sharma, Wu and Dalal (2005), table 1.
  it.each([
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
    [[50, 2.8361, -74.02], [50, 0, -82.7485], 3.4412],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[50, 2.5, 0], [50, 3.1736, 0.5854], 1.0],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
    [[22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619], 2.0373],
  ] as [Lab, Lab, number][])('CIEDE2000 %j vs %j = %d', (a, b, expected) => {
    expect(deltaE2000(a, b)).toBeCloseTo(expected, 3);
    expect(deltaE2000(b, a)).toBeCloseTo(expected, 3);
  });

  it.each([
    [[212, 175, 55], 'GOLD', true],
    [[184, 134, 11], 'GOLD', true],
    [[0, 155, 90], 'GREEN', false],
    [[190, 20, 50], 'RED', false],
    [[110, 15, 35], 'MAROON', false],
    [[20, 60, 170], 'BLUE', false],
    [[0, 130, 130], 'TEAL', false],
    [[245, 245, 240], 'WHITE', false],
    [[192, 192, 192], 'SILVER', true],
    [[90, 90, 92], 'GREY', true],
    [[15, 15, 15], 'BLACK', false],
    [[235, 125, 160], 'PINK', false],
  ] as [[number, number, number], string, boolean][])('names %j as %s', (rgb, family, metallic) => {
    expect(classify(rgbToLab(...rgb))).toEqual({ family, metallic });
  });
});

/** A plain background with rectangles of colour, like a product shot. */
function grid(
  width: number,
  height: number,
  background: [number, number, number],
  blocks: { x: number; y: number; w: number; h: number; rgb: [number, number, number] }[],
): PixelGrid {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const block = blocks.findLast((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
      const [r, g, b] = block?.rgb ?? background;
      data.set([r, g, b, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

describe('measuring a piece', () => {
  const gold: [number, number, number] = [212, 175, 55];
  const emerald: [number, number, number] = [0, 155, 90];
  const ruby: [number, number, number] = [190, 20, 50];

  it('drops a plain background and finds metal and stones', () => {
    const shot = grid(
      100,
      100,
      [250, 250, 250],
      [
        { x: 20, y: 20, w: 60, h: 60, rgb: gold },
        { x: 30, y: 30, w: 15, h: 15, rgb: emerald },
        { x: 55, y: 55, w: 12, h: 12, rgb: ruby },
      ],
    );
    const colours = dominantColours(foreground(shot));
    expect(colours.map((c) => c.family)).toEqual(['GOLD', 'GREEN', 'RED']);
    expect(colours.some((c) => c.family === 'WHITE')).toBe(false);
    const goldShare = colours[0]?.share ?? 0;
    expect(goldShare).toBeGreaterThan(0.7);
    expect(stoneFamilies(colours)).toEqual(['GREEN', 'RED']);
    expect(measuredMetalTone(colours)).toBe('YELLOW');
  });

  it('works on a dark background too', () => {
    const shot = grid(80, 80, [12, 12, 14], [{ x: 20, y: 20, w: 40, h: 40, rgb: [192, 192, 192] }]);
    const colours = dominantColours(foreground(shot));
    expect(colours.map((c) => c.family)).toEqual(['SILVER']);
    expect(measuredMetalTone(colours)).toBe('WHITE');
    expect(stoneFamilies(colours)).toEqual([]);
  });

  it('keeps the middle of a busy photo when the edges are not plain', () => {
    const shot = grid(
      100,
      100,
      [0, 0, 0],
      [
        { x: 0, y: 0, w: 50, h: 100, rgb: [40, 90, 200] },
        { x: 50, y: 0, w: 50, h: 100, rgb: [235, 130, 40] },
        { x: 25, y: 25, w: 50, h: 50, rgb: gold },
      ],
    );
    const colours = dominantColours(foreground(shot));
    expect(colours[0]?.family).toBe('GOLD');
  });

  it('ignores transparent pixels in a cut-out', () => {
    const shot = grid(60, 60, [0, 0, 0], [{ x: 10, y: 10, w: 40, h: 40, rgb: ruby }]);
    for (let i = 0; i < 60 * 60; i++) {
      const x = i % 60;
      const y = Math.floor(i / 60);
      if (x < 10 || x >= 50 || y < 10 || y >= 50) shot.data[i * 4 + 3] = 0;
    }
    expect(dominantColours(foreground(shot)).map((c) => c.family)).toEqual(['RED']);
  });

  it('decodes a real image file and measures it', async () => {
    const png = await sharp({
      create: { width: 400, height: 400, channels: 3, background: { r: 255, g: 255, b: 255 } },
    })
      .composite([
        {
          input: await sharp({
            create: { width: 200, height: 200, channels: 3, background: { r: 212, g: 175, b: 55 } },
          })
            .png()
            .toBuffer(),
          top: 100,
          left: 100,
        },
      ])
      .webp()
      .toBuffer();
    const measured = dominantColours(foreground(await pixelGrid(png)));
    expect(measured[0]?.family).toBe('GOLD');
    expect(measured[0]?.metallic).toBe(true);
  });

  it('combines photos, each weighing the same', () => {
    const a = dominantColours(
      foreground(grid(80, 80, [250, 250, 250], [{ x: 10, y: 10, w: 60, h: 60, rgb: gold }])),
    );
    const b = dominantColours(
      foreground(grid(80, 80, [250, 250, 250], [{ x: 10, y: 10, w: 60, h: 60, rgb: emerald }])),
    );
    const both = combine([a, b, []]);
    expect(both.map((c) => c.family).sort()).toEqual(['GOLD', 'GREEN']);
    expect(both[0]?.share).toBeCloseTo(0.5, 1);
  });

  it('reports nothing when there is nothing to measure', () => {
    expect(dominantColours([])).toEqual([]);
    expect(combine([])).toEqual([]);
  });
});

const base: ProductFacts = {
  productType: 'ARTIFICIAL_JEWELLERY',
  categorySlug: 'sets',
  titleEn: 'Kundan bridal set with emerald drops',
  titleUr: null,
  descriptionEn: 'Necklace, jhumkay and maang tikka for the barat.',
  tags: [],
  metal: null,
  plating: 'GOLD',
  baseMaterial: 'BRASS',
  stonesText: null,
  gemstones: [],
  netWeightGrams: null,
};

describe('reading the details by rule', () => {
  it('reads a bridal kundan set', () => {
    expect(ruleProfile(base)).toEqual({
      pieceTypes: ['NECKLACE', 'EARRINGS', 'MAANG_TIKKA'],
      metalTone: 'YELLOW',
      styleFamily: 'KUNDAN',
      heaviness: 'BRIDAL',
      necklaceLength: null,
      earringType: 'JHUMKAY',
      occasions: ['BARAT'],
      stoneColours: ['GREEN'],
    });
  });

  it('reads Urdu titles', () => {
    const profile = ruleProfile({
      ...base,
      categorySlug: 'earrings',
      titleEn: 'Earrings',
      titleUr: 'کندن جھمکے',
      descriptionEn: null,
    });
    expect(profile.styleFamily).toBe('KUNDAN');
    expect(profile.earringType).toBe('JHUMKAY');
  });

  it('takes the metal tone from the metal or plating', () => {
    const fine = { ...base, productType: 'FINE_JEWELLERY' as const, plating: null };
    expect(ruleProfile({ ...fine, metal: 'GOLD' }).metalTone).toBe('YELLOW');
    expect(ruleProfile({ ...fine, metal: 'SILVER' }).metalTone).toBe('WHITE');
    expect(ruleProfile({ ...base, plating: 'ROSE_GOLD' }).metalTone).toBe('ROSE');
    expect(ruleProfile({ ...base, titleEn: 'Oxidised jhumkay', plating: 'NONE' }).metalTone).toBe(
      'OXIDISED',
    );
  });

  it('does not read "white gold" as white stones', () => {
    const ring = ruleProfile({
      ...base,
      productType: 'FINE_JEWELLERY',
      categorySlug: 'rings',
      titleEn: '18K white gold band',
      descriptionEn: null,
      metal: 'GOLD',
      plating: null,
    });
    expect(ring.metalTone).toBe('WHITE');
    expect(ring.stoneColours).toEqual([]);
    expect(ring.pieceTypes).toEqual(['RING']);
  });

  it('guesses nothing it cannot read', () => {
    const plain = ruleProfile({
      ...base,
      categorySlug: null,
      titleEn: 'Item 42',
      descriptionEn: null,
      plating: null,
    });
    expect(plain).toEqual({
      pieceTypes: [],
      metalTone: null,
      styleFamily: null,
      heaviness: null,
      necklaceLength: null,
      earringType: null,
      occasions: [],
      stoneColours: [],
    });
  });

  it('reads necklace length and weight', () => {
    const haar = ruleProfile({
      ...base,
      categorySlug: 'necklaces',
      titleEn: 'Rani haar',
      descriptionEn: null,
      netWeightGrams: 95,
    });
    expect(haar.necklaceLength).toBe('RANI_HAAR');
    expect(haar.heaviness).toBe('HEAVY');
  });

  it('knows which handmade art is jewellery', () => {
    expect(isJewellery({ ...base, productType: 'HANDMADE_ART', categorySlug: 'wall-art' })).toBe(
      false,
    );
    expect(isJewellery({ ...base, productType: 'HANDMADE_ART', categorySlug: 'earrings' })).toBe(
      true,
    );
    expect(isJewellery(base)).toBe(true);
  });
});

const draft = (overrides: Partial<StyleDraft> = {}): StyleDraft => ({
  isJewellery: true,
  pieceTypes: { value: ['NECKLACE', 'EARRINGS'], confidence: 0.9 },
  metalTone: { value: 'ANTIQUE', confidence: 0.85 },
  styleFamily: { value: 'POLKI', confidence: 0.8 },
  heaviness: { value: 'HEAVY', confidence: 0.9 },
  necklaceLength: { value: 'COLLAR', confidence: 0.7 },
  earringType: { value: 'CHANDBALI', confidence: 0.75 },
  occasions: { value: ['WALIMA'], confidence: 0.8 },
  stoneColours: { value: ['RED'], confidence: 0.8 },
  ...overrides,
});

describe('merging a profile', () => {
  const rules = ruleProfile(base);

  it('keeps every field the seller set, even against a confident draft', () => {
    const merged = mergeProfile({
      current: { ...rules, styleFamily: 'JADAU', stoneColours: [] },
      sellerFields: ['styleFamily', 'stoneColours'],
      rules,
      draft: draft(),
      measured: [],
    });
    expect(merged.values.styleFamily).toBe('JADAU');
    expect(merged.values.stoneColours).toEqual([]);
    expect(merged.sources.styleFamily).toBe('SELLER');
    expect(merged.sources.stoneColours).toBe('SELLER');
    // Everything else follows the confident draft.
    expect(merged.values.metalTone).toBe('ANTIQUE');
    expect(merged.sources.metalTone).toBe('AI');
  });

  it('falls back to the rules when the model is unsure', () => {
    const unsure = draft({ styleFamily: { value: 'POLKI', confidence: 0.4 } });
    const merged = mergeProfile({
      current: null,
      sellerFields: [],
      rules,
      draft: unsure,
      measured: [],
    });
    expect(merged.values.styleFamily).toBe('KUNDAN');
    expect(merged.sources.styleFamily).toBe('RULES');
    expect(merged.confidence.styleFamily).toBe(0.4);
  });

  it('prefers measured stone colours over what anyone said', () => {
    const measured = [
      {
        lab: [70, 10, 60] as Lab,
        hex: '#d4af37',
        family: 'GOLD' as const,
        share: 0.7,
        metallic: true,
      },
      {
        lab: [55, -45, 15] as Lab,
        hex: '#009b5a',
        family: 'GREEN' as const,
        share: 0.2,
        metallic: false,
      },
    ];
    const merged = mergeProfile({
      current: null,
      sellerFields: [],
      rules,
      draft: draft(),
      measured,
    });
    expect(merged.values.stoneColours).toEqual(['GREEN']);
    expect(merged.sources.stoneColours).toBe('MEASURED');
  });

  it('uses the measured metal tone only as a last resort', () => {
    const measured = [
      {
        lab: [70, 10, 60] as Lab,
        hex: '#d4af37',
        family: 'GOLD' as const,
        share: 0.9,
        metallic: true,
      },
    ];
    const none = { ...rules, metalTone: null };
    const merged = mergeProfile({
      current: null,
      sellerFields: [],
      rules: none,
      draft: draft({ metalTone: { value: null, confidence: 0.2 } }),
      measured,
    });
    expect(merged.values.metalTone).toBe('YELLOW');
    expect(merged.sources.metalTone).toBe('MEASURED');
  });

  it('clears lengths and earring types for pieces that have none', () => {
    const merged = mergeProfile({
      current: null,
      sellerFields: [],
      rules,
      draft: draft({ pieceTypes: { value: ['BANGLES'], confidence: 0.95 } }),
      measured: [],
    });
    expect(merged.values.pieceTypes).toEqual(['BANGLES']);
    expect(merged.values.necklaceLength).toBeNull();
    expect(merged.values.earringType).toBeNull();
    expect(merged.sources.necklaceLength).toBeUndefined();
  });
});

describe('model output', () => {
  it('asks for every field with a confidence', () => {
    expect(STYLE_JSON_SCHEMA['required']).toEqual(['isJewellery', ...STYLE_FIELDS]);
  });

  it('rejects values outside the vocabularies', () => {
    expect(parseDraft(draft())).not.toBeNull();
    expect(
      parseDraft({ ...draft(), styleFamily: { value: 'BAROQUE', confidence: 0.9 } }),
    ).toBeNull();
    expect(parseDraft({ nonsense: true })).toBeNull();
  });

  it('gets a parseable draft from the mock provider', async () => {
    const mock = new MockProvider();
    const result = await mock.structured({
      system: '',
      prompt: stylePrompt(base, 0),
      schema: STYLE_JSON_SCHEMA,
    });
    const parsed = parseDraft(result.json);
    expect(parsed?.styleFamily.value).toBe('KUNDAN');
    expect(parsed?.occasions.value).toEqual(['BARAT', 'WALIMA']);
    expect(parsed?.stoneColours.value).toEqual(['GREEN']);
  });
});
