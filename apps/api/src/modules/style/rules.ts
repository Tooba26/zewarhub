import {
  JEWELLERY_CATEGORY_SLUGS,
  type ColourFamily,
  type EarringType,
  type Heaviness,
  type MeasuredColour,
  type MetalTone,
  type NecklaceLength,
  type Occasion,
  type PieceType,
  type StyleDraft,
  type StyleField,
  type StyleFamily,
  type StyleSource,
  type StyleValues,
} from '@zewarhub/contracts';
import { measuredMetalTone, stoneFamilies } from './colour.js';

/**
 * What the seller's own details already say, read by fixed rules. It gives every piece a usable
 * profile even with AI switched off, and the model sees the same details, so the two rarely differ.
 */

export interface ProductFacts {
  productType: 'FINE_JEWELLERY' | 'ARTIFICIAL_JEWELLERY' | 'HANDMADE_ART';
  categorySlug: string | null;
  titleEn: string;
  titleUr: string | null;
  descriptionEn: string | null;
  tags: string[];
  metal: 'GOLD' | 'SILVER' | 'PLATINUM' | 'PALLADIUM' | null;
  plating: 'NONE' | 'GOLD' | 'ROSE_GOLD' | 'SILVER' | 'RHODIUM' | 'OTHER' | null;
  baseMaterial: string | null;
  stonesText: string | null;
  gemstones: string[];
  /** Heaviest variant's net weight, in grams. */
  netWeightGrams: number | null;
}

const JEWELLERY_CATEGORIES = new Set<string>(JEWELLERY_CATEGORY_SLUGS);

export function isJewellery(facts: ProductFacts): boolean {
  if (facts.productType !== 'HANDMADE_ART') return true;
  return facts.categorySlug !== null && JEWELLERY_CATEGORIES.has(facts.categorySlug);
}

const CATEGORY_PIECES: Record<string, PieceType[]> = {
  rings: ['RING'],
  necklaces: ['NECKLACE'],
  earrings: ['EARRINGS'],
  'bangles-bracelets': ['BANGLES'],
  'pendants-lockets': ['PENDANT'],
  sets: ['NECKLACE', 'EARRINGS'],
  'nose-pins': ['NOSE_PIN'],
  anklets: ['ANKLET'],
  'tikka-jhoomar': ['MAANG_TIKKA'],
  chains: ['CHAIN'],
};

/** Whole words, English and Urdu, in the title, description and tags. */
function textOf(facts: ProductFacts): string {
  return [facts.titleEn, facts.titleUr ?? '', facts.descriptionEn ?? '', ...facts.tags]
    .join(' \n ')
    .toLowerCase();
}

const has = (text: string, pattern: RegExp) => pattern.test(text);

const STYLE_WORDS: [RegExp, StyleFamily][] = [
  [/\bpolki\b|پولکی/, 'POLKI'],
  [/\bjadau\b|\bjadau\b|جڑاؤ/, 'JADAU'],
  [/\bkundan\b|کندن/, 'KUNDAN'],
  [/\bmeena(kari)?\b|مینا/, 'MEENAKARI'],
  [/\btemple\b/, 'TEMPLE'],
  [/\boxidi[sz]ed\b|\btribal\b|\bafghani\b/, 'OXIDISED_TRIBAL'],
  [/\bpearls?\b|\bmoti\b|موتی/, 'PEARL'],
  [/\bminimal(ist)?\b|\bdainty\b/, 'MINIMAL'],
  [/\bcontemporary\b|\bmodern\b/, 'CONTEMPORARY'],
];

const EARRING_WORDS: [RegExp, EarringType][] = [
  [/\bchand ?bal(i|is|iyan)\b|چاند بالی/, 'CHANDBALI'],
  [/\bjhumk(a|ay|e|i|as)\b|جھمک/, 'JHUMKAY'],
  [/\bstuds?\b|\btops\b/, 'STUDS'],
  [/\bhoops?\b/, 'HOOPS'],
  [/\bbaliyan\b|\bbali\b|بالیاں/, 'BALIYAN'],
  [/\bear ?cuffs?\b/, 'EAR_CUFFS'],
  [/\bdrops?\b|\bdangl(e|ers?)\b/, 'DROPS'],
];

const STONE_COLOURS: [RegExp, ColourFamily][] = [
  [/\bemeralds?\b|\bzamurd\b|\bgreen\b|زمرد/, 'GREEN'],
  [/\brub(y|ies)\b|\bred\b|یاقوت/, 'RED'],
  [/\bmaroon\b/, 'MAROON'],
  [/\bsapphires?\b|\bblue\b|نیلم/, 'BLUE'],
  [/\bturquoise\b|\bferoza\b|فیروزہ/, 'TEAL'],
  [/\bamethysts?\b|\bpurple\b/, 'PURPLE'],
  [/\bpink\b|\bmorganite\b/, 'PINK'],
  [/\bpearls?\b|\bmoti\b|\bdiamonds?\b|\bzircons?\b|\bcz\b|\bwhite\b|موتی|ہیرا/, 'WHITE'],
  [/\bonyx\b|\bblack\b/, 'BLACK'],
  [/\bcitrine\b|\byellow\b/, 'YELLOW'],
];

