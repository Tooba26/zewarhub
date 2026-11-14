import type { Granularity } from '@zewarhub/contracts';

const intlLocale = (locale: string) => (locale === 'ur' ? 'ur-PK-u-nu-latn' : 'en-PK');

/** Amounts arrive in paisa; reports show whole rupees. */
export const rupees = (minor: number) => Math.round(minor / 100);

/** Short money for axes and tight spaces: Rs 12K, Rs 1.2M. */
export function compactMoney(minor: number, locale: string): string {
  return new Intl.NumberFormat(intlLocale(locale), {
    style: 'currency',
    currency: 'PKR',
    notation: 'compact',
    maximumFractionDigits: 1,
    numberingSystem: 'latn',
  }).format(rupees(minor));
}

const UTC_DAY = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** A report day ("2026-03-05") in words. Report days are already the store's own dates. */
export function formatDay(iso: string, locale: string, style: 'short' | 'long' = 'long'): string {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    ...(style === 'long' ? { year: 'numeric' } : {}),
  }).format(UTC_DAY(iso));
}

/** The label for one chart bucket: a day, the week starting on it, or a month. */
export function bucketLabel(start: string, granularity: Granularity, locale: string): string {
  if (granularity === 'month') {
    return new Intl.DateTimeFormat(intlLocale(locale), {
      timeZone: 'UTC',
      month: 'short',
      year: '2-digit',
    }).format(UTC_DAY(start));
  }
  return formatDay(start, locale, 'short');
}

export type Trend =
  | { kind: 'new' }
  | { kind: 'flat' }
  | { kind: 'up'; percent: number }
  | { kind: 'down'; percent: number };

/** Change against the previous period of the same length. */
export function trend(current: number, previous: number): Trend {
  if (previous === 0) return { kind: current === 0 ? 'flat' : 'new' };
  const percent = ((current - previous) / Math.abs(previous)) * 100;
  if (Math.abs(percent) < 0.05) return { kind: 'flat' };
  return { kind: percent > 0 ? 'up' : 'down', percent: Math.abs(percent) };
}

/** Rounds up to a clean axis top: 1, 2 or 5 times a power of ten. */
export function niceTop(max: number): number {
  if (max <= 0) return 0;
  const power = 10 ** Math.floor(Math.log10(max));
  const multiple = [1, 2, 5, 10].find((candidate) => candidate * power >= max) ?? 10;
  return multiple * power;
}
