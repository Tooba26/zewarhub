import { describe, expect, it } from 'vitest';
import { nextBackoffMs } from './outbox-relay.service.js';

describe('nextBackoffMs', () => {
  it('grows exponentially', () => {
    expect(nextBackoffMs(1)).toBe(2000);
    expect(nextBackoffMs(2)).toBe(4000);
    expect(nextBackoffMs(3)).toBe(8000);
  });

  it('is capped at five minutes', () => {
    expect(nextBackoffMs(30)).toBe(300_000);
  });
});
