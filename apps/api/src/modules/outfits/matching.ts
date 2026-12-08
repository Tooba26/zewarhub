import {
  DEFAULT_SLOTS,
  slotsOf,
  type ColourFamily,
  type ColourRole,
  type DressType,
  type EarringType,
  type Heaviness,
  type MatchReason,
  type MeasuredColour,
  type MetalTone,
  type MetallicWork,
  type NecklaceLength,
  type Occasion,
  type OutfitProfile,
  type PieceSlot,
  type PieceType,
  type StoredMatch,
  type StoredPiece,
  type StyleFamily,
} from '@zewarhub/contracts';
import { deltaE2000, familyLab, hexToLab, hueChroma, type Lab } from '../style/colour.js';
import { sameColour } from './outfit-rules.js';

/**
 * Scores jewellery against a confirmed outfit. Every rule is a small function with a fixed answer,
 * so a match can be explained and tested, and the engine can only ever return pieces it was given.
 */

export interface Candidate {
  productId: string;
  storeId: string;
  pieceTypes: PieceType[];
  metalTone: MetalTone | null;
  styleFamily: StyleFamily | null;
  heaviness: Heaviness | null;
  necklaceLength: NecklaceLength | null;
  earringType: EarringType | null;
  occasions: Occasion[];
  stoneColours: ColourFamily[];
  /** Colours measured from the piece's photos. */
  measuredColours: MeasuredColour[];
  /** The lowest price among options in stock, in paisa. */
  priceMinor: number;
}

export interface Scored {
  candidate: Candidate;
  slots: PieceSlot[];
  score: number;
  parts: { colour: number; metal: number; balance: number; occasion: number };
  reasons: MatchReason[];
}

export const WEIGHTS = { colour: 0.35, metal: 0.25, balance: 0.2, occasion: 0.2 } as const;

/** Colours closer than this read as the same colour on a person. */
const ECHO_DE = 14;
const NEUTRALS: ColourFamily[] = ['WHITE', 'BLACK', 'GREY', 'SILVER'];
const METALLIC: ColourFamily[] = ['GOLD', 'SILVER', 'GREY'];

interface Stone {
  lab: Lab;
  family: ColourFamily;
}

/** The piece's stones and enamel: measured where there are photos, otherwise from the names. */
export function stonesOf(c: Candidate): Stone[] {
  const measured = c.measuredColours
    .filter((m) => !m.metallic && m.share >= 0.04)
    .map((m) => ({ lab: m.lab, family: m.family }));
  if (measured.length > 0) return measured.slice(0, 4);
  return c.stoneColours.map((family) => ({ lab: familyLab(family), family }));
}

const ECHO: [ColourRole, number, MatchReason['code']][] = [
  ['accent', 1, 'ECHO_ACCENT'],
  ['embroidery', 0.95, 'ECHO_EMBROIDERY'],
  ['dupatta', 0.9, 'ECHO_DUPATTA'],
  ['base', 0.75, 'ECHO_BASE'],
];

const hueGap = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/**
 * Colour harmony: a stone that picks up a colour already in the dress, a classic contrast across
 * the colour wheel, or a neutral (pearls, diamonds, plain metal) that goes with anything.
 */
