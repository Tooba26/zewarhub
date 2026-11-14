import { z } from 'zod';
import { METALS, type Metal } from './catalog.js';

// ---- Platform settings ----------------------------------------------------------------------------

/**
 * Settings staff can change without a release. The tola follows the market (plan section 0), so it
 * is a setting in milligrams, defaulting to 11.664 g; changing it never alters stored weights.
 */
export const platformSettingsSchema = z.object({
  tolaMg: z.number().int().min(11_000).max(12_000),
  /** Formula prices freeze when the newest rate for their metal is older than this. */
  rateMaxAgeHours: z.number().int().min(1).max(168),
});
export type PlatformSettings = z.infer<typeof platformSettingsSchema>;

export const DEFAULT_SETTINGS: PlatformSettings = { tolaMg: 11_664, rateMaxAgeHours: 24 };

// ---- Metal rates ----------------------------------------------------------------------------------

export const RATE_UNITS = ['GRAM', 'TOLA'] as const;
export type RateUnit = (typeof RATE_UNITS)[number];

/** A rate for pure (999) metal, entered per gram or per tola. */
export const metalRateInputSchema = z.object({
  metal: z.enum(METALS),
  unit: z.enum(RATE_UNITS),
  /** Paisa per unit. Up to Rs 10 million per tola covers any realistic gold price. */
  priceMinor: z.number().int().min(1).max(1_000_000_000),
});
export type MetalRateInput = z.infer<typeof metalRateInputSchema>;

export interface MetalRate {
  id: string;
  metal: Metal;
  perGramMinor: number;
  perTolaMinor: number;
  enteredUnit: RateUnit;
  enteredMinor: number;
  source: 'MANUAL' | 'API';
  enteredByName: string | null;
  effectiveAt: string;
  /** Older than the allowed age: formula prices for this metal are frozen. */
  stale: boolean;
}

// ---- Formula pricing (plan section 7) -------------------------------------------------------------

export const pricingRuleSchema = z.object({
  enabled: z.boolean(),
  /** A fixed making charge, in paisa. */
  makingChargeMinor: z.number().int().min(0).max(1_000_000_000),
  /** A making charge per gram of net weight, in paisa. */
  makingPerGramMinor: z.number().int().min(0).max(100_000_000),
  gemstoneValueMinor: z.number().int().min(0).max(10_000_000_000),
  /** Basis points on top: 1000 is 10%. */
  markupBps: z.number().int().min(0).max(10_000),
});
export type PricingRuleInput = z.infer<typeof pricingRuleSchema>;

export const QUOTE_STATUSES = ['APPLIED', 'FROZEN', 'NO_RATE', 'MISSING_DETAILS'] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export interface PriceBreakdown {
  netWeightMg: number;
  fineness: number;
  metal: Metal;
  ratePerGramMinor: number;
  metalValueMinor: number;
  makingMinor: number;
  gemstoneValueMinor: number;
  markupMinor: number;
  totalMinor: number;
}

export interface PriceQuote {
  status: QuoteStatus;
  /** Present when the inputs were complete, even if the price was frozen. */
  breakdown: PriceBreakdown | null;
  rate: { id: string; effectiveAt: string } | null;
  calculatedAt: string;
}

export interface VariantPricing {
  variantId: string;
  rule: PricingRuleInput | null;
  /** The latest calculation for this variant, if any. */
  quote: PriceQuote | null;
  priceMinor: number;
}

/** Integer division rounding half away from zero, for money in paisa. */
function roundDiv(numerator: bigint, denominator: bigint): bigint {
  const q = numerator / denominator;
  const r = numerator % denominator;
  return r * 2n >= denominator ? q + 1n : q;
}

/**
 * The formula, in whole paisa:
 * price = (net weight × fineness/1000 × rate) + making charge + gemstone value + markup.
 * Weights are milligrams and the rate is per gram of pure metal, so the arithmetic stays exact
 * until one rounding per term.
 */
export function formulaPrice(input: {
  netWeightMg: number;
  fineness: number;
  ratePerGramMinor: number;
  rule: Omit<PricingRuleInput, 'enabled'>;
}): Omit<PriceBreakdown, 'metal' | 'netWeightMg' | 'fineness' | 'ratePerGramMinor'> {
  const weight = BigInt(input.netWeightMg);
  const metal = roundDiv(
    weight * BigInt(input.fineness) * BigInt(input.ratePerGramMinor),
    1_000_000n,
  );
  const making =
    BigInt(input.rule.makingChargeMinor) +
    roundDiv(weight * BigInt(input.rule.makingPerGramMinor), 1000n);
  const gems = BigInt(input.rule.gemstoneValueMinor);
  const subtotal = metal + making + gems;
  const markup = roundDiv(subtotal * BigInt(input.rule.markupBps), 10_000n);
  return {
    metalValueMinor: Number(metal),
    makingMinor: Number(making),
    gemstoneValueMinor: Number(gems),
    markupMinor: Number(markup),
    totalMinor: Number(subtotal + markup),
  };
}

