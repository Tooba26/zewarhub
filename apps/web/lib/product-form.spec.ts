import type { Product } from '@zewarhub/contracts';
import { describe, expect, it } from 'vitest';
import { gramsToMg, paisaToRupees, rupeesToPaisa } from './catalog';
import { emptyVariant, formFromProduct, toUpdate } from './product-form';

const product: Product = {
  id: '01970000-0000-7000-8000-000000000001',
  storeId: '01970000-0000-7000-8000-000000000002',
  productType: 'FINE_JEWELLERY',
  status: 'DRAFT',
  version: 3,
  titleEn: 'Polki ring',
  titleUr: null,
  descriptionEn: null,
  descriptionUr: null,
  categoryId: null,
  tags: ['bridal'],
  collectionIds: [],
  jewellery: { metal: 'GOLD', fineness: 916, hallmark: null },
  gemstones: [{ kind: 'Polki', count: 1, weightPoints: 50 }],
  artificial: { baseMaterial: null, plating: null, stones: null },
  artifact: {
    material: null,
    lengthMm: null,
    widthMm: null,
    heightMm: null,
    maker: null,
    technique: null,
  },
  media: [],
  variants: [
    {
      id: '01970000-0000-7000-8000-000000000003',
      label: 'Size 7',
      sku: 'RNG-7',
      priceMinor: 41_200_050,
      currency: 'PKR',
      size: '7',
      grossWeightMg: 4_500,
      netWeightMg: 4_210,
      stock: { onHand: 0, reserved: 0, lowThreshold: null, low: false },
      hasHistory: false,
    },
  ],
  checks: [],
  warnings: [],
  actions: ['publish', 'archive'],
  updatedAt: '2026-11-10T00:00:00.000Z',
  publishedAt: null,
};

describe('money and weight', () => {
  it('turn typed rupees into exact paisa, and refuse anything ambiguous', () => {
    expect(rupeesToPaisa('41,200.50')).toBe(4_120_050);
    expect(rupeesToPaisa('')).toBe(0);
    expect(rupeesToPaisa('41200.505')).toBeNull();
    expect(rupeesToPaisa('Rs 500')).toBeNull();
    expect(paisaToRupees(4_120_000)).toBe('41200');
    expect(paisaToRupees(4_120_050)).toBe('41200.50');
  });

  it('turn grams into milligrams without floating-point drift', () => {
    expect(gramsToMg('4.21')).toBe(4_210);
    expect(gramsToMg('0.001')).toBe(1);
    expect(gramsToMg('')).toBeNull();
    expect(gramsToMg('4,5')).toBeUndefined();
  });
});

describe('the product form', () => {
  it('round-trips a saved product without changing any value', () => {
    const { update, errors } = toUpdate(formFromProduct(product), product);
    expect(errors).toEqual({});
    expect(update).toMatchObject({
      version: 3,
      tags: ['bridal'],
      jewellery: { metal: 'GOLD', fineness: 916, hallmark: null },
      gemstones: [{ kind: 'Polki', count: 1, weightPoints: 50 }],
      variants: [
        {
          id: product.variants[0]?.id,
          sku: 'RNG-7',
          priceMinor: 41_200_050,
          grossWeightMg: 4_500,
          netWeightMg: 4_210,
        },
      ],
    });
    expect(update.artificial).toBeUndefined();
    expect(update.artifact).toBeUndefined();
  });

  it('marks fields that cannot be saved, instead of saving a wrong value', () => {
    const form = formFromProduct(product);
    form.variants = [
      { ...emptyVariant(), sku: 'a-1', price: '12,00.5x', net: '5', gross: '4' },
      { ...emptyVariant(), sku: 'A-1' },
    ];
    form.fineness = '1000';
    const { errors } = toUpdate(form, product);
    expect(errors).toEqual({
      'variants.0.price': 'price',
      'variants.0.net': 'netAboveGross',
      'variants.1.sku': 'skuTwice',
      fineness: 'fineness',
    });
  });

  it('splits tags on English and Urdu commas', () => {
    const form = { ...formFromProduct(product), tags: 'bridal، mehndi, ' };
    expect(toUpdate(form, product).update.tags).toEqual(['bridal', 'mehndi']);
  });
});