export function colourScore(
  profile: OutfitProfile,
  c: Candidate,
): { score: number; reason: MatchReason | null } {
  const dress = ECHO.flatMap(([role, value, code]) => {
    const colour = profile.colours[role];
    // Metallic embroidery is matched by the metal rule, not by stones.
    if (!colour || (role === 'embroidery' && METALLIC.includes(colour.family))) return [];
    return [{ value, code, family: colour.family, lab: hexToLab(colour.hex) }];
  });
  if (dress.length === 0) return { score: 0.5, reason: null };
  const stones = stonesOf(c);
  if (stones.length === 0) return { score: 0.6, reason: { code: 'NEUTRAL' } };

  let best: { score: number; reason: MatchReason | null } = { score: 0.3, reason: null };
  const offer = (score: number, reason: MatchReason | null) => {
    if (score > best.score) best = { score, reason };
  };
  const base = profile.colours.base;
  const baseHue = base ? hueChroma(hexToLab(base.hex)) : null;
  for (const stone of stones) {
    for (const d of dress) {
      if (NEUTRALS.includes(stone.family) && NEUTRALS.includes(d.family)) continue;
      if (deltaE2000(stone.lab, d.lab) <= ECHO_DE || sameColour(stone.family, d.family)) {
        offer(d.value, { code: d.code, colour: stone.family });
      }
    }
    if (NEUTRALS.includes(stone.family)) {
      offer(0.65, { code: 'NEUTRAL', colour: stone.family });
      continue;
    }
    const hue = hueChroma(stone.lab);
    if (baseHue && baseHue.chroma >= 20 && hue.chroma >= 20) {
      const gap = hueGap(hue.hue, baseHue.hue);
      // Lab hue angles put the classic pairs (maroon and green, blue and orange) 115 to 160 apart.
      if (gap >= 110) offer(0.8, { code: 'CONTRAST', colour: stone.family });
      else if (gap <= 40) offer(0.55, null);
    }
  }
  return best;
}

const METAL: Record<Exclude<MetallicWork, 'NONE'>, Record<MetalTone, number>> = {
  GOLD: { YELLOW: 1, ANTIQUE: 1, MIXED: 0.7, ROSE: 0.6, WHITE: 0.2, OXIDISED: 0.2 },
  SILVER: { WHITE: 1, OXIDISED: 0.9, MIXED: 0.7, ROSE: 0.4, YELLOW: 0.2, ANTIQUE: 0.2 },
  COPPER: { ROSE: 1, ANTIQUE: 0.9, YELLOW: 0.7, MIXED: 0.7, WHITE: 0.3, OXIDISED: 0.3 },
};

/** Which metal tones flatter an undertone the customer chose. Neutral suits them all. */
const UNDERTONE_TONES = {
  WARM: ['YELLOW', 'ROSE', 'ANTIQUE'],
  COOL: ['WHITE', 'OXIDISED'],
} as const satisfies Record<string, readonly MetalTone[]>;

/** 1 when the tone flatters the chosen undertone, -1 when it is the other kind, 0 otherwise. */
function undertoneFit(profile: OutfitProfile, tone: MetalTone): -1 | 0 | 1 {
  const chosen = profile.undertone;
  if (!chosen || chosen === 'NEUTRAL' || tone === 'MIXED') return 0;
  const fits = (UNDERTONE_TONES[chosen] as readonly MetalTone[]).includes(tone);
  return fits ? 1 : -1;
}

/**
 * Metal tone against the dress's metallic work: gold zari with yellow or antique gold, and so on.
 * An undertone the customer chose nudges the score, and decides it when the dress has no
 * metallic work to go by.
 */
export function metalScore(
  profile: OutfitProfile,
  c: Candidate,
): { score: number; reason: MatchReason | null } {
  const work = profile.metallicWork;
  if (c.metalTone === null) return { score: 0.6, reason: null };
  const fit = undertoneFit(profile, c.metalTone);
  const undertone: MatchReason | null =
    fit === 1 && (profile.undertone === 'WARM' || profile.undertone === 'COOL')
      ? { code: `UNDERTONE_${profile.undertone}` }
      : null;
  if (work === null || work === 'NONE') {
    return { score: fit === 1 ? 0.9 : fit === -1 ? 0.4 : 0.6, reason: undertone };
  }
  let score = METAL[work][c.metalTone];
  // Gold zari and gold-foil settings are made for each other.
  const foil = c.styleFamily === 'KUNDAN' || c.styleFamily === 'POLKI' || c.styleFamily === 'JADAU';
  if (work === 'GOLD' && foil) score = Math.min(1, score + 0.1);
  const code = `METAL_${work}_WORK` as const;
  const reason = score >= 0.9 ? { code } : undertone;
  return { score: Math.max(0, Math.min(1, score + fit * 0.1)), reason };
}

