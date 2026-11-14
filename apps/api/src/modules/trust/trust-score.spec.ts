import { describe, expect, it } from 'vitest';
import { scoreFrom } from './trust-score.js';

const now = new Date('2026-11-16T00:00:00Z');
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

const complete = {
  status: 'APPROVED',
  hasDocuments: true,
  emailVerified: true,
  phoneVerified: true,
  website: 'https://noor.pk',
  domainVerified: true,
  returnsChars: 120,
  deliveryChars: 90,
  hasMedia: true,
  upheldDisputes: 0,
  approvedAt: daysAgo(200),
};

describe('trust score', () => {
  it('gives 100 when every criterion that applies is met', () => {
    const result = scoreFrom(complete, now);
    expect(result.score).toBe(100);
    expect(result.criteria.every((c) => c.met)).toBe(true);
  });

  it('is 0 for a store that is not approved, whatever else is true', () => {
    expect(scoreFrom({ ...complete, status: 'SUSPENDED' }, now).score).toBe(0);
  });

  it('leaves out criteria that do not apply', () => {
    const result = scoreFrom(
      { ...complete, website: null, domainVerified: false, hasMedia: false },
      now,
    );
    expect(result.criteria.map((c) => c.key)).not.toContain('websiteVerified');
    expect(result.criteria.map((c) => c.key)).not.toContain('aiDisclosures');
    expect(result.score).toBe(100);
  });

  it('counts by points over what applies, with half credit for half the time', () => {
    // Earned: approved 20, documents 15, email 5, phone 0 (of 10), website 10, policies 0 (of 15),
    // AI 15, time 5 (of 10) = 70 of 100.
    const result = scoreFrom(
      { ...complete, phoneVerified: false, returnsChars: 10, approvedAt: daysAgo(100) },
      now,
    );
    expect(result.score).toBe(70);
    expect(result.criteria.find((c) => c.key === 'timeOnPlatform')).toEqual({
      key: 'timeOnPlatform',
      met: false,
      points: 5,
      outOf: 10,
    });
  });

  it('counts an upheld AI-disclosure dispute against the store', () => {
    const result = scoreFrom({ ...complete, upheldDisputes: 1 }, now);
    expect(result.criteria.find((c) => c.key === 'aiDisclosures')?.met).toBe(false);
    expect(result.score).toBe(85);
  });
});
