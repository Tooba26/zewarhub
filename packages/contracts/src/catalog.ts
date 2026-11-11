import { z } from 'zod';
import { mediaItemSchema, type AiDisclosure, type MediaKind, type MediaStatus } from './media.js';
import { storeTypeSchema, type StoreStatus, type StoreType } from './stores.js';

// ---- Units ------------------------------------------------------------------------------------

/**
 * Weights are stored in milligrams and money in paisa, as integers. The tola is a display unit
 * only; its size follows the market and will become a platform setting with metal rates (M10).
 */
export const DEFAULT_TOLA_MG = 11_664;
export const MAX_PRICE_MINOR = 1_000_000_000_000; // Rs 10 billion in paisa, far above any piece
export const MAX_WEIGHT_MG = 10_000_000; // 10 kg

export const mgToGrams = (mg: number) => mg / 1000;
export const mgToTola = (mg: number, tolaMg = DEFAULT_TOLA_MG) => mg / tolaMg;

// ---- Lifecycle ----------------------------------------------------------------------------------

export const PRODUCT_STATUSES = ['DRAFT', 'PUBLISHED', 'UNPUBLISHED', 'ARCHIVED'] as const;
export const productStatusSchema = z.enum(PRODUCT_STATUSES);
export type ProductStatus = z.infer<typeof productStatusSchema>;

export const PRODUCT_ACTIONS = ['publish', 'unpublish', 'archive', 'restore'] as const;
export const productActionSchema = z.enum(PRODUCT_ACTIONS);
export type ProductAction = z.infer<typeof productActionSchema>;

/** Every allowed lifecycle change. The database trigger holds the same list. */
export const PRODUCT_TRANSITIONS: Record<
  ProductAction,
  { from: ProductStatus[]; to: ProductStatus }
> = {
  publish: { from: ['DRAFT', 'UNPUBLISHED'], to: 'PUBLISHED' },
  unpublish: { from: ['PUBLISHED'], to: 'UNPUBLISHED' },
  archive: { from: ['DRAFT', 'PUBLISHED', 'UNPUBLISHED'], to: 'ARCHIVED' },
  restore: { from: ['ARCHIVED'], to: 'DRAFT' },
};

export function allowedActions(status: ProductStatus): ProductAction[] {
  return PRODUCT_ACTIONS.filter((action) => PRODUCT_TRANSITIONS[action].from.includes(status));
}

/** Details can be edited until a product is archived. Published products stay editable. */
export const EDITABLE_PRODUCT_STATUSES: readonly ProductStatus[] = [
  'DRAFT',
  'PUBLISHED',
  'UNPUBLISHED',
];

// ---- Type details -------------------------------------------------------------------------------

export const METALS = ['GOLD', 'SILVER', 'PLATINUM', 'PALLADIUM'] as const;
export const metalSchema = z.enum(METALS);
export type Metal = z.infer<typeof metalSchema>;

/** Purity as millesimal fineness. Karat is only a label for gold: 22K is 916 parts in 1000. */
export const PURITY_PRESETS: readonly { metal: Metal; fineness: number; label: string }[] = [
  { metal: 'GOLD', fineness: 999, label: '24K' },
  { metal: 'GOLD', fineness: 916, label: '22K' },
  { metal: 'GOLD', fineness: 875, label: '21K' },
  { metal: 'GOLD', fineness: 750, label: '18K' },
  { metal: 'GOLD', fineness: 585, label: '14K' },
  { metal: 'SILVER', fineness: 999, label: '999' },
  { metal: 'SILVER', fineness: 925, label: '925' },
  { metal: 'PLATINUM', fineness: 950, label: '950' },
  { metal: 'PALLADIUM', fineness: 950, label: '950' },
];

export const BASE_MATERIALS = [
  'BRASS',
  'COPPER',
  'GERMAN_SILVER',
  'ZINC_ALLOY',
  'STAINLESS_STEEL',
  'OTHER',
] as const;
export const baseMaterialSchema = z.enum(BASE_MATERIALS);
export type BaseMaterial = z.infer<typeof baseMaterialSchema>;

