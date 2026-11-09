/**
 * Comparable forms of identifiers, so that trivial differences (case, spaces, "www.", a leading
 * zero instead of +92) do not hide a match.
 */

/** Second-level registries where the registrable name has three labels, such as noor.com.pk. */
const SECOND_LEVEL = new Set([
  'com.pk',
  'net.pk',
  'org.pk',
  'edu.pk',
  'gov.pk',
  'web.pk',
  'biz.pk',
  'fam.pk',
  'gok.pk',
  'gop.pk',
  'co.uk',
  'org.uk',
  'com.au',
  'co.in',
  'com.ae',
]);

/** noor.com.pk from https://shop.noor.com.pk/rings. Null for anything that is not a public name. */
export function registrableDomain(website: string): string | null {
  let host: string;
  try {
    host = new URL(website).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return null;
  }
  if (!/^[a-z0-9.-]+$/.test(host) || !host.includes('.') || /^\d+(\.\d+){3}$/.test(host)) {
    return null;
  }
  const labels = host.split('.');
  const lastTwo = labels.slice(-2).join('.');
  const take = SECOND_LEVEL.has(lastTwo) ? 3 : 2;
  if (labels.length < take) return null;
  return labels.slice(-take).join('.');
}

export const topLevel = (domain: string) => domain.split('.').pop() ?? '';

export function normalisePhone(value: string | null | undefined): string | null {
  if (!value) return null;
  const digits = value.replace(/\D/g, '');
  if (digits.startsWith('92')) return `+${digits}`;
  if (digits.startsWith('0')) return `+92${digits.slice(1)}`;
  return digits ? `+${digits}` : null;
}

export function normaliseEmail(value: string | null | undefined): string | null {
  return value ? value.trim().toLowerCase() : null;
}

export function normaliseHandle(value: string | null | undefined): string | null {
  return value ? value.trim().replace(/^@/, '').toLowerCase() : null;
}

/** "Noor Jewellers (Pvt.) Ltd" and "noor jewellers" compare equal. */
export function normaliseName(value: string | null | undefined): string | null {
  if (!value) return null;
  const name = value
    .toLowerCase()
    .replace(/\b(pvt|private|ltd|limited|co|company|and|the|&)\b/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, '');
  return name.length >= 3 ? name : null;
}