const WEDDING: Occasion[] = ['MEHNDI', 'BARAT', 'WALIMA'];

function weightScore(profile: OutfitProfile, heaviness: Heaviness | null) {
  if (heaviness === null) return { score: 0.7, reason: null };
  const { workDensity: work, occasion } = profile;
  const table = (t: Record<Heaviness, number>) => t[heaviness];
  if (occasion === 'EVERYDAY') {
    return { score: table({ LIGHT: 1, MEDIUM: 0.8, HEAVY: 0.4, BRIDAL: 0.1 }), reason: null };
  }
  if (work === 'HEAVY') {
    // A wedding dress carries heavy jewellery; elsewhere heavy work wants quieter pieces.
    if (occasion && WEDDING.includes(occasion)) {
      const bridal = occasion === 'BARAT' ? 1 : 0.8;
      return { score: table({ LIGHT: 0.5, MEDIUM: 0.8, HEAVY: 1, BRIDAL: bridal }), reason: null };
    }
    const score = table({ LIGHT: 0.85, MEDIUM: 1, HEAVY: 0.65, BRIDAL: 0.45 });
    return { score, reason: score >= 0.85 ? ({ code: 'BALANCE_QUIET' } as MatchReason) : null };
  }
  if (work === 'LIGHT' || work === 'NONE') {
    const score = table({ LIGHT: 0.7, MEDIUM: 0.9, HEAVY: 1, BRIDAL: 0.5 });
    return { score, reason: score >= 1 ? ({ code: 'BALANCE_STATEMENT' } as MatchReason) : null };
  }
  const wedding = occasion !== null && WEDDING.includes(occasion);
  return {
    score: table({ LIGHT: 0.8, MEDIUM: 1, HEAVY: 0.85, BRIDAL: wedding ? 0.9 : 0.6 }),
    reason: null,
  };
}

const SHORT: NecklaceLength[] = ['CHOKER', 'COLLAR'];
const LONG: NecklaceLength[] = ['MATINEE', 'RANI_HAAR'];

function neckScore(profile: OutfitProfile, c: Candidate, slots: PieceSlot[]) {
  const neck = profile.neckline;
  if (neck === null) return { score: 0.7, reason: null };
  const onNeck = slots.includes('NECK');
  const length = c.necklaceLength ?? (c.pieceTypes.includes('CHOKER') ? 'CHOKER' : null);
  const hit = (code: MatchReason['code']) => ({ score: 1, reason: { code } as MatchReason });
  const plain = (score: number) => ({ score, reason: null });
  if (neck === 'HIGH') {
    if (!onNeck) return hit('NECK_HIGH');
    // Heavy work at a closed neck leaves no room for a necklace; a long one can sit over lighter cloth.
    if (profile.workDensity === 'HEAVY' || profile.workDensity === 'MEDIUM') return plain(0.15);
    return plain(length && LONG.includes(length) ? 0.9 : 0.4);
  }
  if (neck === 'V') {
    if (!onNeck) return plain(0.8);
    if (c.pieceTypes.includes('PENDANT') || length === 'PRINCESS' || length === 'MATINEE') {
      return hit('NECK_V');
    }
    return plain(length && SHORT.includes(length) ? 0.6 : 0.75);
  }
  if (neck === 'BOAT') {
    if (!onNeck) return plain(slots.includes('EARS') ? 0.95 : 0.85);
    if (length && SHORT.includes(length)) return hit('NECK_BOAT');
    return plain(length && LONG.includes(length) ? 0.75 : 0.55);
  }
  if (!onNeck) return plain(0.8);
  if (length && (SHORT.includes(length) || length === 'PRINCESS')) return hit('NECK_OPEN');
  return plain(0.8);
}