function metalToneOf(facts: ProductFacts, text: string): MetalTone | null {
  if (has(text, /\boxidi[sz]ed\b/)) return 'OXIDISED';
  if (has(text, /\bantique\b/)) return 'ANTIQUE';
  if (has(text, /\brose gold\b/)) return 'ROSE';
  if (has(text, /\bwhite gold\b/)) return 'WHITE';
  if (facts.metal === 'GOLD') return 'YELLOW';
  if (facts.metal) return 'WHITE';
  if (facts.plating === 'GOLD') return 'YELLOW';
  if (facts.plating === 'ROSE_GOLD') return 'ROSE';
  if (facts.plating === 'SILVER' || facts.plating === 'RHODIUM') return 'WHITE';
  return null;
}

function piecesOf(facts: ProductFacts, text: string): PieceType[] {
  const pieces = new Set<PieceType>(CATEGORY_PIECES[facts.categorySlug ?? ''] ?? []);
  const add = (pattern: RegExp, piece: PieceType) => {
    if (has(text, pattern)) pieces.add(piece);
  };
  add(/\bchoker\b/, 'CHOKER');
  add(/\b(maang )?tikk?a\b|ٹیکا/, 'MAANG_TIKKA');
  add(/\bmatha ?patti\b|ماتھا پٹی/, 'MATHA_PATTI');
  add(/\bjhoomar\b|\bpasa\b|جھومر/, 'JHOOMAR');
  add(/\bnath\b|نتھ/, 'NATH');
  add(/\bhaath ?phool\b|ہاتھ پھول/, 'HAATH_PHOOL');
  add(/\bbracelets?\b/, 'BRACELET');
  add(/\bpayal\b|\banklets?\b|پازیب/, 'ANKLET');
  add(/\bbrooch\b/, 'BROOCH');
  // A haath phool is filed with bangles but is its own piece.
  const bangleWords = /\bbangles?\b|\bkara\b|\bkangan\b|چوڑی|کنگن/;
  if (pieces.has('HAATH_PHOOL')) {
    // Its ring and bracelet are parts of it, not separate pieces.
    pieces.delete('BRACELET');
    if (!has(text, bangleWords)) pieces.delete('BANGLES');
  }
  if (facts.categorySlug === 'bangles-bracelets' && has(text, /\bbracelets?\b/)) {
    if (!has(text, bangleWords)) pieces.delete('BANGLES');
  }
  if (facts.categorySlug === 'tikka-jhoomar' && !has(text, /\btikk?a\b|ٹیکا/)) {
    if (pieces.has('JHOOMAR') || pieces.has('MATHA_PATTI')) pieces.delete('MAANG_TIKKA');
  }
  if (facts.categorySlug === 'nose-pins' && pieces.has('NATH')) pieces.delete('NOSE_PIN');
  return [...pieces];
}

function lengthOf(text: string, pieces: PieceType[]): NecklaceLength | null {
  if (has(text, /\brani ?haar\b|\bsatlada\b|رانی ہار/)) return 'RANI_HAAR';
  if (pieces.includes('CHOKER') || has(text, /\bchoker\b|\bguloband\b|گلوبند/)) return 'CHOKER';
  if (has(text, /\bcollar\b|\bhansli\b|ہنسلی/)) return 'COLLAR';
  if (has(text, /\bmatinee\b|\blong (necklace|haar|mala)\b/)) return 'MATINEE';
  return null;
}

function heavinessOf(text: string, grams: number | null): Heaviness | null {
  if (has(text, /\bbridal\b|\bdulhan\b|دلہن|برائیڈل/)) return 'BRIDAL';
  if (has(text, /\bheavy\b|\bstatement\b/)) return 'HEAVY';
  if (has(text, /\blight ?weight\b|\bdainty\b|\bdelicate\b|\beveryday\b/)) return 'LIGHT';
  if (grams === null) return null;
  if (grams >= 60) return 'HEAVY';
  if (grams <= 8) return 'LIGHT';
  return null;
}

function occasionsOf(text: string, heaviness: Heaviness | null): Occasion[] {
  const out = new Set<Occasion>();
  if (has(text, /\bmehn?di\b|\bmayun\b|مہندی/)) out.add('MEHNDI');
  if (has(text, /\bbarat\b|\bbaraat\b|\bbridal\b|بارات/)) out.add('BARAT');
  if (has(text, /\bwalima\b|ولیمہ/)) out.add('WALIMA');
  if (has(text, /\beid\b|عید/)) out.add('EID');
  if (has(text, /\bpart(y|ies)\b|\bformal\b|\bfestive\b/)) out.add('PARTY');
  if (has(text, /\beveryday\b|\bdaily\b|\boffice\b|\bcasual\b/)) out.add('EVERYDAY');
  if (heaviness === 'BRIDAL') out.add('BARAT');
  return [...out];
}