export const PLATINGS = ['NONE', 'GOLD', 'ROSE_GOLD', 'SILVER', 'RHODIUM', 'OTHER'] as const;
export const platingSchema = z.enum(PLATINGS);
export type Plating = z.infer<typeof platingSchema>;

const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) => text(max).nullable();
const mm = z.number().int().min(0).max(100_000).nullable();

export const jewelleryDetailsSchema = z.object({
  metal: metalSchema.nullable(),
  fineness: z.number().int().min(1).max(999).nullable(),
  hallmark: optionalText(120),
});
export type JewelleryDetails = z.infer<typeof jewelleryDetailsSchema>;

export const gemstoneSchema = z.object({
  kind: text(60).min(1),
  count: z.number().int().min(1).max(10_000),
  /** Total weight in points: one carat is 100 points. */
  weightPoints: z.number().int().min(0).max(1_000_000).nullable(),
});
export type Gemstone = z.infer<typeof gemstoneSchema>;

export const artificialDetailsSchema = z.object({
  baseMaterial: baseMaterialSchema.nullable(),
  plating: platingSchema.nullable(),
  stones: optionalText(200),
});
export type ArtificialDetails = z.infer<typeof artificialDetailsSchema>;

export const artifactDetailsSchema = z.object({
  material: optionalText(120),
  lengthMm: mm,
  widthMm: mm,
  heightMm: mm,
  maker: optionalText(120),
  technique: optionalText(120),
});
export type ArtifactDetails = z.infer<typeof artifactDetailsSchema>;

// ---- Variants -------------------------------------------------------------------------------------

/** Letters, digits, dot, dash and underscore. Stored in upper case, so SKUs match without case. */
export const SKU_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;

export const variantInputSchema = z
  .object({
    /** Present for an existing variant; absent for a new one. */
    id: z.uuid().optional(),
    label: optionalText(60),
    sku: z
      .string()
      .trim()
      .regex(SKU_PATTERN)
      .transform((sku) => sku.toUpperCase())
      .nullable(),
    priceMinor: z.number().int().min(0).max(MAX_PRICE_MINOR),
    size: optionalText(30),
    grossWeightMg: z.number().int().min(0).max(MAX_WEIGHT_MG).nullable(),
    netWeightMg: z.number().int().min(0).max(MAX_WEIGHT_MG).nullable(),
  })
  .refine(
    (v) => v.grossWeightMg === null || v.netWeightMg === null || v.netWeightMg <= v.grossWeightMg,
    { path: ['netWeightMg'], message: 'Net weight cannot be more than gross weight' },
  );
export type VariantInput = z.infer<typeof variantInputSchema>;

export const stockSchema = z.object({
  onHand: z.number().int(),
  reserved: z.number().int(),
  lowThreshold: z.number().int().nullable(),
  low: z.boolean(),
});
export type Stock = z.infer<typeof stockSchema>;

export const variantSchema = z.object({
  id: z.uuid(),
  label: z.string().nullable(),
  sku: z.string().nullable(),
  priceMinor: z.number().int(),
  currency: z.string(),
  size: z.string().nullable(),
  grossWeightMg: z.number().int().nullable(),
  netWeightMg: z.number().int().nullable(),
  stock: stockSchema,
  /** A variant with stock history cannot be removed, only emptied. */
  hasHistory: z.boolean(),
});
export type Variant = z.infer<typeof variantSchema>;

// ---- Taxonomy -------------------------------------------------------------------------------------

export const categorySchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  nameEn: z.string(),
  nameUr: z.string(),
  productTypes: z.array(storeTypeSchema),
});
export type Category = z.infer<typeof categorySchema>;

export const collectionInputSchema = z.object({ name: text(60).min(2) });
export type CollectionInput = z.infer<typeof collectionInputSchema>;

