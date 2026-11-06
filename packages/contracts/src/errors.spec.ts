import { describe, expect, it } from 'vitest';
import { OUTBOX_EVENTS, QUEUE_NAMES, problemDetailsSchema } from './index.js';

describe('problemDetailsSchema', () => {
  it('accepts a complete problem document', () => {
    const parsed = problemDetailsSchema.parse({
      type: 'about:blank',
      title: 'Validation failed',
      status: 400,
      code: 'VALIDATION_FAILED',
      requestId: 'abc',
      errors: [{ path: 'email', message: 'Invalid email' }],
    });
    expect(parsed.errors).toHaveLength(1);
  });

  it('rejects an unknown error code', () => {
    const result = problemDetailsSchema.safeParse({
      type: 'about:blank',
      title: 'Nope',
      status: 400,
      code: 'NOT_A_REAL_CODE',
    });
    expect(result.success).toBe(false);
  });

  it('rejects a non-error status', () => {
    const result = problemDetailsSchema.safeParse({
      type: 'about:blank',
      title: 'OK',
      status: 200,
      code: 'BAD_REQUEST',
    });
    expect(result.success).toBe(false);
  });
});

describe('OUTBOX_EVENTS', () => {
  it('routes every event to a known queue', () => {
    for (const event of Object.values(OUTBOX_EVENTS)) {
      expect(QUEUE_NAMES).toContain(event.queue);
    }
  });
});
