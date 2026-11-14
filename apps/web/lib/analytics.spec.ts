import { describe, expect, it } from 'vitest';
import { bucketLabel, niceTop, rupees, trend } from './analytics';

describe('analytics helpers', () => {
  it('shows paisa as whole rupees', () => {
    expect(rupees(1_250_049)).toBe(12_500);
    expect(rupees(-30_000)).toBe(-300);
  });

  it('describes change against the previous period', () => {
    expect(trend(150, 100)).toEqual({ kind: 'up', percent: 50 });
    expect(trend(50, 100)).toEqual({ kind: 'down', percent: 50 });
    expect(trend(5, 0)).toEqual({ kind: 'new' });
    expect(trend(0, 0)).toEqual({ kind: 'flat' });
    // A loss that shrinks is an improvement.
    expect(trend(-50, -100)).toEqual({ kind: 'up', percent: 50 });
  });

  it('rounds an axis up to a clean number', () => {
    expect(niceTop(0)).toBe(0);
    expect(niceTop(7)).toBe(10);
    expect(niceTop(1_234)).toBe(2_000);
    expect(niceTop(4_000_001)).toBe(5_000_000);
  });

  it('labels report days without shifting them across time zones', () => {
    expect(bucketLabel('2026-03-01', 'day', 'en')).toBe('1 Mar');
    expect(bucketLabel('2026-03-01', 'month', 'en')).toBe('Mar 26');
  });
});
