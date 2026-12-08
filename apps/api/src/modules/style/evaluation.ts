import { STYLE_FIELDS, type StyleField, type StyleValues } from '@zewarhub/contracts';
import { z } from 'zod';
import type { AiProvider, PromptImage } from '../ai/provider.js';
import { combine, dominantColours, foreground, pixelGrid } from './colour.js';
import { isJewellery, mergeProfile, ruleProfile, type ProductFacts } from './rules.js';
import {
  parseDraft,
  STYLE_JSON_SCHEMA,
  STYLE_SYSTEM,
  stylePrompt,
} from './style-profile.runner.js';

/**
 * Measures style profiles against hand-labelled products. A field counts as correct only when it
 * matches the label exactly (lists as sets). Leaving a field empty is counted apart from getting
 * it wrong: an empty field costs a match, a wrong one misleads a customer.
 */

export const evalCaseSchema = z.object({
  id: z.string().min(1),
  facts: z.object({
    productType: z.enum(['FINE_JEWELLERY', 'ARTIFICIAL_JEWELLERY', 'HANDMADE_ART']),
    categorySlug: z.string().nullable(),
    titleEn: z.string(),
    titleUr: z.string().nullable().default(null),
    descriptionEn: z.string().nullable().default(null),
    tags: z.array(z.string()).default([]),
    metal: z.enum(['GOLD', 'SILVER', 'PLATINUM', 'PALLADIUM']).nullable().default(null),
    plating: z
      .enum(['NONE', 'GOLD', 'ROSE_GOLD', 'SILVER', 'RHODIUM', 'OTHER'])
      .nullable()
      .default(null),
    baseMaterial: z.string().nullable().default(null),
    stonesText: z.string().nullable().default(null),
    gemstones: z.array(z.string()).default([]),
    netWeightGrams: z.number().nullable().default(null),
  }),
  /** Photo files, relative to the evaluation folder. Optional: text-only cases test the rules. */
  photos: z.array(z.string()).default([]),
  /** Only the fields someone labelled. */
  expected: z.partialRecord(z.enum(STYLE_FIELDS), z.unknown()),
});
export type EvalCase = z.infer<typeof evalCaseSchema> & { facts: ProductFacts };

export interface FieldScore {
  field: StyleField;
  labelled: number;
  correct: number;
  empty: number;
  wrong: number;
  accuracy: number;
}

const isEmpty = (v: unknown) =>
  v === null || v === undefined || (Array.isArray(v) && v.length === 0);

function same(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    const x = a as unknown[];
    const y = b as unknown[];
    return x.length === y.length && new Set([...x, ...y]).size === new Set(x).size;
  }
  return a === b;
}

export function scoreCases(results: { expected: EvalCase['expected']; actual: StyleValues }[]) {
  return STYLE_FIELDS.map((field): FieldScore => {
    let labelled = 0;
    let correct = 0;
    let empty = 0;
    let wrong = 0;
    for (const { expected, actual } of results) {
      if (!(field in expected)) continue;
      labelled += 1;
      const want = expected[field];
      const got = actual[field];
      if (same(want, got)) correct += 1;
      else if (isEmpty(got)) empty += 1;
      else wrong += 1;
    }
    return {
      field,
      labelled,
      correct,
      empty,
      wrong,
      accuracy: labelled === 0 ? 1 : Math.round((correct / labelled) * 1000) / 1000,
    };
  });
}

export function formatScores(scores: FieldScore[]): string {
  const rows = scores.map(
    (s) =>
      `${s.field.padEnd(15)} ${String(s.labelled).padStart(4)} ${String(s.correct).padStart(7)} ` +
      `${String(s.empty).padStart(5)} ${String(s.wrong).padStart(5)} ${(s.accuracy * 100).toFixed(1).padStart(8)}%`,
  );
  return [`${'field'.padEnd(15)} ${'n'.padStart(4)} correct empty wrong accuracy`, ...rows].join(
    '\n',
  );
}

export const evalFileSchema = z.object({ cases: z.array(evalCaseSchema) });

const NOTHING: StyleValues = {
  pieceTypes: [],
  metalTone: null,
  styleFamily: null,
  heaviness: null,
  necklaceLength: null,
  earringType: null,
  occasions: [],
  stoneColours: [],
};

/**
 * Profiles one case exactly as the worker does: measured colours, the rules and, when a provider
 * is given, the model. Photos arrive as WebP, as the media pipeline would have made them.
 */
export async function profileCase(
  item: EvalCase,
  provider: AiProvider | null,
  photos: PromptImage[] = [],
): Promise<StyleValues> {
  if (!isJewellery(item.facts)) return NOTHING;
  const measured = combine(
    await Promise.all(
      photos.map(async (p) => dominantColours(foreground(await pixelGrid(p.data)))),
    ),
  );
  let draft = null;
  if (provider) {
    const result = await provider.structured({
      system: STYLE_SYSTEM,
      prompt: stylePrompt(item.facts, photos.length),
      schema: STYLE_JSON_SCHEMA,
      images: photos,
    });
    draft = result.refused ? null : parseDraft(result.json);
    if (draft && !draft.isJewellery) draft = null;
  }
  return mergeProfile({
    current: null,
    sellerFields: [],
    rules: ruleProfile(item.facts),
    draft,
    measured,
  }).values;
}
