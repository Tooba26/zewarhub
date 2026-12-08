import { z } from 'zod';
import type { PublicProductCard } from './public.js';
import type { PublicTryOn } from './try-on.js';
import {
  COLOUR_FAMILIES,
  OCCASIONS,
  measuredColourSchema,
  type ColourFamily,
  type MeasuredColour,
  type Occasion,
  type PieceType,
} from './style.js';

/**
 * Outfit matching (M15): a customer shows or describes a dress, checks what was understood, and
 * gets in-stock jewellery that suits it. Everything is in fixed vocabularies, so matching is done
 * by tested rules and can be explained.
 */

export const DRESS_TYPES = [
  'SHALWAR_KAMEEZ',
  'KURTA',
  'ANARKALI',
  'LEHENGA_CHOLI',
  'SHARARA',
  'GHARARA',
  'SAREE',
  'MAXI_GOWN',
  'ABAYA',
  'WESTERN',
] as const;
export type DressType = (typeof DRESS_TYPES)[number];

/** The colour of zari, gota, sequins and other metallic work. */
export const METALLIC_WORK = ['GOLD', 'SILVER', 'COPPER', 'NONE'] as const;
export type MetallicWork = (typeof METALLIC_WORK)[number];

/** How much embroidery and embellishment the dress carries. */
export const WORK_DENSITY = ['NONE', 'LIGHT', 'MEDIUM', 'HEAVY'] as const;
export type WorkDensity = (typeof WORK_DENSITY)[number];

/** HIGH covers a ban, collar or closed neck. */
export const NECKLINES = ['HIGH', 'ROUND', 'V', 'BOAT', 'SQUARE', 'SWEETHEART', 'DEEP'] as const;
export type Neckline = (typeof NECKLINES)[number];

/**
 * A customer may say their own skin undertone, to steer the metal tone. It is only ever their
 * choice: nothing about a person is read from a photo.
 */
export const UNDERTONES = ['WARM', 'COOL', 'NEUTRAL'] as const;
export type Undertone = (typeof UNDERTONES)[number];

export const COLOUR_ROLES = ['base', 'accent', 'embroidery', 'dupatta'] as const;
export type ColourRole = (typeof COLOUR_ROLES)[number];

/** Where a piece is worn. A customer asks for places, not piece names. */
export const PIECE_SLOTS = ['NECK', 'EARS', 'HEAD', 'NOSE', 'HANDS', 'FEET'] as const;
export type PieceSlot = (typeof PIECE_SLOTS)[number];

export const SLOT_PIECES: Record<PieceSlot, readonly PieceType[]> = {
  NECK: ['NECKLACE', 'CHOKER', 'PENDANT', 'CHAIN'],
  EARS: ['EARRINGS'],
  HEAD: ['MAANG_TIKKA', 'MATHA_PATTI', 'JHOOMAR'],
  NOSE: ['NATH', 'NOSE_PIN'],
  HANDS: ['BANGLES', 'BRACELET', 'RING', 'HAATH_PHOOL'],
  FEET: ['ANKLET'],
};

/** What is matched when the customer names no places. */
export const DEFAULT_SLOTS: readonly PieceSlot[] = ['NECK', 'EARS', 'HEAD', 'HANDS'];

export function slotsOf(pieces: readonly PieceType[]): PieceSlot[] {
  return PIECE_SLOTS.filter((slot) => SLOT_PIECES[slot].some((p) => pieces.includes(p)));
}

export const OUTFIT_FIELDS = [
  'dressType',
  ...COLOUR_ROLES,
  'metallicWork',
  'workDensity',
  'neckline',
  'occasion',
] as const;
export type OutfitField = (typeof OUTFIT_FIELDS)[number];

/** Who a colour came from. A customer's correction always wins. */
export const OUTFIT_COLOUR_SOURCES = ['MEASURED', 'AI', 'DESCRIPTION', 'CUSTOMER'] as const;
export type OutfitColourSource = (typeof OUTFIT_COLOUR_SOURCES)[number];