export const collectionSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  productCount: z.number().int(),
});
export type Collection = z.infer<typeof collectionSchema>;

/** Tags are short, lower case and unique per product. */
export function normaliseTag(tag: string): string {
  return tag.normalize('NFC').trim().toLocaleLowerCase('en').replace(/\s+/g, ' ').slice(0, 30);
}

const tagsSchema = z
  .array(z.string().max(60))
  .max(20)
  .transform((tags) => [...new Set(tags.map(normaliseTag).filter((tag) => tag.length > 0))]);

// ---- Products -------------------------------------------------------------------------------------

export const createProductSchema = z.object({
  productType: storeTypeSchema,
  titleEn: text(140).min(2),
});
export type CreateProduct = z.infer<typeof createProductSchema>;

/** Every field is optional: a draft saves whatever has been filled in, with the version it read. */
export const updateProductSchema = z.object({
  version: z.number().int().min(0),
  titleEn: text(140).min(2).optional(),
  titleUr: optionalText(140).optional(),
  descriptionEn: optionalText(5000).optional(),
  descriptionUr: optionalText(5000).optional(),
  categoryId: z.uuid().nullable().optional(),
  tags: tagsSchema.optional(),
  collectionIds: z.array(z.uuid()).max(20).optional(),
  jewellery: jewelleryDetailsSchema.optional(),
  gemstones: z.array(gemstoneSchema).max(30).optional(),
  artificial: artificialDetailsSchema.optional(),
  artifact: artifactDetailsSchema.optional(),
  variants: z.array(variantInputSchema).min(1).max(50).optional(),
});
export type UpdateProduct = z.infer<typeof updateProductSchema>;

export const productActionInputSchema = z.object({ version: z.number().int().min(0) });
export type ProductActionInput = z.infer<typeof productActionInputSchema>;

export const PUBLISH_CHECKS = [
  'STORE_APPROVED',
  'TITLE',
  'DESCRIPTION',
  'CATEGORY',
  'VARIANTS',
  'DETAILS',
  'IMAGES',
  'AI_DISCLOSURE',
] as const;
export type PublishCheckKey = (typeof PUBLISH_CHECKS)[number];

export const publishCheckSchema = z.object({
  key: z.enum(PUBLISH_CHECKS),
  ok: z.boolean(),
});
export type PublishCheck = z.infer<typeof publishCheckSchema>;

export const LISTING_WARNINGS = ['PRECIOUS_METAL_CLAIM', 'ANTIQUE_CLAIM'] as const;
export const listingWarningSchema = z.object({
  code: z.enum(LISTING_WARNINGS),
  /** The words that triggered it, as the seller wrote them. */
  phrase: z.string(),
});
export type ListingWarning = z.infer<typeof listingWarningSchema>;

export const productSchema = z.object({
  id: z.uuid(),
  storeId: z.uuid(),
  productType: storeTypeSchema,
  status: productStatusSchema,
  version: z.number().int(),
  titleEn: z.string(),
  titleUr: z.string().nullable(),
  descriptionEn: z.string().nullable(),
  descriptionUr: z.string().nullable(),
  categoryId: z.uuid().nullable(),
  tags: z.array(z.string()),
  collectionIds: z.array(z.uuid()),
  jewellery: jewelleryDetailsSchema,
  gemstones: z.array(gemstoneSchema),
  artificial: artificialDetailsSchema,
  artifact: artifactDetailsSchema,
  variants: z.array(variantSchema),
  media: z.array(mediaItemSchema),
  checks: z.array(publishCheckSchema),
  warnings: z.array(listingWarningSchema),
  actions: z.array(productActionSchema),
  updatedAt: z.iso.datetime(),
  publishedAt: z.iso.datetime().nullable(),
});
export type Product = z.infer<typeof productSchema>;

