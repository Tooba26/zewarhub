import { describe, expect, it } from 'vitest';
import {
  allowedActions,
  listingWarnings,
  mgToTola,
  normaliseTag,
  publishChecks,
  stockMovementInputSchema,
  updateProductSchema,
  variantInputSchema,
  type ProductForChecks,
} from './catalog.js';

const ring: ProductForChecks = {
  productType: 'FINE_JEWELLERY',
  titleEn: '22K bridal ring',
  descriptionEn: 'Hand-finished 22K gold ring with a polki centre stone.',
  categoryId: '01970000-0000-7000-8000-000000000001',
  jewellery: { metal: 'GOLD', fineness: 916, hallmark: null },
  artificial: { baseMaterial: null, plating: null, stones: null },
  artifact: {
    material: null,
    lengthMm: null,
    widthMm: null,
    heightMm: null,
    maker: null,
    technique: null,
  },
  variants: [{ sku: 'RNG-1', priceMinor: 41_200_000, netWeightMg: 4_210 }],
  media: [{ kind: 'IMAGE', status: 'READY', aiDisclosure: 'NOT_AI' }],
};

const failing = (checks: ReturnType<typeof publishChecks>) =>
  checks.filter((c) => !c.ok).map((c) => c.key);

describe('publish checks', () => {
  it('pass for a complete fine jewellery product in an approved store', () => {
    expect(failing(publishChecks(ring, 'APPROVED'))).toEqual([]);
  });

  it('block every store that is not approved', () => {
    for (const status of ['DRAFT', 'UNDER_REVIEW', 'SUSPENDED', 'REJECTED'] as const) {
      expect(failing(publishChecks(ring, status))).toEqual(['STORE_APPROVED']);
    }
  });

  it('need metal, purity and a net weight on every variant for fine jewellery', () => {
    const noWeight = {
      ...ring,
      variants: [...ring.variants, { sku: 'RNG-2', priceMinor: 1, netWeightMg: null }],
    };
    expect(failing(publishChecks(noWeight, 'APPROVED'))).toEqual(['DETAILS']);
    const noPurity = { ...ring, jewellery: { ...ring.jewellery, fineness: null } };
    expect(failing(publishChecks(noPurity, 'APPROVED'))).toEqual(['DETAILS']);
  });

  it('need at least one processed photo; a video or a photo still processing is not enough', () => {
    expect(failing(publishChecks({ ...ring, media: [] }, 'APPROVED'))).toEqual(['IMAGES']);
    const pending: ProductForChecks = {
      ...ring,
      media: [
        { kind: 'IMAGE', status: 'PROCESSING', aiDisclosure: 'NOT_AI' },
        { kind: 'VIDEO', status: 'READY', aiDisclosure: 'NOT_AI' },
      ],
    };
    expect(failing(publishChecks(pending, 'APPROVED'))).toEqual(['IMAGES']);
  });

  it('need an AI disclosure on all media except rejected uploads', () => {
    const missing: ProductForChecks = {
      ...ring,
      media: [...ring.media, { kind: 'IMAGE', status: 'READY', aiDisclosure: null }],
    };
    expect(failing(publishChecks(missing, 'APPROVED'))).toEqual(['AI_DISCLOSURE']);
    const rejected: ProductForChecks = {
      ...ring,
      media: [...ring.media, { kind: 'IMAGE', status: 'REJECTED', aiDisclosure: null }],
    };
    expect(failing(publishChecks(rejected, 'APPROVED'))).toEqual([]);
  });

  it('need a SKU and a price on every variant', () => {
    const free = { ...ring, variants: [{ sku: 'RNG-1', priceMinor: 0, netWeightMg: 1 }] };
    const noSku = { ...ring, variants: [{ sku: null, priceMinor: 5, netWeightMg: 1 }] };
    expect(failing(publishChecks(free, 'APPROVED'))).toEqual(['VARIANTS']);
    expect(failing(publishChecks(noSku, 'APPROVED'))).toEqual(['VARIANTS']);
  });

  it('use the details of the product type, not fine jewellery rules, for other types', () => {
    const bangle: ProductForChecks = {
      ...ring,
      productType: 'ARTIFICIAL_JEWELLERY',
      jewellery: { metal: null, fineness: null, hallmark: null },
      artificial: { baseMaterial: 'BRASS', plating: 'GOLD', stones: null },
      variants: [{ sku: 'BNG-1', priceMinor: 250_000, netWeightMg: null }],
    };
    expect(failing(publishChecks(bangle, 'APPROVED'))).toEqual([]);
    const art: ProductForChecks = {
      ...bangle,
      productType: 'HANDMADE_ART',
      artifact: { ...ring.artifact, material: '' },
    };
    expect(failing(publishChecks(art, 'APPROVED'))).toEqual(['DETAILS']);
  });

  it('need a description long enough to describe the piece', () => {
    expect(failing(publishChecks({ ...ring, descriptionEn: 'Nice ring' }, 'APPROVED'))).toEqual([
      'DESCRIPTION',
    ]);
  });
});

