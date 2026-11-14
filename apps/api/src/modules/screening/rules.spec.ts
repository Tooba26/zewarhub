import type { StoreMatch, WebsiteCheck } from '@zewarhub/contracts';
import { describe, expect, it } from 'vitest';
import { assess } from './rules.js';

const match = (
  kinds: StoreMatch['kinds'],
  extra: Partial<StoreMatch & { sameOwner: boolean }> = {},
) => ({
  storeId: 'other',
  storeName: 'Other',
  status: 'APPROVED' as const,
  kinds,
  sameOwner: false,
  ...extra,
});

const site = (extra: Partial<WebsiteCheck> = {}): WebsiteCheck => ({
  domain: 'noor.example',
  https: 'valid',
  age: { state: 'known', registeredAt: '2020-01-01T00:00:00.000Z', days: 2000 },
  proven: true,
  checkedAt: '2026-11-09T00:00:00.000Z',
  ...extra,
});

const rules = (result: ReturnType<typeof assess>) => result.reasons.map((r) => r.rule);

describe('risk rules', () => {
  it('scores a clean store with no website at zero: having no website is not a risk', () => {
    expect(assess({ matches: [], website: null })).toMatchObject({ score: 0, band: 'LOW' });
  });

  it('counts a shared identity document or CNIC', () => {
    for (const kind of ['DOCUMENT_FILE', 'DOCUMENT_IMAGE', 'CNIC'] as const) {
      const result = assess({ matches: [match([kind])], website: null });
      expect(rules(result)).toEqual(['IDENTITY_DOCUMENT_SHARED']);
      expect(result.score).toBe(40);
      expect(result.band).toBe('HIGH');
    }
  });

  it('counts product photos shared with another store, more weakly than identity', () => {
    const result = assess({ matches: [match(['PRODUCT_IMAGE'])], website: null });
    expect(rules(result)).toEqual(['IMAGES_MATCH_OTHER_STORE']);
    expect(result.score).toBe(20);
    // A shared product photo is not a link to a closed store: wholesalers share pictures.
    expect(
      rules(
        assess({ matches: [match(['PRODUCT_IMAGE'], { status: 'SUSPENDED' })], website: null }),
      ),
    ).toEqual(['IMAGES_MATCH_OTHER_STORE']);
  });

  it('links stores to rejected or suspended ones by strong identifiers only', () => {
    expect(
      rules(assess({ matches: [match(['CNIC'], { status: 'REJECTED' })], website: null })),
    ).toEqual(['IDENTITY_DOCUMENT_SHARED', 'LINKED_TO_CLOSED_STORE']);
    // A shared name is a coincidence, not a link.
    expect(
      rules(assess({ matches: [match(['NAME'], { status: 'SUSPENDED' })], website: null })),
    ).toEqual([]);
  });

  it('ignores what a person shares with their own stores, except a closed one', () => {
    const own = match(['CNIC', 'OWNER_PHONE'], { sameOwner: true });
    expect(assess({ matches: [own], website: null }).score).toBe(0);
    const ownRejected = match([], { sameOwner: true, status: 'REJECTED' });
    expect(rules(assess({ matches: [ownRejected], website: null }))).toEqual([
      'LINKED_TO_CLOSED_STORE',
    ]);
  });

  it('counts shared phones at 20, as family businesses can be legitimate', () => {
    expect(assess({ matches: [match(['BUSINESS_PHONE'])], website: null }).score).toBe(20);
  });

  it('checks a submitted website: proof, age and HTTPS', () => {
    expect(assess({ matches: [], website: site() }).score).toBe(0);
    expect(rules(assess({ matches: [], website: site({ proven: false }) }))).toEqual([
      'DOMAIN_NOT_PROVEN',
    ]);
    const young = site({ age: { state: 'known', registeredAt: '2026-11-01T00:00:00Z', days: 8 } });
    expect(rules(assess({ matches: [], website: young }))).toEqual(['DOMAIN_RECENTLY_REGISTERED']);
    expect(rules(assess({ matches: [], website: site({ https: 'invalid' }) }))).toEqual([
      'NO_VALID_HTTPS',
    ]);
  });

  it('never penalises an unknown domain age, as for .pk', () => {
    const result = assess({
      matches: [],
      website: site({ domain: 'noor.com.pk', age: { state: 'unknown', lookupUrl: null } }),
    });
    expect(result.score).toBe(0);
  });

  it('caps the score at 100 and keeps every reason with its evidence', () => {
    const result = assess({
      matches: [match(['CNIC', 'IBAN', 'OWNER_PHONE'], { status: 'SUSPENDED' })],
      website: site({ proven: false, https: 'invalid' }),
    });
    expect(result.score).toBe(100);
    expect(result.reasons.length).toBe(6);
    expect(result.reasons[0]?.evidence).toMatchObject({ stores: [{ storeId: 'other' }] });
  });
});