export const productSummarySchema = z.object({
  id: z.uuid(),
  productType: storeTypeSchema,
  status: productStatusSchema,
  titleEn: z.string(),
  titleUr: z.string().nullable(),
  categoryId: z.uuid().nullable(),
  variantCount: z.number().int(),
  priceMinMinor: z.number().int(),
  priceMaxMinor: z.number().int(),
  onHand: z.number().int(),
  lowStock: z.boolean(),
  /** A short-lived link to the first ready photo, if there is one. */
  coverUrl: z.string().nullable(),
  updatedAt: z.iso.datetime(),
});
export type ProductSummary = z.infer<typeof productSummarySchema>;

export const productListQuerySchema = z.object({
  status: productStatusSchema.optional(),
  q: z.string().trim().max(100).optional(),
  cursor: z.uuid().optional(),
});
export type ProductListQuery = z.infer<typeof productListQuerySchema>;

export const productPageSchema = z.object({
  items: z.array(productSummarySchema),
  nextCursor: z.uuid().nullable(),
  counts: z.record(productStatusSchema, z.number().int()),
});
export type ProductPage = z.infer<typeof productPageSchema>;

// ---- Inventory ------------------------------------------------------------------------------------

export const MOVEMENT_REASONS = ['RECEIVED', 'SOLD', 'RETURNED', 'DAMAGED', 'ADJUSTMENT'] as const;
export const movementReasonSchema = z.enum(MOVEMENT_REASONS);
export type MovementReason = z.infer<typeof movementReasonSchema>;

/** Which direction each reason moves stock. An adjustment may go either way. */
export const REASON_DIRECTION: Record<MovementReason, 'in' | 'out' | 'either'> = {
  RECEIVED: 'in',
  RETURNED: 'in',
  SOLD: 'out',
  DAMAGED: 'out',
  ADJUSTMENT: 'either',
};

export const stockMovementInputSchema = z
  .object({
    delta: z
      .number()
      .int()
      .min(-100_000)
      .max(100_000)
      .refine((n) => n !== 0, 'Enter a quantity'),
    reason: movementReasonSchema,
    note: optionalText(200).optional(),
  })
  .refine(
    (m) =>
      REASON_DIRECTION[m.reason] === 'either' ||
      (REASON_DIRECTION[m.reason] === 'in' ? m.delta > 0 : m.delta < 0),
    { path: ['delta'], message: 'This reason moves stock the other way' },
  );
export type StockMovementInput = z.infer<typeof stockMovementInputSchema>;

export const lowThresholdInputSchema = z.object({
  lowThreshold: z.number().int().min(0).max(100_000).nullable(),
});
export type LowThresholdInput = z.infer<typeof lowThresholdInputSchema>;

export const stockMovementSchema = z.object({
  id: z.uuid(),
  variantId: z.uuid(),
  delta: z.number().int(),
  reason: movementReasonSchema,
  note: z.string().nullable(),
  onHandAfter: z.number().int(),
  actorName: z.string(),
  createdAt: z.iso.datetime(),
});
export type StockMovement = z.infer<typeof stockMovementSchema>;

export const lowStockItemSchema = z.object({
  productId: z.uuid(),
  variantId: z.uuid(),
  titleEn: z.string(),
  titleUr: z.string().nullable(),
  label: z.string().nullable(),
  sku: z.string().nullable(),
  onHand: z.number().int(),
  lowThreshold: z.number().int(),
});
export type LowStockItem = z.infer<typeof lowStockItemSchema>;

// ---- Publish checks and listing warnings (shared by the API and the editor) ----------------------

export interface ProductForChecks {
  productType: StoreType;
  titleEn: string;
  descriptionEn: string | null;
  categoryId: string | null;
  jewellery: JewelleryDetails;
  artificial: ArtificialDetails;
  artifact: ArtifactDetails;
  variants: Pick<VariantInput, 'sku' | 'priceMinor' | 'netWeightMg'>[];
  /** Media the store has not removed. */
  media: { kind: MediaKind; status: MediaStatus; aiDisclosure: AiDisclosure | null }[];
}

