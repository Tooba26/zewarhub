import { z } from 'zod';

/**
 * Style profiles (M14): how a piece of jewellery looks, in fixed vocabularies, so outfit matching
 * (M15) and search filters (M16) can use ordinary indexed columns instead of free text.
 */

/** Categories that hold jewellery. Handmade art in any other category has no style profile. */
export const JEWELLERY_CATEGORY_SLUGS = [
  'rings',
  'necklaces',
  'earrings',
  'bangles-bracelets',
  'pendants-lockets',
  'sets',
  'nose-pins',
  'anklets',
  'tikka-jhoomar',
  'chains',
  'mens',
] as const;

export const PIECE_TYPES = [
  'NECKLACE',
  'CHOKER',
  'PENDANT',
  'CHAIN',
  'EARRINGS',
  'MAANG_TIKKA',
  'MATHA_PATTI',
  'JHOOMAR',
  'NATH',
  'NOSE_PIN',
  'BANGLES',
  'BRACELET',
  'RING',
  'HAATH_PHOOL',
  'ANKLET',
  'BROOCH',
] as const;
export type PieceType = (typeof PIECE_TYPES)[number];

export const METAL_TONES = ['YELLOW', 'ROSE', 'WHITE', 'ANTIQUE', 'OXIDISED', 'MIXED'] as const;
export type MetalTone = (typeof METAL_TONES)[number];

export const STYLE_FAMILIES = [
  'KUNDAN',
  'POLKI',
  'JADAU',
  'MEENAKARI',
  'TEMPLE',
  'PEARL',
  'OXIDISED_TRIBAL',
  'CONTEMPORARY',
  'MINIMAL',
] as const;
export type StyleFamily = (typeof STYLE_FAMILIES)[number];

export const HEAVINESS = ['LIGHT', 'MEDIUM', 'HEAVY', 'BRIDAL'] as const;
export type Heaviness = (typeof HEAVINESS)[number];

/** Shortest to longest. */
export const NECKLACE_LENGTHS = ['CHOKER', 'COLLAR', 'PRINCESS', 'MATINEE', 'RANI_HAAR'] as const;
export type NecklaceLength = (typeof NECKLACE_LENGTHS)[number];

export const EARRING_TYPES = [
  'STUDS',
  'DROPS',
  'JHUMKAY',
  'CHANDBALI',
  'HOOPS',
  'BALIYAN',
  'EAR_CUFFS',
] as const;
export type EarringType = (typeof EARRING_TYPES)[number];

export const OCCASIONS = ['MEHNDI', 'BARAT', 'WALIMA', 'EID', 'PARTY', 'EVERYDAY'] as const;
export type Occasion = (typeof OCCASIONS)[number];

/** Named colour families, used for stone and enamel colours and for filters. */
export const COLOUR_FAMILIES = [
  'RED',
  'MAROON',
  'PINK',
  'ORANGE',
  'YELLOW',
  'GREEN',
  'TEAL',
  'BLUE',
  'NAVY',
  'PURPLE',
  'WHITE',
  'BLACK',
  'GREY',
  'BROWN',
  'GOLD',
  'SILVER',
] as const;
export type ColourFamily = (typeof COLOUR_FAMILIES)[number];

/** The fields a seller can set. A field the seller sets is theirs: a later AI draft never changes it. */
export const STYLE_FIELDS = [
  'pieceTypes',
  'metalTone',
  'styleFamily',
  'heaviness',
  'necklaceLength',
  'earringType',
  'occasions',
  'stoneColours',
] as const;
export type StyleField = (typeof STYLE_FIELDS)[number];

export const STYLE_PROFILE_STATUSES = ['PENDING', 'DRAFTED', 'FAILED', 'NOT_APPLICABLE'] as const;
export type StyleProfileStatus = (typeof STYLE_PROFILE_STATUSES)[number];

/** Who set a field's current value. */
export const STYLE_SOURCES = ['RULES', 'AI', 'SELLER', 'MEASURED'] as const;
export type StyleSource = (typeof STYLE_SOURCES)[number];

