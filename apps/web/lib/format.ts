/**
 * Numbers use Western digits in both languages, as agreed in the plan. Dates are shown in Pakistan
 * time so that the server and the browser always render the same text.
 */
const intlLocale = (locale: string) => (locale === 'ur' ? 'ur-PK-u-nu-latn' : 'en-PK');

export function formatMoney(amount: number, locale: string): string {
  return new Intl.NumberFormat(intlLocale(locale), {
    style: 'currency',
    currency: 'PKR',
    numberingSystem: 'latn',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatNumber(value: number, locale: string): string {
  return new Intl.NumberFormat(intlLocale(locale), { numberingSystem: 'latn' }).format(value);
}

export function formatDate(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    dateStyle: 'medium',
    timeZone: 'Asia/Karachi',
  }).format(date);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days since a moment, for "waiting for 3 days". Computed per request on the server. */
export function daysSince(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / DAY_MS));
}