function firstMatch<T>(text: string, table: [RegExp, T][]): T | null {
  for (const [pattern, value] of table) if (has(text, pattern)) return value;
  return null;
}

/** The profile the details support. Unknown fields stay empty; nothing is guessed. */
export function ruleProfile(facts: ProductFacts): StyleValues {
  const text = textOf(facts);
  // "White gold" and "rose gold" name a metal, not a stone colour.
  const stoneText = [text, facts.stonesText ?? '', ...facts.gemstones]
    .join(' ')
    .toLowerCase()
    .replace(/\b(white|rose|yellow) gold\b/g, ' ');
  const pieceTypes = piecesOf(facts, text);
  const heaviness = heavinessOf(text, facts.netWeightGrams);
  const metalTone = metalToneOf(facts, text);
  let styleFamily = firstMatch(text, STYLE_WORDS);
  if (styleFamily === null && metalTone === 'OXIDISED') styleFamily = 'OXIDISED_TRIBAL';
  const stoneColours: ColourFamily[] = [];
  for (const [pattern, family] of STONE_COLOURS) {
    if (has(stoneText, pattern) && !stoneColours.includes(family)) stoneColours.push(family);
  }
  const wearsEarrings = pieceTypes.includes('EARRINGS');
  const wearsNecklace = pieceTypes.some((p) => p === 'NECKLACE' || p === 'CHOKER');
  return {
    pieceTypes,
    metalTone,
    styleFamily,
    heaviness,
    necklaceLength: wearsNecklace ? lengthOf(text, pieceTypes) : null,
    earringType: wearsEarrings ? firstMatch(text, EARRING_WORDS) : null,
    occasions: occasionsOf(text, heaviness),
    stoneColours: stoneColours.slice(0, 4),
  };
}

/** Below this the model's answer is left out and the field stays as the rules had it. */
export const MIN_CONFIDENCE = 0.6;

const EMPTY: StyleValues = {
  pieceTypes: [],
  metalTone: null,
  styleFamily: null,
  heaviness: null,
  necklaceLength: null,
  earringType: null,
  occasions: [],
  stoneColours: [],
};

const isEmpty = (v: unknown) => v === null || (Array.isArray(v) && v.length === 0);

export interface MergeInput {
  current: StyleValues | null;
  sellerFields: StyleField[];
  rules: StyleValues;
  draft: StyleDraft | null;
  measured: MeasuredColour[];
}

export interface Merged {
  values: StyleValues;
  sources: Partial<Record<StyleField, StyleSource>>;
  confidence: Partial<Record<StyleField, number>>;
}

/**
 * One profile from every source. The seller's fields always win and are never touched. Then a
 * confident AI answer, then the rules. Stone colours prefer what was measured in the photos; a
 * metal tone read from pixels is a last resort.
 */
export function mergeProfile(input: MergeInput): Merged {
  const values: StyleValues = { ...EMPTY };
  const sources: Merged['sources'] = {};
  const confidence: Merged['confidence'] = {};
  const set = <K extends StyleField>(field: K, value: StyleValues[K], source: StyleSource) => {
    values[field] = value;
    if (!isEmpty(value)) sources[field] = source;
  };
  const measuredStones = stoneFamilies(input.measured);

  for (const field of Object.keys(EMPTY) as StyleField[]) {
    if (input.sellerFields.includes(field)) {
      // The seller's choice, even an empty one ("no stones"), is theirs.
      values[field] = (input.current ?? EMPTY)[field] as never;
      sources[field] = 'SELLER';
      continue;
    }
    const ai = input.draft?.[field];
    if (ai) confidence[field] = Math.round(Math.min(1, Math.max(0, ai.confidence)) * 100) / 100;
    const aiUsable = ai !== undefined && ai.confidence >= MIN_CONFIDENCE && !isEmpty(ai.value);
    if (field === 'stoneColours' && measuredStones.length > 0) {
      set(field, measuredStones, 'MEASURED');
    } else if (aiUsable) {
      set(field, ai.value, 'AI');
    } else if (!isEmpty(input.rules[field])) {
      set(field, input.rules[field], 'RULES');
    } else if (field === 'metalTone') {
      const tone = measuredMetalTone(input.measured);
      if (tone) set(field, tone, 'MEASURED');
    }
  }
  // Lengths and earring types only make sense for those pieces.
  if (!values.pieceTypes.some((p) => p === 'NECKLACE' || p === 'CHOKER')) {
    if (!input.sellerFields.includes('necklaceLength')) {
      values.necklaceLength = null;
      delete sources.necklaceLength;
    }
  }
  if (!values.pieceTypes.includes('EARRINGS') && !input.sellerFields.includes('earringType')) {
    values.earringType = null;
    delete sources.earringType;
  }
  return { values, sources, confidence };
}