export const MIN_DESCRIPTION = 20;

/**
 * What must be true to publish (plan section 7): at least one processed photo, and an AI disclosure
 * on every piece of media. Listing warnings are separate: they never block.
 */
export function publishChecks(product: ProductForChecks, storeStatus: StoreStatus): PublishCheck[] {
  const { variants } = product;
  const details: Record<StoreType, boolean> = {
    FINE_JEWELLERY:
      product.jewellery.metal !== null &&
      product.jewellery.fineness !== null &&
      variants.every((v) => v.netWeightMg !== null && v.netWeightMg > 0),
    ARTIFICIAL_JEWELLERY:
      product.artificial.baseMaterial !== null && product.artificial.plating !== null,
    HANDMADE_ART: (product.artifact.material ?? '').length > 0,
  };
  return [
    { key: 'STORE_APPROVED', ok: storeStatus === 'APPROVED' },
    { key: 'TITLE', ok: product.titleEn.trim().length >= 2 },
    { key: 'DESCRIPTION', ok: (product.descriptionEn ?? '').trim().length >= MIN_DESCRIPTION },
    { key: 'CATEGORY', ok: product.categoryId !== null },
    {
      key: 'VARIANTS',
      ok: variants.length > 0 && variants.every((v) => v.sku !== null && v.priceMinor > 0),
    },
    { key: 'DETAILS', ok: details[product.productType] },
    {
      key: 'IMAGES',
      ok: product.media.some((m) => m.kind === 'IMAGE' && m.status === 'READY'),
    },
    {
      key: 'AI_DISCLOSURE',
      ok: product.media.every((m) => m.status === 'REJECTED' || m.aiDisclosure !== null),
    },
  ];
}

export interface TextForWarnings {
  productType: StoreType;
  plating: Plating | null;
  texts: (string | null | undefined)[];
}

// Karat or purity claims, "real/pure gold", and the Urdu equivalents.
const PRECIOUS =
  /\b(?:real|pure|solid|genuine|original)\s+(?:gold|silver)\b|\b(?:2[0-4]|1[48])\s?(?:k|kt|karat|carat)\b|\bhallmark(?:ed)?\b|اصلی\s*سون[اے]|خالص\s*سون[اے]|\d+\s*قیراط/iu;
// Any honest word for plating or imitation clears the claim.
const PLATING_WORDS =
  /\bplat(?:ed|ing)\b|\bgold[-\s]tone\b|\bimitation\b|\bartificial\b|\bpolish(?:ed)?\b|پالش|ملمع|مصنوعی/iu;
const ANTIQUE =
  /\b(?:antiques?|antiquit(?:y|ies)|ancient|centuries[-\s]old|century[-\s]old)\b|نوادرات?|صدیوں\s*پرانا|قدیم\s*دور/iu;

/**
 * Words that may mislead buyers for this product type (plan section 0). These are warnings for the
 * seller and signals for reviewers. They never block publishing or penalise anyone.
 */
export function listingWarnings(input: TextForWarnings): ListingWarning[] {
  const all = input.texts.filter((t): t is string => typeof t === 'string' && t.length > 0);
  const warnings: ListingWarning[] = [];
  if (input.productType === 'ARTIFICIAL_JEWELLERY') {
    const honest = all.some((t) => PLATING_WORDS.test(t));
    for (const t of all) {
      const match = PRECIOUS.exec(t);
      if (match && !honest) {
        warnings.push({ code: 'PRECIOUS_METAL_CLAIM', phrase: match[0] });
        break;
      }
    }
  }
  if (input.productType === 'HANDMADE_ART') {
    for (const t of all) {
      const match = ANTIQUE.exec(t);
      if (match) {
        warnings.push({ code: 'ANTIQUE_CLAIM', phrase: match[0] });
        break;
      }
    }
  }
  return warnings;
}
