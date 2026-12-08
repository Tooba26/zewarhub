import {
  COLOUR_FAMILIES,
  COLOUR_ROLES,
  DRESS_TYPES,
  METALLIC_WORK,
  NECKLINES,
  OCCASIONS,
  WORK_DENSITY,
  type ColourFamily,
  type ColourRole,
  type ConfirmedOutfit,
  type DressType,
  type MeasuredColour,
  type MetallicWork,
  type Neckline,
  type Occasion,
  type OutfitAnalysis,
  type OutfitColour,
  type OutfitField,
  type OutfitProfile,
  type OutfitQuestion,
  type WorkDensity,
} from '@zewarhub/contracts';
import { z } from 'zod';
import {
  classify,
  deltaE2000,
  dominantColours,
  familyHex,
  foreground,
  hexToLab,
  regionPixels,
  type Box,
  type PixelGrid,
} from '../style/colour.js';

/**
 * Turns what the model read, what the customer wrote and what the pixels show into one outfit
 * profile. Colours come from the pixels whenever there is a photo; names only fill the gaps. When
 * two sources disagree about a colour the customer is asked, never overruled.
 */

/** Below this the model's answer is left out. */
export const MIN_CONFIDENCE = 0.6;

const scored = <T extends z.ZodType>(value: T) => z.object({ value, confidence: z.number() });
const box = z
  .object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })
  .nullable()
  .catch(null);

/** What the model returns: a value and a confidence per field, and where each part of the dress is. */
export const outfitDraftSchema = z.object({
  hasGarment: z.boolean(),
  dressType: scored(z.enum(DRESS_TYPES).nullable()),
  regions: z.object({ garment: box, dupatta: box, border: box }),
  colours: z.object({
    base: scored(z.enum(COLOUR_FAMILIES).nullable()),
    accent: scored(z.enum(COLOUR_FAMILIES).nullable()),
    embroidery: scored(z.enum(COLOUR_FAMILIES).nullable()),
    dupatta: scored(z.enum(COLOUR_FAMILIES).nullable()),
  }),
  metallicWork: scored(z.enum(METALLIC_WORK).nullable()),
  workDensity: scored(z.enum(WORK_DENSITY).nullable()),
  neckline: scored(z.enum(NECKLINES).nullable()),
  occasion: scored(z.enum(OCCASIONS).nullable()),
});
export type OutfitDraft = z.infer<typeof outfitDraftSchema>;

