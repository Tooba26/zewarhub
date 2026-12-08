import {
  DEFAULT_SETTINGS,
  formulaPrice,
  platformSettingsSchema,
  type Metal,
  type PlatformSettings,
  type PriceBreakdown,
  type PriceQuote,
  type QuoteStatus,
} from '@zewarhub/contracts';
import type { TenantTx } from '../../platform/tenancy/tenant-db.js';

const HOUR_MS = 3_600_000;

/** Settings from the table, with the plan's defaults for anything missing or out of range. */
export async function readSettings(tx: TenantTx): Promise<PlatformSettings> {
  const rows = await tx.platformSetting.findMany();
  const values = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const parsed = platformSettingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...values });
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}

export interface CurrentRate {
  id: string;
  perGramMinor: number;
  effectiveAt: Date;
}

/** The newest rate for each metal, read with one index scan per metal. */
export async function latestRates(tx: TenantTx): Promise<Map<Metal, CurrentRate>> {
  const rows = await tx.$queryRaw<
    { metal: Metal; id: string; per_gram_minor: bigint; effective_at: Date }[]
  >`
    SELECT DISTINCT ON (metal) metal, id, per_gram_minor, effective_at
      FROM metal_rates ORDER BY metal, effective_at DESC, id DESC`;
  return new Map(
    rows.map((r) => [
      r.metal,
      { id: r.id, perGramMinor: Number(r.per_gram_minor), effectiveAt: r.effective_at },
    ]),
  );
}

export const isStale = (rate: CurrentRate, settings: PlatformSettings, now: Date) =>
  now.getTime() - rate.effectiveAt.getTime() > settings.rateMaxAgeHours * HOUR_MS;

interface VariantForQuote {
  id: string;
  price_minor: bigint;
  net_weight_mg: number | null;
  product_type: string;
  metal: Metal | null;
  fineness: number | null;
  making_charge_minor: bigint;
  making_per_gram_minor: bigint;
  gemstone_value_minor: bigint;
  markup_bps: number;
}

export interface QuoteContext {
  settings: PlatformSettings;
  rates: Map<Metal, CurrentRate>;
  now: Date;
}

export async function quoteContext(tx: TenantTx, now = new Date()): Promise<QuoteContext> {
  return { settings: await readSettings(tx), rates: await latestRates(tx), now };
}

/**
 * Works out a variant's price from its rule. Only fine jewellery with a metal, a fineness and a
 * net weight can follow the rate. With no rate, or a rate older than the allowed age, the price is
 * left as it was (frozen) rather than recalculated from stale data.
 */
export function quote(
  v: VariantForQuote,
  ctx: QuoteContext,
): {
  status: QuoteStatus;
  breakdown: PriceBreakdown | null;
  rate: CurrentRate | null;
} {
  if (v.product_type !== 'FINE_JEWELLERY' || !v.metal || !v.fineness || !v.net_weight_mg) {
    return { status: 'MISSING_DETAILS', breakdown: null, rate: null };
  }
  const rate = ctx.rates.get(v.metal) ?? null;
  if (!rate) return { status: 'NO_RATE', breakdown: null, rate: null };
  const result = formulaPrice({
    netWeightMg: v.net_weight_mg,
    fineness: v.fineness,
    ratePerGramMinor: rate.perGramMinor,
    rule: {
      makingChargeMinor: Number(v.making_charge_minor),
      makingPerGramMinor: Number(v.making_per_gram_minor),
      gemstoneValueMinor: Number(v.gemstone_value_minor),
      markupBps: v.markup_bps,
    },
  });
  const breakdown: PriceBreakdown = {
    netWeightMg: v.net_weight_mg,
    fineness: v.fineness,
    metal: v.metal,
    ratePerGramMinor: rate.perGramMinor,
    ...result,
  };
  return { status: isStale(rate, ctx.settings, ctx.now) ? 'FROZEN' : 'APPLIED', breakdown, rate };
}

/**
 * Recalculates the rule-priced variants of one store: all of them, those of one product, or those
 * of one metal. Each variant gets a stored calculation whenever its outcome changes, and an applied
 * result becomes its price. Runs in the store's scope.
 */