/** The neckline and the weight of the work decide where jewellery goes and how much of it. */
export function balanceScore(
  profile: OutfitProfile,
  c: Candidate,
  slots: PieceSlot[],
): { score: number; reason: MatchReason | null } {
  const neck = neckScore(profile, c, slots);
  const weight = weightScore(profile, c.heaviness);
  return { score: 0.6 * neck.score + 0.4 * weight.score, reason: neck.reason ?? weight.reason };
}

const STYLES: Record<DressType, StyleFamily[]> = {
  LEHENGA_CHOLI: ['KUNDAN', 'POLKI', 'JADAU'],
  SHARARA: ['KUNDAN', 'POLKI', 'JADAU'],
  GHARARA: ['KUNDAN', 'POLKI', 'JADAU'],
  ANARKALI: ['KUNDAN', 'POLKI', 'MEENAKARI', 'PEARL', 'JADAU'],
  SAREE: ['TEMPLE', 'KUNDAN', 'POLKI', 'PEARL'],
  SHALWAR_KAMEEZ: ['MEENAKARI', 'PEARL', 'OXIDISED_TRIBAL', 'KUNDAN', 'MINIMAL'],
  KURTA: ['MEENAKARI', 'PEARL', 'OXIDISED_TRIBAL', 'MINIMAL'],
  MAXI_GOWN: ['CONTEMPORARY', 'MINIMAL', 'PEARL'],
  WESTERN: ['CONTEMPORARY', 'MINIMAL', 'PEARL'],
  ABAYA: ['MINIMAL', 'PEARL', 'CONTEMPORARY'],
};