export function parseOutfitDraft(json: unknown): OutfitDraft | null {
  const parsed = outfitDraftSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

// ---- The customer's own words ---------------------------------------------------------------------

const COLOUR_WORDS: [RegExp, ColourFamily][] = [
  [/\b(maroon|mehroon|burgundy|wine)\b|مہرون/, 'MAROON'],
  [/\b(navy( blue)?|midnight blue)\b/, 'NAVY'],
  [/\b(teal|turquoise|feroz[ai]|sea ?green)\b|فیروزی/, 'TEAL'],
  [/\b(royal|sky) blue\b/, 'BLUE'],
  [/\b(mehndi|bottle|mint|olive) green\b/, 'GREEN'],
  [/\b(red|laal|lal|surkh|crimson)\b|سرخ|لال/, 'RED'],
  [/\b(pink|gulabi|peach|blush)\b|گلابی/, 'PINK'],
  [/\b(orange|rust|narangi)\b|نارنجی/, 'ORANGE'],
  [/\b(yellow|peela|peeli|mustard|lemon)\b|پیلا|پیلی/, 'YELLOW'],
  [/\b(green|sabz|emerald|mint|olive|mehndi green)\b|سبز/, 'GREEN'],
  [/\b(blue|neela|neeli|sky|royal blue)\b|نیلا|نیلی/, 'BLUE'],
  [/\b(purple|jamni|lilac|lavender|mauve|plum)\b|جامنی/, 'PURPLE'],
  [/\b(white|safaid|sufaid|ivory|cream|off[- ]?white)\b|سفید/, 'WHITE'],
  [/\b(black|kala|kali)\b|کالا|کالی|سیاہ/, 'BLACK'],
  [/\b(gr[ae]y)\b/, 'GREY'],
  [/\b(brown|beige|coffee|chocolate|camel)\b/, 'BROWN'],
];

const DRESS_WORDS: [RegExp, DressType][] = [
  [/\ble(he|h)nga\b|لہنگا/, 'LEHENGA_CHOLI'],
  [/\bsharara\b|شرارہ/, 'SHARARA'],
  [/\bgharara\b|غرارہ/, 'GHARARA'],
  [/\bsa(ree|ri)\b|ساڑھی/, 'SAREE'],
  [/\b(anarkali|pishwas|peshwas|frock)\b|انارکلی/, 'ANARKALI'],
  [/\b(maxi|gown)\b/, 'MAXI_GOWN'],
  [/\babaya\b|عبایا/, 'ABAYA'],
  [/\bkurt[ai]\b|کرتا|کرتی/, 'KURTA'],
  [/\b(shalwar|kameez|qameez|suit)\b|قمیض|شلوار/, 'SHALWAR_KAMEEZ'],
  [/\b(jeans|skirt|western|blouse|top|dress)\b/, 'WESTERN'],
];

const NECK_WORDS: [RegExp, Neckline][] = [
  [/\b(high|closed|ban|collar(ed)?|turtle) ?neck\b|\bban gala\b/, 'HIGH'],
  [/\bv[- ]?neck\b/, 'V'],
  [/\bboat[- ]?neck\b/, 'BOAT'],
  [/\bsquare[- ]?neck\b/, 'SQUARE'],
  [/\bsweetheart\b/, 'SWEETHEART'],
  [/\b(deep|plunging)[- ]?neck\b/, 'DEEP'],
  [/\bround[- ]?neck\b/, 'ROUND'],
];

const OCCASION_WORDS: [RegExp, Occasion][] = [
  [/\bmehn?di\b|\bmayun\b|مہندی/, 'MEHNDI'],
  [/\bbara+t\b|\bnikah\b|بارات/, 'BARAT'],
  [/\bwalima\b|ولیمہ/, 'WALIMA'],
  [/\beid\b|عید/, 'EID'],
  [/\bpart(y|ies)\b|\bformal\b|\bdinner\b/, 'PARTY'],
  [/\beveryday\b|\bdaily\b|\boffice\b|\bcasual\b/, 'EVERYDAY'],
];

function first<T>(text: string, table: [RegExp, T][]): T | null {
  for (const [pattern, value] of table) if (pattern.test(text)) return value;
  return null;
}

export interface Described {
  dressType: DressType | null;
  colours: Partial<Record<ColourRole, ColourFamily>>;
  metallicWork: MetallicWork | null;
  workDensity: WorkDensity | null;
  neckline: Neckline | null;
  occasion: Occasion | null;
}

/** Colour words in the order they are written, each with where it starts. */
function colourMentions(text: string): { family: ColourFamily; at: number; end: number }[] {
  const found: { family: ColourFamily; at: number; end: number }[] = [];
  // Longer names come first in the table, so "navy blue" is navy and its "blue" is not counted again.
  for (const [pattern, family] of COLOUR_WORDS) {
    const global = new RegExp(pattern.source, 'g');
    for (let m = global.exec(text); m; m = global.exec(text)) {
      const at = m.index;
      const end = at + m[0].length;
      if (!found.some((f) => at < f.end && end > f.at)) found.push({ family, at, end });
    }
  }
  return found.sort((x, y) => x.at - y.at);
}

/** What a description says, by fixed rules. Unknown stays empty; nothing is guessed. */
export function describeOutfit(description: string | null): Described {
  // "Gold work" and "silver zari" name the metallic work, not the dress colour.
  const text = (description ?? '').toLowerCase();
  const mentions = colourMentions(text);
  const colours: Described['colours'] = {};
  // A colour is the dupatta's only when it sits right beside the word: "mint green dupatta",
  // "dupatta in red". "Blue kameez with a dupatta" says nothing about the dupatta.
  const dupatta = /\bdupatta\b|دوپٹہ/.exec(text);
  const ofDupatta = dupatta
    ? mentions.find((m) => {
        const before = text.slice(m.end, dupatta.index);
        const after = text.slice(dupatta.index + dupatta[0].length, m.at);
        return m.end <= dupatta.index
          ? /^\s*(\S{1,10}\s+)?$/.test(before)
          : /^\s*((is|in|of|was)\s+)?$/.test(after);
      })
    : undefined;
  if (ofDupatta) colours.dupatta = ofDupatta.family;
  const rest = mentions.filter((m) => m !== ofDupatta);
  if (rest[0]) colours.base = rest[0].family;
  const second = rest.find((m) => m.family !== colours.base);
  if (second) colours.accent = second.family;

  let metallicWork: MetallicWork | null = null;
  if (/\b(silver|chandi)\b|چاندی/.test(text)) metallicWork = 'SILVER';
  if (/\b(copper|rose gold|antique)\b/.test(text)) metallicWork = 'COPPER';
  if (/\b(gold(en)?|zari|gota|tilla|dabka)\b|سنہر|زری|گوٹا/.test(text)) metallicWork = 'GOLD';
  const plain = /\b(plain|no embroidery|without embroidery|solid)\b|سادہ/.test(text);
  if (plain && metallicWork === null) metallicWork = 'NONE';

  let workDensity: WorkDensity | null = null;
  const work = 'embroider\\w*|work|zari|gota|tilla|dabka|sequins?';
  if (
    /\bembroider\w*\b|\b(thread|mirror|zari|gota) ?work\b|\bsequins?\b|\b(zari|gota|tilla|dabka)\b|کڑھائی/.test(
      text,
    )
  )
    workDensity = 'MEDIUM';
  if (
    new RegExp(`\\b(light(ly)?|subtle|minimal|delicate) (` + work + `)\\b|\\bsimple\\b|ہلک`).test(
      text,
    )
  )
    workDensity = 'LIGHT';
  if (/\b(heav(y|ily)|bridal|full(y)? embroidered)\b|بھاری|دلہن/.test(text)) workDensity = 'HEAVY';
  if (plain) workDensity = 'NONE';

  return {
    dressType: first(text, DRESS_WORDS),
    colours,
    metallicWork,
    workDensity,
    neckline: first(text, NECK_WORDS),
    occasion: first(text, OCCASION_WORDS),
  };
}

// ---- Colours --------------------------------------------------------------------------------------

/** Families close enough that disagreeing about them is not worth a question. */
const NEAR: [ColourFamily, ColourFamily][] = [
  ['RED', 'MAROON'],
  ['BLUE', 'NAVY'],
  ['GREEN', 'TEAL'],
  ['YELLOW', 'GOLD'],
  ['WHITE', 'SILVER'],
  ['SILVER', 'GREY'],
  ['ORANGE', 'BROWN'],
];

export function sameColour(a: ColourFamily, b: ColourFamily): boolean {
  return a === b || NEAR.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}

const named = (
  family: ColourFamily,
  source: OutfitColour['source'] = 'DESCRIPTION',
): OutfitColour => ({
  family,
  hex: familyHex(family),
  source,
});

const measuredColour = (c: MeasuredColour): OutfitColour => ({
  family: c.family,
  hex: c.hex,
  source: 'MEASURED',
});

/** Colours covering less of a region than this are trim or noise, not the colour of that part. */
const MIN_PART = 0.08;
/** Two colours closer than this are the same cloth in different light. */
const DISTINCT_DE = 15;

const distinct = (a: MeasuredColour, b: MeasuredColour) => deltaE2000(a.lab, b.lab) >= DISTINCT_DE;

export interface Measured {
  /** The dress itself, largest colour first. */
  garment: MeasuredColour[];
  dupatta: MeasuredColour[];
  border: MeasuredColour[];
}

const usable = (b: Box | null): b is Box =>
  b !== null && b.w > 0.05 && b.h > 0.05 && b.x >= 0 && b.y >= 0 && b.x < 1 && b.y < 1;

/**
 * Measures the photo where the model said each part is. Without those boxes the whole dress is
 * measured, with a plain background removed.
 */
export function measureOutfit(grid: PixelGrid, regions: OutfitDraft['regions'] | null): Measured {
  const part = (b: Box | null | undefined) =>
    b && usable(b) ? dominantColours(regionPixels(grid, b)) : [];
  const garment = part(regions?.garment);
  return {
    garment: garment.length > 0 ? garment : dominantColours(foreground(grid)),
    dupatta: part(regions?.dupatta),
    border: part(regions?.border),
  };
}

export interface AnalysisInput {
  draft: OutfitDraft | null;
  described: Described;
  /** Null when there is no photo. */
  measured: Measured | null;
  /** The occasion the customer chose on the form, which is theirs. */
  chosenOccasion: Occasion | null;
}

/** One profile from every source, with the questions to ask where they disagree. */
export function buildAnalysis(input: AnalysisInput): OutfitAnalysis {
  const { draft, described, measured } = input;
  const confidence: Partial<Record<OutfitField, number>> = {};
  const round = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 100) / 100;
  const sure = <T>(
    field: OutfitField,
    answer: { value: T | null; confidence: number } | undefined,
  ) => {
    if (!answer) return null;
    confidence[field] = round(answer.confidence);
    return answer.confidence >= MIN_CONFIDENCE ? answer.value : null;
  };

  const garment = measured?.garment ?? [];
  const base = garment[0];
  const accent = garment
    .slice(1)
    .filter((c) => c.share >= MIN_PART && (!base || distinct(c, base)))
    .sort((x, y) => Number(x.metallic) - Number(y.metallic))[0];
  const border = (measured?.border ?? []).find((c) => !base || distinct(c, base));
  const metallicTrim = garment.slice(1).find((c) => c.metallic && (!base || distinct(c, base)));
  const dupatta = measured?.dupatta[0];
  const seen: Partial<Record<ColourRole, MeasuredColour>> = {
    ...(base ? { base } : {}),
    ...(accent ? { accent } : {}),
    ...((border ?? metallicTrim) ? { embroidery: border ?? metallicTrim } : {}),
    ...(dupatta ? { dupatta } : {}),
  };

  const colours = { base: null, accent: null, embroidery: null, dupatta: null } as Record<
    ColourRole,
    OutfitColour | null
  >;
  const questions: OutfitQuestion[] = [];
  for (const role of COLOUR_ROLES) {
    const ai = sure(role, draft?.colours[role]);
    const said = described.colours[role];
    const pixel = seen[role];
    if (pixel) {
      colours[role] = measuredColour(pixel);
      // The customer's own words come first; one question per colour is enough.
      const other = said ?? ai;
      if (other && !sameColour(other, pixel.family)) {
        questions.push({
          role,
          kind: said ? 'DESCRIPTION' : 'NAME',
          said: other,
          measured: measuredColour(pixel),
        });
      }
    } else if (said) {
      colours[role] = named(said);
    } else if (ai) {
      colours[role] = named(ai, 'AI');
    }
  }

  const profile: OutfitProfile = {
    dressType: sure('dressType', draft?.dressType) ?? described.dressType,
    colours,
    metallicWork: sure('metallicWork', draft?.metallicWork) ?? described.metallicWork,
    workDensity: sure('workDensity', draft?.workDensity) ?? described.workDensity,
    neckline: sure('neckline', draft?.neckline) ?? described.neckline,
    occasion: input.chosenOccasion ?? described.occasion ?? sure('occasion', draft?.occasion),
  };
  return {
    profile,
    confidence,
    questions,
    palette: garment.slice(0, 6),
    usedPhoto: measured !== null,
    usedAi: draft !== null,
  };
}