/** Pure-metal price per gram from a price per tola, for a tola of `tolaMg` milligrams. */
export const perGramFromTola = (perTolaMinor: number, tolaMg: number) =>
  Number(roundDiv(BigInt(perTolaMinor) * 1000n, BigInt(tolaMg)));

export const perTolaFromGram = (perGramMinor: number, tolaMg: number) =>
  Number(roundDiv(BigInt(perGramMinor) * BigInt(tolaMg), 1000n));

// ---- Store policies -------------------------------------------------------------------------------

export const storePoliciesSchema = z.object({
  returnsEn: z.string().trim().max(2000),
  returnsUr: z.string().trim().max(2000).nullable(),
  deliveryEn: z.string().trim().max(2000),
  deliveryUr: z.string().trim().max(2000).nullable(),
});
export type StorePolicies = z.infer<typeof storePoliciesSchema>;

/** Published means a returns policy and a delivery policy, each with real content. */
export const MIN_POLICY_CHARS = 40;

// ---- Certificates and hallmarks -------------------------------------------------------------------

export const VERIFICATION_KINDS = ['CERTIFICATE', 'HALLMARK'] as const;
export type VerificationKind = (typeof VERIFICATION_KINDS)[number];

/**
 * Pakistan has no mandatory hallmarking, so "verified" is never a yes or no: each record says who
 * checked it (plan section 1).
 */
export const VERIFICATION_LEVELS = [
  'SELLER_DECLARED',
  'DOCUMENT_REVIEWED',
  'ISSUER_CONFIRMED',
] as const;
export type VerificationLevel = (typeof VERIFICATION_LEVELS)[number];

export const verificationInputSchema = z.object({
  kind: z.enum(VERIFICATION_KINDS),
  issuer: z.string().trim().min(2).max(120),
  number: z.string().trim().min(1).max(80),
  issuedOn: z.iso.date().nullable(),
  /** A clean uploaded document (certificate scan or hallmark photo), if any. */
  fileId: z.uuid().nullable(),
});
export type VerificationInput = z.infer<typeof verificationInputSchema>;

export const verificationDecisionSchema = z.discriminatedUnion('decision', [
  z.object({
    decision: z.literal('DOCUMENT_REVIEWED'),
    note: z.string().trim().max(500).optional(),
  }),
  z.object({
    decision: z.literal('ISSUER_CONFIRMED'),
    /** How staff confirmed it with the issuer, for the record. */
    note: z.string().trim().min(5).max(500),
  }),
  z.object({ decision: z.literal('REJECTED'), note: z.string().trim().min(5).max(500) }),
]);
export type VerificationDecision = z.infer<typeof verificationDecisionSchema>;

export interface VerificationRecord {
  id: string;
  productId: string;
  kind: VerificationKind;
  issuer: string;
  number: string;
  issuedOn: string | null;
  level: VerificationLevel;
  hasDocument: boolean;
  /** Set when staff turned a document down; the record stays seller-declared. */
  rejectedNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

// ---- Public trust score (plan section 12) ---------------------------------------------------------

export const TRUST_CRITERIA = [
  'approved',
  'documentsReviewed',
  'emailVerified',
  'phoneVerified',
  'websiteVerified',
  'policiesPublished',
  'aiDisclosures',
  'timeOnPlatform',
] as const;
export type TrustCriterionKey = (typeof TRUST_CRITERIA)[number];

/** Points per criterion. A criterion that does not apply is left out of both sides. */
export const TRUST_POINTS: Record<TrustCriterionKey, number> = {
  approved: 20,
  documentsReviewed: 15,
  emailVerified: 5,
  phoneVerified: 10,
  websiteVerified: 10,
  policiesPublished: 15,
  aiDisclosures: 15,
  timeOnPlatform: 10,
};

/** Days on the platform for full points; half from half of it. */
export const TRUST_FULL_DAYS = 180;
export const TRUST_RULE_VERSION = 1;

export interface TrustCriterion {
  key: TrustCriterionKey;
  met: boolean;
  /** Points earned, which can be partial for time on the platform. */
  points: number;
  outOf: number;
}

export interface TrustScore {
  /** 0 to 100: points earned over points that apply. */
  score: number;
  criteria: TrustCriterion[];
  ruleVersion: number;
  computedAt: string;
}