/** One dominant colour measured from the product photos, in CIELAB (D65). */
export const measuredColourSchema = z.object({
  /** L*, a*, b*, rounded to one decimal place. */
  lab: z.tuple([z.number(), z.number(), z.number()]),
  hex: z.string().regex(/^#[0-9a-f]{6}$/),
  family: z.enum(COLOUR_FAMILIES),
  /** Share of the piece's pixels (background removed), 0 to 1. */
  share: z.number().min(0).max(1),
  /** True for metal-looking colours (gold, silver, oxidised); stones and enamel are false. */
  metallic: z.boolean(),
});
export type MeasuredColour = z.infer<typeof measuredColourSchema>;

export interface StyleValues {
  pieceTypes: PieceType[];
  metalTone: MetalTone | null;
  styleFamily: StyleFamily | null;
  heaviness: Heaviness | null;
  necklaceLength: NecklaceLength | null;
  earringType: EarringType | null;
  occasions: Occasion[];
  /** Colour families of the stones and enamel, most prominent first. */
  stoneColours: ColourFamily[];
}

export interface StyleProfile extends StyleValues {
  productId: string;
  status: StyleProfileStatus;
  /** Where each field's value came from. Missing means not set. */
  sources: Partial<Record<StyleField, StyleSource>>;
  /** The model's confidence, 0 to 1, for fields it drafted. */
  confidence: Partial<Record<StyleField, number>>;
  /** Fields the seller set; drafts leave them alone. */
  sellerFields: StyleField[];
  measuredColours: MeasuredColour[];
  /** How many photos the colours were measured from. */
  photosMeasured: number;
  draftedAt: string | null;
  reviewedAt: string | null;
  version: number;
}

const unique = <T extends z.ZodType>(item: T, max: number) =>
  z
    .array(item)
    .max(max)
    .refine((list) => new Set(list).size === list.length, 'Each value once');

/**
 * The seller's corrections. Every field sent becomes the seller's, and drafts keep it; `release`
 * gives fields back to the AI, which refills them on the next draft.
 */
export const updateStyleProfileSchema = z
  .object({
    version: z.number().int().min(0),
    pieceTypes: unique(z.enum(PIECE_TYPES), PIECE_TYPES.length).optional(),
    metalTone: z.enum(METAL_TONES).nullable().optional(),
    styleFamily: z.enum(STYLE_FAMILIES).nullable().optional(),
    heaviness: z.enum(HEAVINESS).nullable().optional(),
    necklaceLength: z.enum(NECKLACE_LENGTHS).nullable().optional(),
    earringType: z.enum(EARRING_TYPES).nullable().optional(),
    occasions: unique(z.enum(OCCASIONS), OCCASIONS.length).optional(),
    stoneColours: unique(z.enum(COLOUR_FAMILIES), 6).optional(),
    release: unique(z.enum(STYLE_FIELDS), STYLE_FIELDS.length).optional(),
  })
  .refine(
    (body) => !(body.release ?? []).some((field) => body[field] !== undefined),
    'A field cannot be both set and released',
  );
export type UpdateStyleProfile = z.infer<typeof updateStyleProfileSchema>;

/**
 * What the model returns: a value and a confidence for every field, with null when the photos and
 * details don't show it. Values are checked again against the vocabularies before use.
 */
export const styleDraftSchema = z.object({
  isJewellery: z.boolean(),
  pieceTypes: z.object({ value: z.array(z.enum(PIECE_TYPES)), confidence: z.number() }),
  metalTone: z.object({ value: z.enum(METAL_TONES).nullable(), confidence: z.number() }),
  styleFamily: z.object({ value: z.enum(STYLE_FAMILIES).nullable(), confidence: z.number() }),
  heaviness: z.object({ value: z.enum(HEAVINESS).nullable(), confidence: z.number() }),
  necklaceLength: z.object({ value: z.enum(NECKLACE_LENGTHS).nullable(), confidence: z.number() }),
  earringType: z.object({ value: z.enum(EARRING_TYPES).nullable(), confidence: z.number() }),
  occasions: z.object({ value: z.array(z.enum(OCCASIONS)), confidence: z.number() }),
  stoneColours: z.object({ value: z.array(z.enum(COLOUR_FAMILIES)), confidence: z.number() }),
});
export type StyleDraft = z.infer<typeof styleDraftSchema>;
