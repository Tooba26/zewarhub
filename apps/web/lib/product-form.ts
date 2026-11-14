import {
  SKU_PATTERN,
  type ArtifactDetails,
  type ArtificialDetails,
  type BaseMaterial,
  type Metal,
  type Plating,
  type Product,
  type UpdateProduct,
} from '@zewarhub/contracts';
import {
  caratsToPoints,
  gramsToMg,
  mgToGramsText,
  paisaToRupees,
  pointsToCaratsText,
  rupeesToPaisa,
} from './catalog';

/** The editor steps, in order. Shared with the server page, which opens one from the address. */
export const STEPS = ['basics', 'media', 'details', 'variants', 'stock', 'publish'] as const;
export type Step = (typeof STEPS)[number];

/**
 * What the editor holds while someone types. Numbers stay as text until saved, so "4." or "1,20"
 * can be typed without being reformatted, and a mistake becomes a message instead of a wrong value.
 */
export interface VariantDraft {
  key: string;
  id?: string;
  label: string;
  sku: string;
  price: string;
  size: string;
  gross: string;
  net: string;
}

export interface GemstoneDraft {
  key: string;
  kind: string;
  count: string;
  carats: string;
}

export interface ProductForm {
  titleEn: string;
  titleUr: string;
  descriptionEn: string;
  descriptionUr: string;
  categoryId: string;
  tags: string;
  collectionIds: string[];
  metal: Metal | '';
  fineness: string;
  hallmark: string;
  gemstones: GemstoneDraft[];
  baseMaterial: BaseMaterial | '';
  plating: Plating | '';
  stones: string;
  material: string;
  lengthMm: string;
  widthMm: string;
  heightMm: string;
  maker: string;
  technique: string;
  variants: VariantDraft[];
}

/** Message keys in the `catalog.errors` namespace, by field path. */
export type FormErrors = Record<string, string>;

let counter = 0;
export const newKey = () => `k${String((counter += 1))}`;

const text = (value: string | null) => value ?? '';
const nullable = (value: string) => (value.trim() === '' ? null : value.trim());

export function formFromProduct(product: Product): ProductForm {
  return {
    titleEn: product.titleEn,
    titleUr: text(product.titleUr),
    descriptionEn: text(product.descriptionEn),
    descriptionUr: text(product.descriptionUr),
    categoryId: text(product.categoryId),
    tags: product.tags.join(', '),
    collectionIds: product.collectionIds,
    metal: product.jewellery.metal ?? '',
    fineness: product.jewellery.fineness === null ? '' : String(product.jewellery.fineness),
    hallmark: text(product.jewellery.hallmark),
    gemstones: product.gemstones.map((g) => ({
      key: newKey(),
      kind: g.kind,
      count: String(g.count),
      carats: pointsToCaratsText(g.weightPoints),
    })),
    baseMaterial: product.artificial.baseMaterial ?? '',
    plating: product.artificial.plating ?? '',
    stones: text(product.artificial.stones),
    material: text(product.artifact.material),
    lengthMm: product.artifact.lengthMm === null ? '' : String(product.artifact.lengthMm),
    widthMm: product.artifact.widthMm === null ? '' : String(product.artifact.widthMm),
    heightMm: product.artifact.heightMm === null ? '' : String(product.artifact.heightMm),
    maker: text(product.artifact.maker),
    technique: text(product.artifact.technique),
    variants: product.variants.map((v) => ({
      key: v.id,
      id: v.id,
      label: text(v.label),
      sku: text(v.sku),
      price: paisaToRupees(v.priceMinor),
      size: text(v.size),
      gross: mgToGramsText(v.grossWeightMg),
      net: mgToGramsText(v.netWeightMg),
    })),
  };
}

export function emptyVariant(): VariantDraft {
  return { key: newKey(), label: '', sku: '', price: '', size: '', gross: '', net: '' };
}

function wholeNumber(value: string): number | null | undefined {
  const clean = value.trim();
  if (clean === '') return null;
  if (!/^\d{1,6}$/.test(clean)) return undefined;
  return Number(clean);
}

/**
 * Turns the form into the API's update, or lists what needs fixing first. Only the details for
 * the product's own type are sent.
 */