/** True when nothing at all was understood, so there is nothing to confirm or match. */
export function isEmptyProfile(p: OutfitProfile): boolean {
  return (
    p.dressType === null &&
    Object.values(p.colours).every((c) => c === null) &&
    p.metallicWork === null &&
    p.workDensity === null &&
    p.neckline === null
  );
}

/**
 * The profile as the customer confirmed it. A colour they left alone keeps its measured value; one
 * they changed becomes the typical colour of the family they chose.
 */
export function confirmedProfile(
  input: ConfirmedOutfit,
  analysed: OutfitProfile | null,
): OutfitProfile {
  const colours = { base: null, accent: null, embroidery: null, dupatta: null } as Record<
    ColourRole,
    OutfitColour | null
  >;
  for (const role of COLOUR_ROLES) {
    const chosen = input.colours[role];
    if (!chosen) continue;
    const before = analysed?.colours[role] ?? null;
    if (before && before.family === chosen.family && (!chosen.hex || chosen.hex === before.hex)) {
      colours[role] = before;
    } else if (chosen.hex && classify(hexToLab(chosen.hex)).family === chosen.family) {
      colours[role] = { family: chosen.family, hex: chosen.hex, source: 'CUSTOMER' };
    } else {
      colours[role] = named(chosen.family, 'CUSTOMER');
    }
  }
  return {
    dressType: input.dressType,
    colours,
    metallicWork: input.metallicWork,
    workDensity: input.workDensity,
    neckline: input.neckline,
    occasion: input.occasion,
    undertone: input.undertone,
  };
}
