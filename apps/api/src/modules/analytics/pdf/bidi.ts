/**
 * Enough of the Unicode bidirectional algorithm (UAX #9) for report text: Urdu words, numbers and
 * Latin text on one line. PDF text is placed left to right, so a line is split into runs at their
 * embedding levels and the runs are put in visual order here. Inside a right-to-left run the font
 * shaper (fontkit) joins the letters and reverses them; left-to-right runs keep their order.
 *
 * Implemented: strong types, numbers with their separators and signs (W4, W5, W7), neutrals
 * (N1, N2, with numbers counting as right-to-left) and reordering (L2). Not implemented, because
 * reports never need them: explicit embeddings, mirrored brackets and wrapped paragraphs. Explicit
 * direction marks are dropped.
 */

export type Direction = 'ltr' | 'rtl';

export interface Run {
  /** In logical order. A right-to-left run is reversed by the shaper when drawn. */
  text: string;
  rtl: boolean;
  /** Needs the Arabic-script font: Urdu letters, Arabic-Indic digits or Arabic punctuation. */
  arabicFont: boolean;
}

// Arabic-script letters and marks, without the Arabic-Indic digits and the percent sign.
const ARABIC_LETTER =
  /[\u0600-\u065F\u066D-\u066F\u0671-\u06EF\u06FA-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const DIGIT = /[0-9\u0660-\u0669\u06F0-\u06F9]/;
const NUMBER_SEPARATOR = /[,.:/\u060C\u066B\u066C]/;
const NUMBER_AFFIX = /[%\u066A+\-\u2212#$\u20A8\u00B0]/;
const NEEDS_ARABIC_FONT = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const STRONG_LATIN = /\p{L}/u;
const CONTROLS = /[\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069]/g;

/** R: right to left; L: left to right; EN: number; N: neutral. */
type Kind = 'R' | 'L' | 'EN' | 'N';

function kindOf(ch: string): Kind {
  if (ARABIC_LETTER.test(ch)) return 'R';
  if (DIGIT.test(ch)) return 'EN';
  if (STRONG_LATIN.test(ch)) return 'L';
  return 'N';
}

function resolve(chars: string[], base: Direction): Kind[] {
  const kinds = chars.map(kindOf);
  const n = kinds.length;

  // W4: one separator between two digits belongs to the number ("1,250", "12:30").
  for (let i = 1; i < n - 1; i += 1) {
    if (
      kinds[i] === 'N' &&
      kinds[i - 1] === 'EN' &&
      kinds[i + 1] === 'EN' &&
      NUMBER_SEPARATOR.test(chars[i] ?? '')
    ) {
      kinds[i] = 'EN';
    }
  }
  // W5: signs and units next to a number belong to it ("+12.5%", "−3").
  for (let i = 0; i < n; i += 1) {
    if (kinds[i] !== 'N' || !NUMBER_AFFIX.test(chars[i] ?? '')) continue;
    let j = i;
    while (j < n && kinds[j] === 'N' && NUMBER_AFFIX.test(chars[j] ?? '')) j += 1;
    const touches = (i > 0 && kinds[i - 1] === 'EN') || (j < n && kinds[j] === 'EN');
    if (touches) for (let k = i; k < j; k += 1) kinds[k] = 'EN';
    i = j - 1;
  }
  // W7: a number after Latin text (or at the start of a left-to-right line) reads as Latin.
  let lastStrong: Kind = base === 'rtl' ? 'R' : 'L';
  for (let i = 0; i < n; i += 1) {
    const kind = kinds[i];
    if (kind === 'R' || kind === 'L') lastStrong = kind;
    else if (kind === 'EN' && lastStrong === 'L') kinds[i] = 'L';
  }
  // N1, N2: neutrals between text of one direction take it (numbers count as right to left);
  // otherwise they take the line's direction.
  const baseKind: Kind = base === 'rtl' ? 'R' : 'L';
  const direction = (k: Kind | undefined): Kind => (k === 'EN' || k === 'R' ? 'R' : 'L');
  for (let i = 0; i < n;) {
    if (kinds[i] !== 'N') {
      i += 1;
      continue;
    }
    let end = i;
    while (end < n && kinds[end] === 'N') end += 1;
    const before = i > 0 ? direction(kinds[i - 1]) : baseKind;
    const after = end < n ? direction(kinds[end]) : baseKind;
    const resolved = before === after ? before : baseKind;
    for (let k = i; k < end; k += 1) kinds[k] = resolved;
    i = end;
  }
  return kinds;
}

/** I1, I2: embedding levels. Even levels run left to right, odd ones right to left. */
function levelOf(kind: Kind, base: Direction): number {
  if (base === 'rtl') return kind === 'R' ? 1 : 2;
  return kind === 'R' ? 1 : kind === 'EN' ? 2 : 0;
}

/** Splits one line into runs, in the order they should be drawn from left to right. */
export function visualRuns(input: string, base: Direction): Run[] {
  const chars = Array.from(input.replace(CONTROLS, ''));
  if (chars.length === 0) return [];
  const levels = resolve(chars, base).map((k) => levelOf(k, base));

  const runs: (Run & { level: number })[] = [];
  let start = 0;
  for (let i = 1; i <= chars.length; i += 1) {
    if (i < chars.length && levels[i] === levels[start]) continue;
    const text = chars.slice(start, i).join('');
    const level = levels[start] ?? 0;
    runs.push({ text, level, rtl: level % 2 === 1, arabicFont: NEEDS_ARABIC_FONT.test(text) });
    start = i;
  }

  // L2: from the highest level down to the lowest odd one, reverse every stretch of runs at that
  // level or above. The characters inside a run are reversed later, by the shaper.
  const highest = Math.max(...runs.map((r) => r.level));
  for (let level = highest; level >= 1; level -= 1) {
    for (let i = 0; i < runs.length;) {
      if ((runs[i]?.level ?? 0) < level) {
        i += 1;
        continue;
      }
      let end = i;
      while (end < runs.length && (runs[end]?.level ?? 0) >= level) end += 1;
      const stretch = runs.slice(i, end).reverse();
      runs.splice(i, stretch.length, ...stretch);
      i = end;
    }
  }
  return runs.map(({ text, rtl, arabicFont }) => ({ text, rtl, arabicFont }));
}

/**
 * The pieces of a run as they are drawn from the left: words and the gaps between them. Each word
 * is shaped on its own, so the gaps are exact in every PDF viewer, and a right-to-left run gets its
 * words in reverse order. A right-to-left run with no Urdu letters (punctuation or Arabic-Indic
 * digits) is not reversed by the shaper, so it is reversed here.
 */
export function runPieces(run: Run): ({ word: string } | { spaces: number })[] {
  const tokens = run.text.split(/( +)/).filter((t) => t.length > 0);
  const shaperReverses = ARABIC_LETTER.test(run.text);
  const ordered = run.rtl ? tokens.reverse() : tokens;
  return ordered.map((token) => {
    if (token.startsWith(' ')) return { spaces: token.length };
    if (run.rtl && !shaperReverses) return { word: Array.from(token).reverse().join('') };
    // The shaper reverses Arabic-Indic digits too, so a left-to-right run of them is pre-reversed.
    if (!run.rtl && NEEDS_ARABIC_FONT.test(token) && /[\u0660-\u0669\u06F0-\u06F9]/.test(token)) {
      return { word: Array.from(token).reverse().join('') };
    }
    return { word: token };
  });
}

/**
 * The standard PDF fonts cover Windows-1252. Anything else in a Latin run (an emoji in a
 * product title, or a control character) is shown as "?" rather than as a wrong character.
 */
export const winAnsi = (text: string) =>
  text.replace(/[^\u0020-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u20AC]/gu, '?');

export const needsArabicFont = (text: string) => NEEDS_ARABIC_FONT.test(text);

/** The direction of the first letter, or `fallback` when there is none (rule P2, P3). */
export function directionOf(text: string, fallback: Direction): Direction {
  for (const ch of text) {
    if (ARABIC_LETTER.test(ch)) return 'rtl';
    if (STRONG_LATIN.test(ch)) return 'ltr';
  }
  return fallback;
}