/** Where it will be worn, and whether the piece's tradition suits the kind of dress. */
export function occasionScore(
  profile: OutfitProfile,
  c: Candidate,
): { score: number; reasons: MatchReason[] } {
  const reasons: MatchReason[] = [];
  let occasion = 0.5;
  if (profile.occasion !== null && c.occasions.length > 0) {
    occasion = c.occasions.includes(profile.occasion) ? 1 : 0.2;
    if (occasion === 1) reasons.push({ code: 'OCCASION' });
  }
  let style = 0.6;
  if (profile.dressType !== null && c.styleFamily !== null) {
    style = STYLES[profile.dressType].includes(c.styleFamily) ? 1 : 0.4;
    if (style === 1) reasons.push({ code: 'STYLE' });
  }
  return { score: 0.7 * occasion + 0.3 * style, reasons };
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

export function scoreCandidate(profile: OutfitProfile, candidate: Candidate): Scored {
  const slots = slotsOf(candidate.pieceTypes);
  const colour = colourScore(profile, candidate);
  const metal = metalScore(profile, candidate);
  const balance = balanceScore(profile, candidate, slots);
  const occasion = occasionScore(profile, candidate);
  const reasons = [colour.reason, metal.reason, balance.reason, ...occasion.reasons].filter(
    (r): r is MatchReason => r !== null,
  );
  return {
    candidate,
    slots,
    score: round3(
      WEIGHTS.colour * colour.score +
        WEIGHTS.metal * metal.score +
        WEIGHTS.balance * balance.score +
        WEIGHTS.occasion * occasion.score,
    ),
    parts: {
      colour: round3(colour.score),
      metal: round3(metal.score),
      balance: round3(balance.score),
      occasion: round3(occasion.score),
    },
    reasons: reasons.slice(0, 3),
  };
}

/** Best first. Equal scores fall back to the ID, so the same outfit always gets the same order. */
export function rank(profile: OutfitProfile, candidates: Candidate[]): Scored[] {
  return candidates
    .map((c) => scoreCandidate(profile, c))
    .sort((x, y) => y.score - x.score || (x.candidate.productId < y.candidate.productId ? -1 : 1));
}

export const TOP = 10;
export const PER_STORE_IN_TOP = 2;

/**
 * No more than two pieces from one store in the top ten, so a store with a large catalogue cannot
 * crowd out the rest. Pieces moved down keep their order after the tenth place.
 */
export function diversify(ranked: Scored[]): Scored[] {
  const top: Scored[] = [];
  const held: Scored[] = [];
  const perStore = new Map<string, number>();
  let i = 0;
  for (; i < ranked.length && top.length < TOP; i++) {
    const item = ranked[i] as Scored;
    const n = perStore.get(item.candidate.storeId) ?? 0;
    if (n >= PER_STORE_IN_TOP) {
      held.push(item);
      continue;
    }
    perStore.set(item.candidate.storeId, n + 1);
    top.push(item);
  }
  return [...top, ...[...held, ...ranked.slice(i)].sort((x, y) => y.score - x.score)];
}

/** The places to fill. A closed neck under heavy work takes no necklace. */
export function wantedSlots(profile: OutfitProfile, asked: PieceSlot[]): PieceSlot[] {
  const slots = asked.length > 0 ? asked : [...DEFAULT_SLOTS];
  const closed =
    profile.neckline === 'HIGH' &&
    (profile.workDensity === 'HEAVY' || profile.workDensity === 'MEDIUM');
  // Asking for a necklace alone is still answered, with the best there is.
  return closed && slots.length > 1 ? slots.filter((s) => s !== 'NECK') : slots;
}

const tonesAgree = (a: MetalTone | null, b: MetalTone | null) =>
  a === null || b === null || a === b || a === 'MIXED' || b === 'MIXED';

export const MAX_LOOKS = 3;
export const MAX_SINGLES = 12;

const stored = (s: Scored): StoredPiece => ({
  storeId: s.candidate.storeId,
  productId: s.candidate.productId,
  slots: s.slots,
  reasons: s.reasons,
  text: null,
});

/**
 * Complete looks by rule: start from the best pieces, then fill each remaining place with the best
 * piece whose metal agrees and which does not sit where another already does. A set that covers
 * several places is a look by itself.
 */
export function assembleLooks(ranked: Scored[], wanted: PieceSlot[]): Scored[][] {
  const pool = ranked.filter((s) => s.slots.some((slot) => wanted.includes(slot)));
  const looks: Scored[][] = [];
  const used = new Set<string>();
  for (const anchor of pool) {
    if (looks.length >= MAX_LOOKS) break;
    if (used.has(anchor.candidate.productId)) continue;
    const look = [anchor];
    const filled = new Set(anchor.slots);
    for (const slot of wanted) {
      if (filled.has(slot)) continue;
      const fits = (s: Scored, fresh: boolean) =>
        s.slots.includes(slot) &&
        !s.slots.some((x) => filled.has(x)) &&
        !look.includes(s) &&
        (!fresh || !used.has(s.candidate.productId)) &&
        tonesAgree(anchor.candidate.metalTone, s.candidate.metalTone);
      // A piece no earlier look used comes first, so looks differ from each other.
      const next = pool.find((s) => fits(s, true)) ?? pool.find((s) => fits(s, false));
      if (!next) continue;
      look.push(next);
      for (const x of next.slots) filled.add(x);
    }
    const covered = wanted.filter((slot) => filled.has(slot)).length;
    if (covered < Math.min(2, wanted.length)) continue;
    for (const s of look) used.add(s.candidate.productId);
    looks.push(look);
  }
  return looks;
}

/** The whole match by rule alone: looks, then the best single pieces. */
export function ruleMatch(
  profile: OutfitProfile,
  candidates: Candidate[],
  asked: PieceSlot[],
): { ranked: Scored[]; match: StoredMatch } {
  const wanted = wantedSlots(profile, asked);
  const ranked = diversify(
    rank(profile, candidates).filter((s) => s.slots.some((slot) => wanted.includes(slot))),
  );
  return {
    ranked,
    match: {
      looks: assembleLooks(ranked, wanted).map((look) => ({
        text: null,
        pieces: look.map(stored),
      })),
      singles: ranked.slice(0, MAX_SINGLES).map(stored),
    },
  };
}