export function toUpdate(
  form: ProductForm,
  product: Pick<Product, 'productType' | 'version'>,
): { update: UpdateProduct; errors: FormErrors } {
  const errors: FormErrors = {};
  if (form.titleEn.trim().length < 2) errors['titleEn'] = 'titleTooShort';

  const variants = form.variants.map((v, index) => {
    const priceMinor = rupeesToPaisa(v.price);
    if (priceMinor === null) errors[`variants.${String(index)}.price`] = 'price';
    const sku = v.sku.trim();
    if (sku !== '' && !SKU_PATTERN.test(sku)) errors[`variants.${String(index)}.sku`] = 'sku';
    const grossWeightMg = gramsToMg(v.gross);
    const netWeightMg = gramsToMg(v.net);
    if (grossWeightMg === undefined) errors[`variants.${String(index)}.gross`] = 'weight';
    if (netWeightMg === undefined) errors[`variants.${String(index)}.net`] = 'weight';
    if (
      typeof grossWeightMg === 'number' &&
      typeof netWeightMg === 'number' &&
      netWeightMg > grossWeightMg
    ) {
      errors[`variants.${String(index)}.net`] = 'netAboveGross';
    }
    return {
      ...(v.id ? { id: v.id } : {}),
      label: nullable(v.label),
      sku: sku === '' ? null : sku.toUpperCase(),
      priceMinor: priceMinor ?? 0,
      size: nullable(v.size),
      grossWeightMg: grossWeightMg ?? null,
      netWeightMg: netWeightMg ?? null,
    };
  });
  const seen = new Set<string>();
  variants.forEach((v, index) => {
    if (v.sku === null) return;
    if (seen.has(v.sku)) errors[`variants.${String(index)}.sku`] = 'skuTwice';
    seen.add(v.sku);
  });

  const update: UpdateProduct = {
    version: product.version,
    titleEn: form.titleEn.trim(),
    titleUr: nullable(form.titleUr),
    descriptionEn: nullable(form.descriptionEn),
    descriptionUr: nullable(form.descriptionUr),
    categoryId: form.categoryId === '' ? null : form.categoryId,
    tags: form.tags
      .split(/[,،]/)
      .map((tag) => tag.trim())
      .filter((tag) => tag !== ''),
    collectionIds: form.collectionIds,
    variants,
  };

  if (product.productType === 'FINE_JEWELLERY') {
    const fineness = wholeNumber(form.fineness);
    if (fineness === undefined || (fineness !== null && (fineness < 1 || fineness > 999))) {
      errors['fineness'] = 'fineness';
    }
    update.jewellery = {
      metal: form.metal === '' ? null : form.metal,
      fineness: typeof fineness === 'number' && fineness >= 1 && fineness <= 999 ? fineness : null,
      hallmark: nullable(form.hallmark),
    };
    update.gemstones = form.gemstones.flatMap((g, index) => {
      if (g.kind.trim() === '') return [];
      const count = wholeNumber(g.count);
      const points = caratsToPoints(g.carats);
      if (count === undefined || count === 0) errors[`gemstones.${String(index)}.count`] = 'count';
      if (points === undefined) errors[`gemstones.${String(index)}.carats`] = 'carats';
      return [
        {
          kind: g.kind.trim(),
          count: typeof count === 'number' && count > 0 ? count : 1,
          weightPoints: points ?? null,
        },
      ];
    });
  }
  if (product.productType === 'ARTIFICIAL_JEWELLERY') {
    const artificial: ArtificialDetails = {
      baseMaterial: form.baseMaterial === '' ? null : form.baseMaterial,
      plating: form.plating === '' ? null : form.plating,
      stones: nullable(form.stones),
    };
    update.artificial = artificial;
  }
  if (product.productType === 'HANDMADE_ART') {
    const dims = (['lengthMm', 'widthMm', 'heightMm'] as const).map((key) => {
      const value = wholeNumber(form[key]);
      if (value === undefined) errors[key] = 'dimension';
      return value ?? null;
    });
    const artifact: ArtifactDetails = {
      material: nullable(form.material),
      lengthMm: dims[0] ?? null,
      widthMm: dims[1] ?? null,
      heightMm: dims[2] ?? null,
      maker: nullable(form.maker),
      technique: nullable(form.technique),
    };
    update.artifact = artifact;
  }
  return { update, errors };
}