describe('listing warnings', () => {
  const artificial = (texts: string[], plating: 'GOLD' | null = null) =>
    listingWarnings({ productType: 'ARTIFICIAL_JEWELLERY', plating, texts });

  it('warn about karat and real-gold claims on artificial jewellery', () => {
    expect(artificial(['Bridal set in 22K'])).toEqual([
      { code: 'PRECIOUS_METAL_CLAIM', phrase: '22K' },
    ]);
    expect(artificial(['Real gold look']).map((w) => w.code)).toEqual(['PRECIOUS_METAL_CLAIM']);
    expect(artificial(['خالص سونا کا سیٹ']).map((w) => w.code)).toEqual(['PRECIOUS_METAL_CLAIM']);
  });

  it('accept the same words when the listing says it is plated', () => {
    expect(artificial(['22K gold plated bangles'])).toEqual([]);
    expect(artificial(['Real gold look', 'Brass with gold-tone polish'])).toEqual([]);
  });

  it('warn about antique claims on handmade art, in English and Urdu', () => {
    const art = (t: string) =>
      listingWarnings({ productType: 'HANDMADE_ART', plating: null, texts: [t] }).map(
        (w) => w.code,
      );
    expect(art('Antique Mughal mirror work')).toEqual(['ANTIQUE_CLAIM']);
    expect(art('نوادرات میں سے ایک')).toEqual(['ANTIQUE_CLAIM']);
    expect(art('Hand-painted truck art tray')).toEqual([]);
  });

  it('never warn fine jewellery about purity, which it is expected to state', () => {
    expect(
      listingWarnings({ productType: 'FINE_JEWELLERY', plating: null, texts: ['Pure gold 24K'] }),
    ).toEqual([]);
  });
});

describe('inputs', () => {
  it('refuse a net weight above the gross weight', () => {
    const result = variantInputSchema.safeParse({
      label: null,
      sku: 'A-1',
      priceMinor: 1,
      size: null,
      grossWeightMg: 4_000,
      netWeightMg: 4_500,
    });
    expect(result.success).toBe(false);
  });

  it('refuse a stock reason that moves the wrong way', () => {
    expect(stockMovementInputSchema.safeParse({ delta: 5, reason: 'SOLD' }).success).toBe(false);
    expect(stockMovementInputSchema.safeParse({ delta: -2, reason: 'SOLD' }).success).toBe(true);
    expect(stockMovementInputSchema.safeParse({ delta: -2, reason: 'ADJUSTMENT' }).success).toBe(
      true,
    );
  });

  it('normalise and de-duplicate tags', () => {
    expect(normaliseTag('  Bridal   SET ')).toBe('bridal set');
    const parsed = updateProductSchema.parse({ version: 0, tags: ['Bridal', 'bridal ', ' '] });
    expect(parsed.tags).toEqual(['bridal']);
  });

  it('convert milligrams to tola at the market size', () => {
    expect(mgToTola(11_664)).toBe(1);
  });

  it('offer only the lifecycle actions allowed from each status', () => {
    expect(allowedActions('DRAFT')).toEqual(['publish', 'archive']);
    expect(allowedActions('PUBLISHED')).toEqual(['unpublish', 'archive']);
    expect(allowedActions('ARCHIVED')).toEqual(['restore']);
  });
});
