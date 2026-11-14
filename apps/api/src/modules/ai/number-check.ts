/**
 * Checks that every number in the assistant's words came from a tool result (plan section 8). A
 * number may be rounded and may carry a unit, as people write them: "Rs 1.2M", "12 lakh",
 * "3.5 کروڑ" or "+12.5%". Small counting words ("the top 3") are allowed, as are the parts of any
 * date the tools or the question mentioned.
 */

/** Integers up to this are allowed anywhere: ranks, "three products", "7 days". */
export const FREE_INTEGER_MAX = 10;

const UNITS: [RegExp, number][] = [
  [/^\s*(?:k|thousand|ہزار)\b/iu, 1e3],
  [/^\s*(?:lakh|lac|lakhs|لاکھ)/iu, 1e5],
  [/^\s*(?:m|mn|million|ملین)\b/iu, 1e6],
  [/^\s*(?:crore|cr|crores|کروڑ)/iu, 1e7],
  [/^\s*(?:b|bn|billion|ارب)\b/iu, 1e9],
];

const ARABIC_INDIC = /[٠-٩۰-۹]/g;
const toWestern = (text: string) =>
  text.replace(ARABIC_INDIC, (d) => {
    const code = d.charCodeAt(0);
    return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
  });

export interface FoundNumber {
  /** As written, for the trace. */
  text: string;
  value: number;
  /** Digits after the point, which sets how much rounding is allowed. */
  decimals: number;
  multiplier: number;
}

export function numbersIn(input: string): FoundNumber[] {
  const text = toWestern(input);
  const found: FoundNumber[] = [];
  // Dates written as 2026-03-01 are not figures.
  const withoutIsoDates = text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (m) => ' '.repeat(m.length));
  const pattern = /\d[\d,]*(?:\.\d+)?/g;
  for (let match = pattern.exec(withoutIsoDates); match; match = pattern.exec(withoutIsoDates)) {
    // A comma after a number is punctuation; commas inside it group digits (1,250,000 or 12,50,000).
    const raw = match[0].replace(/,+$/, '').replace(/,(?=\d{2,3}\b)/g, '');
    if (!/^\d+(?:\.\d+)?$/.test(raw)) continue;
    const after = withoutIsoDates.slice(
      match.index + match[0].length,
      match.index + match[0].length + 12,
    );
    const unit = UNITS.find(([re]) => re.test(after));
    found.push({
      text: match[0] + (unit ? (unit[0].exec(after)?.[0] ?? '') : ''),
      value: Number(raw),
      decimals: raw.includes('.') ? (raw.split('.')[1]?.length ?? 0) : 0,
      multiplier: unit?.[1] ?? 1,
    });
  }
  return found;
}

/** Every number in a JSON value, including the parts of dates inside strings. */
export function numbersOf(value: unknown, into: Set<number> = new Set()): Set<number> {
  if (typeof value === 'number' && Number.isFinite(value)) {
    into.add(Math.abs(value));
  } else if (typeof value === 'string') {
    for (const part of toWestern(value).match(/\d+(?:\.\d+)?/g) ?? []) into.add(Number(part));
  } else if (Array.isArray(value)) {
    for (const item of value) numbersOf(item, into);
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) numbersOf(item, into);
  }
  return into;
}

/** True when `allowed`, shown in the same unit and rounded as written, reads as `n`. */
function matches(n: FoundNumber, allowed: number): boolean {
  const scaled = allowed / n.multiplier;
  const step = 10 ** -n.decimals;
  // Half a step either way, with a little room for floating-point error.
  return Math.abs(scaled - n.value) <= step / 2 + 1e-9;
}

export interface CheckResult {
  ok: boolean;
  unmatched: string[];
}

/**
 * `facts` are the parsed tool results; `context` holds other text the reply may quote, such as
 * the question itself.
 */
export function checkNumbers(reply: string, facts: unknown[], context: string[] = []): CheckResult {
  const allowed = numbersOf(facts);
  for (const text of context) for (const n of numbersIn(text)) allowed.add(n.value * n.multiplier);
  const unmatched: string[] = [];
  for (const n of numbersIn(reply)) {
    const isFreeInteger = n.multiplier === 1 && n.decimals === 0 && n.value <= FREE_INTEGER_MAX;
    if (isFreeInteger) continue;
    let ok = false;
    for (const a of allowed) {
      if (matches(n, a)) {
        ok = true;
        break;
      }
    }
    if (!ok) unmatched.push(n.text.trim());
  }
  return { ok: unmatched.length === 0, unmatched };
}