const hex = z.string().regex(/^#[0-9a-f]{6}$/);

export const outfitColourSchema = z.object({
  family: z.enum(COLOUR_FAMILIES),
  hex,
  source: z.enum(OUTFIT_COLOUR_SOURCES),
});
export type OutfitColour = z.infer<typeof outfitColourSchema>;

export const outfitProfileSchema = z.object({
  dressType: z.enum(DRESS_TYPES).nullable(),
  colours: z.object({
    base: outfitColourSchema.nullable(),
    accent: outfitColourSchema.nullable(),
    embroidery: outfitColourSchema.nullable(),
    dupatta: outfitColourSchema.nullable(),
  }),
  metallicWork: z.enum(METALLIC_WORK).nullable(),
  workDensity: z.enum(WORK_DENSITY).nullable(),
  neckline: z.enum(NECKLINES).nullable(),
  occasion: z.enum(OCCASIONS).nullable(),
  /** Set only by the customer when confirming; an analysis never has one. */
  undertone: z.enum(UNDERTONES).nullable().optional(),
});
/** Null means "not visible" or "not said": nothing is guessed to fill a field. */
export type OutfitProfile = z.infer<typeof outfitProfileSchema>;

/** Two sources disagree about a colour, so the customer is asked which is right. */
export const outfitQuestionSchema = z.object({
  role: z.enum(COLOUR_ROLES),
  /** NAME: the model's name for the colour; DESCRIPTION: the customer's own words. */
  kind: z.enum(['NAME', 'DESCRIPTION']),
  said: z.enum(COLOUR_FAMILIES),
  measured: outfitColourSchema,
});
export type OutfitQuestion = z.infer<typeof outfitQuestionSchema>;

export const outfitAnalysisSchema = z.object({
  profile: outfitProfileSchema,
  /** The model's confidence per field, 0 to 1. Missing for fields it did not read. */
  confidence: z.partialRecord(z.enum(OUTFIT_FIELDS), z.number()),
  questions: z.array(outfitQuestionSchema),
  /** Dominant colours measured from the dress in the photo, largest first. */
  palette: z.array(measuredColourSchema),
  usedPhoto: z.boolean(),
  usedAi: z.boolean(),
});
export type OutfitAnalysis = z.infer<typeof outfitAnalysisSchema>;

export const OUTFIT_STATUSES = [
  'AWAITING_UPLOAD',
  'ANALYSING',
  'NEEDS_RETAKE',
  'READY',
  'MATCHING',
  'MATCHED',
  'FAILED',
] as const;
export type OutfitStatus = (typeof OUTFIT_STATUSES)[number];

/** Why a photo could not be used. Each has its own tip for a better one. */
export const RETAKE_REASONS = ['BLURRY', 'DARK', 'TOO_SMALL', 'NO_GARMENT', 'UNREADABLE'] as const;
export type RetakeReason = (typeof RETAKE_REASONS)[number];

// ---- Limits ---------------------------------------------------------------------------------------

export const OUTFIT_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const OUTFIT_PHOTO_MAX_BYTES = 8 * 1024 * 1024;
/** The longest side sent to the model. The browser shrinks to this before uploading. */
export const OUTFIT_PHOTO_MAX_SIDE = 1568;
/** A photo smaller than this on its short side shows too little to read. */
export const OUTFIT_PHOTO_MIN_SIDE = 320;
/** Outfit photos are deleted this long after upload, unless a look made from them is saved. */
export const OUTFIT_PHOTO_HOURS = 24;
export const OUTFIT_DESCRIPTION_MAX = 600;
/** Matches a day for one address without an account, and for one signed-in customer. */
export const OUTFIT_GUEST_DAILY = 3;
export const OUTFIT_CUSTOMER_DAILY = 20;
/** The header a browser without an account uses to prove an outfit is its own. */
export const OUTFIT_KEY_HEADER = 'x-outfit-key';

const slots = z
  .array(z.enum(PIECE_SLOTS))
  .max(PIECE_SLOTS.length)
  .refine((list) => new Set(list).size === list.length, 'Each place once');
const budget = z.number().int().min(100).max(1_000_000_000_000);

export const createOutfitSchema = z
  .object({
    description: z.string().trim().max(OUTFIT_DESCRIPTION_MAX).optional(),
    photo: z
      .object({
        contentType: z.enum(OUTFIT_PHOTO_TYPES),
        sizeBytes: z.number().int().min(1).max(OUTFIT_PHOTO_MAX_BYTES),
      })
      .optional(),
    occasion: z.enum(OCCASIONS).optional(),
    /** The most to spend on one piece, in paisa. */
    budgetMinor: budget.optional(),
    slots: slots.default([]),
    locale: z.enum(['en', 'ur']).default('en'),
    /** Needed without an account. */
    captcha: z.string().min(1).max(4096).optional(),
  })
  .strict()
  .refine((o) => o.photo !== undefined || (o.description ?? '').length >= 10, {
    path: ['description'],
    message: 'Add a photo, or describe the dress in a sentence',
  });
export type CreateOutfit = z.input<typeof createOutfitSchema>;

const confirmedColour = z.object({ family: z.enum(COLOUR_FAMILIES), hex: hex.optional() });

/** The profile as the customer confirmed it. Matching runs on this, never on an unchecked guess. */
export const confirmOutfitSchema = z
  .object({
    dressType: z.enum(DRESS_TYPES).nullable(),
    colours: z.object({
      base: confirmedColour.nullable(),
      accent: confirmedColour.nullable(),
      embroidery: confirmedColour.nullable(),
      dupatta: confirmedColour.nullable(),
    }),
    metallicWork: z.enum(METALLIC_WORK).nullable(),
    workDensity: z.enum(WORK_DENSITY).nullable(),
    neckline: z.enum(NECKLINES).nullable(),
    occasion: z.enum(OCCASIONS).nullable(),
    undertone: z.enum(UNDERTONES).nullable().default(null),
    budgetMinor: budget.nullable().default(null),
    slots: slots.default([]),
  })
  .strict();
export type ConfirmOutfit = z.input<typeof confirmOutfitSchema>;
export type ConfirmedOutfit = z.output<typeof confirmOutfitSchema>;

export const saveOutfitLookSchema = z
  .object({
    /** Which look of the match to save, counted from zero. */
    look: z.number().int().min(0).max(9),
    name: z.string().trim().min(1).max(80),
  })
  .strict();
export type SaveOutfitLook = z.infer<typeof saveOutfitLookSchema>;

// ---- Matches --------------------------------------------------------------------------------------

/** Why a piece suits the dress, as a rule the web words in the reader's language. */
export const MATCH_REASON_CODES = [
  'ECHO_ACCENT',
  'ECHO_EMBROIDERY',
  'ECHO_DUPATTA',
  'ECHO_BASE',
  'CONTRAST',
  'NEUTRAL',
  'METAL_GOLD_WORK',
  'METAL_SILVER_WORK',
  'METAL_COPPER_WORK',
  'UNDERTONE_WARM',
  'UNDERTONE_COOL',
  'NECK_HIGH',
  'NECK_V',
  'NECK_BOAT',
  'NECK_OPEN',
  'BALANCE_QUIET',
  'BALANCE_STATEMENT',
  'OCCASION',
  'STYLE',
] as const;
export type MatchReasonCode = (typeof MATCH_REASON_CODES)[number];

export const matchReasonSchema = z.object({
  code: z.enum(MATCH_REASON_CODES),
  /** The stone colour an echo or contrast is about. */
  colour: z.enum(COLOUR_FAMILIES).optional(),
});
export type MatchReason = z.infer<typeof matchReasonSchema>;

/** A match as stored: which pieces and why. Prices and stock are read fresh every time it shows. */
export const storedPieceSchema = z.object({
  storeId: z.uuid(),
  productId: z.uuid(),
  slots: z.array(z.enum(PIECE_SLOTS)),
  reasons: z.array(matchReasonSchema),
  /** The model's own sentence, when it wrote one that passed the checks. */
  text: z.string().nullable(),
});
export type StoredPiece = z.infer<typeof storedPieceSchema>;

export const storedMatchSchema = z.object({
  looks: z.array(z.object({ text: z.string().nullable(), pieces: z.array(storedPieceSchema) })),
  singles: z.array(storedPieceSchema),
});
export type StoredMatch = z.infer<typeof storedMatchSchema>;

export interface MatchPiece {
  storeId: string;
  storeName: string;
  productId: string;
  slots: PieceSlot[];
  reasons: MatchReason[];
  text: string | null;
  product: PublicProductCard;
  /** Today's lowest price among options that are in stock, in paisa. */
  priceMinor: number;
  /** Present when the piece can be tried on in the browser. */
  tryOn: PublicTryOn | null;
}

export interface MatchLook {
  /** Its place in the stored match, for saving it. */
  index: number;
  text: string | null;
  pieces: MatchPiece[];
  totalMinor: number;
}

export const OUTFIT_MATCH_STATUSES = ['PENDING', 'READY', 'FAILED'] as const;
export type OutfitMatchStatus = (typeof OUTFIT_MATCH_STATUSES)[number];

export interface OutfitMatch {
  status: OutfitMatchStatus;
  /** False when the looks and reasons came from the rules alone. */
  usedAi: boolean;
  looks: MatchLook[];
  singles: MatchPiece[];
}

export interface OutfitView {
  id: string;
  status: OutfitStatus;
  retakeReason: RetakeReason | null;
  description: string | null;
  /** A short-lived link to the customer's own photo, while it is kept. */
  photoUrl: string | null;
  /** When the photo will be deleted. Null once it is gone, or when a saved look keeps it. */
  photoDeletesAt: string | null;
  analysis: OutfitAnalysis | null;
  confirmed: OutfitProfile | null;
  occasion: Occasion | null;
  budgetMinor: number | null;
  slots: PieceSlot[];
  match: OutfitMatch | null;
  createdAt: string;
}

export interface OutfitTicket {
  id: string;
  /** Only for a browser without an account: send it back in the `x-outfit-key` header. */
  key: string | null;
  /** Where to send the photo, when one was announced. */
  upload: { url: string; fields: Record<string, string>; expiresAt: string } | null;
}

export type { ColourFamily, MeasuredColour };