export async function requote(
  tx: TenantTx,
  storeId: string,
  scope: { productId?: string; variantIds?: string[]; metal?: Metal },
  ctx: QuoteContext,
): Promise<{ applied: number; frozen: number; unchanged: number }> {
  // One requote per store at a time. Two at once would both read the old calculation and both
  // record the same new one; the second now waits, then finds nothing has changed.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('pricing:' || ${storeId}))`;
  const variants = await tx.$queryRaw<VariantForQuote[]>`
    SELECT v.id, v.price_minor, v.net_weight_mg, p.product_type::text AS product_type,
           j.metal, j.fineness, r.making_charge_minor, r.making_per_gram_minor,
           r.gemstone_value_minor, r.markup_bps
      FROM pricing_rules r
      JOIN product_variants v ON v.id = r.variant_id AND v.store_id = r.store_id
      JOIN products p ON p.id = v.product_id AND p.store_id = v.store_id
      LEFT JOIN product_jewellery_details j ON j.product_id = p.id
     WHERE r.store_id = ${storeId}::uuid AND r.enabled
       AND (${scope.productId ?? null}::uuid IS NULL OR p.id = ${scope.productId ?? null}::uuid)
       AND (${scope.variantIds ?? null}::uuid[] IS NULL OR v.id = ANY(${scope.variantIds ?? null}::uuid[]))
       AND (${scope.metal ?? null}::text IS NULL OR j.metal::text = ${scope.metal ?? null}::text)
     ORDER BY v.id`;
  const counts = { applied: 0, frozen: 0, unchanged: 0 };
  if (variants.length === 0) return counts;
  // The last calculation of every variant in one query, not one per variant.
  const lastRows = await tx.$queryRaw<
    {
      variant_id: string;
      status: QuoteStatus;
      total_minor: bigint | null;
      rate_id: string | null;
      price_minor: bigint;
    }[]
  >`
    SELECT DISTINCT ON (variant_id) variant_id, status, total_minor, rate_id, price_minor
      FROM price_calculations
     WHERE store_id = ${storeId}::uuid AND variant_id = ANY(${variants.map((v) => v.id)}::uuid[])
     ORDER BY variant_id, created_at DESC, id DESC`;
  const lastOf = new Map(lastRows.map((r) => [r.variant_id, r]));
  for (const v of variants) {
    const result = quote(v, ctx);
    const previous = Number(v.price_minor);
    const price =
      result.status === 'APPLIED' && result.breakdown ? result.breakdown.totalMinor : previous;
    const last = lastOf.get(v.id);
    const total = result.breakdown?.totalMinor ?? null;
    const same =
      last !== undefined &&
      last.status === result.status &&
      (last.total_minor === null ? null : Number(last.total_minor)) === total &&
      last.rate_id === (result.rate?.id ?? null) &&
      Number(last.price_minor) === price;
    if (same) {
      counts.unchanged += 1;
      continue;
    }
    await tx.priceCalculation.create({
      data: {
        storeId,
        variantId: v.id,
        rateId: result.rate?.id ?? null,
        status: result.status,
        inputs: {
          tolaMg: ctx.settings.tolaMg,
          rateMaxAgeHours: ctx.settings.rateMaxAgeHours,
          rateEffectiveAt: result.rate?.effectiveAt.toISOString() ?? null,
          ...(result.breakdown ?? {}),
        },
        totalMinor: total === null ? null : BigInt(total),
        previousPriceMinor: BigInt(previous),
        priceMinor: BigInt(price),
      },
    });
    if (price !== previous) {
      await tx.productVariant.updateMany({
        where: { id: v.id, storeId },
        data: { priceMinor: BigInt(price) },
      });
    }
    if (result.status === 'APPLIED') counts.applied += 1;
    else counts.frozen += 1;
  }
  return counts;
}

/** The latest calculation for each variant of a product, for the editor. */
export async function latestQuotes(
  tx: TenantTx,
  storeId: string,
  variantIds: string[],
): Promise<Map<string, PriceQuote>> {
  if (variantIds.length === 0) return new Map();
  const rows = await tx.$queryRaw<
    {
      variant_id: string;
      status: QuoteStatus;
      inputs: Record<string, unknown>;
      rate_id: string | null;
      created_at: Date;
    }[]
  >`
    SELECT DISTINCT ON (variant_id) variant_id, status, inputs, rate_id, created_at
      FROM price_calculations
     WHERE store_id = ${storeId}::uuid AND variant_id = ANY(${variantIds}::uuid[])
     ORDER BY variant_id, created_at DESC, id DESC`;
  return new Map(
    rows.map((r) => {
      const i = r.inputs;
      const breakdown =
        typeof i['totalMinor'] === 'number'
          ? (Object.fromEntries(
              [
                'netWeightMg',
                'fineness',
                'metal',
                'ratePerGramMinor',
                'metalValueMinor',
                'makingMinor',
                'gemstoneValueMinor',
                'markupMinor',
                'totalMinor',
              ].map((k) => [k, i[k]]),
            ) as unknown as PriceBreakdown)
          : null;
      return [
        r.variant_id,
        {
          status: r.status,
          breakdown,
          rate:
            r.rate_id && typeof i['rateEffectiveAt'] === 'string'
              ? { id: r.rate_id, effectiveAt: i['rateEffectiveAt'] }
              : null,
          calculatedAt: r.created_at.toISOString(),
        } satisfies PriceQuote,
      ];
    }),
  );
}
