import { describe, expect, it } from 'vitest';
import {
  addDays,
  analyticsRangeSchema,
  daysInRange,
  exportRequestSchema,
  granularityFor,
  presetRange,
  previousRange,
} from './analytics.js';

describe('analytics ranges', () => {
  it('counts both ends and crosses month and leap-year boundaries', () => {
    expect(daysInRange('2026-03-01', '2026-03-31')).toBe(31);
    expect(daysInRange('2028-02-28', '2028-03-01')).toBe(3);
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
  });

  it('compares with the same number of days just before', () => {
    expect(previousRange({ from: '2026-03-01', to: '2026-03-31' })).toEqual({
      from: '2026-01-29',
      to: '2026-02-28',
    });
  });

  it('builds presets that end today', () => {
    expect(presetRange('7d', '2026-03-31')).toEqual({ from: '2026-03-25', to: '2026-03-31' });
    expect(
      daysInRange(...(Object.values(presetRange('12m', '2026-03-31')) as [string, string])),
    ).toBe(365);
  });

  it('chooses days, weeks or months so a chart never crowds', () => {
    expect(granularityFor({ from: '2026-01-01', to: '2026-03-03' })).toBe('day');
    expect(granularityFor({ from: '2026-01-01', to: '2026-03-04' })).toBe('week');
    expect(granularityFor({ from: '2026-01-01', to: '2026-12-31' })).toBe('month');
  });

  it('refuses backwards, overlong and impossible ranges', () => {
    expect(analyticsRangeSchema.safeParse({ from: '2026-03-02', to: '2026-03-01' }).success).toBe(
      false,
    );
    expect(analyticsRangeSchema.safeParse({ from: '2024-01-01', to: '2026-03-01' }).success).toBe(
      false,
    );
    expect(analyticsRangeSchema.safeParse({ from: '2026-02-30', to: '2026-03-01' }).success).toBe(
      false,
    );
    expect(analyticsRangeSchema.safeParse({ from: '2024-03-01', to: '2026-03-01' }).success).toBe(
      true,
    );
  });

  it('defaults an export to English and checks its range too', () => {
    const parsed = exportRequestSchema.parse({
      kind: 'SUMMARY_PDF',
      from: '2026-03-01',
      to: '2026-03-31',
    });
    expect(parsed.locale).toBe('en');
    expect(
      exportRequestSchema.safeParse({ kind: 'ORDERS_CSV', from: '2026-04-01', to: '2026-03-01' })
        .success,
    ).toBe(false);
  });
});
