import { describe, expect, it } from 'vitest';
import {
  createMediaUploadSchema,
  disclosureMismatch,
  MAX_IMAGE_BYTES,
  resolveDisputeSchema,
  suggestedDisclosure,
} from './media.js';

describe('AI disclosure', () => {
  it('takes the strongest suggestion from the signals', () => {
    expect(suggestedDisclosure([])).toBeNull();
    expect(suggestedDisclosure([{ suggests: null }])).toBeNull();
    expect(
      suggestedDisclosure([
        { suggests: 'AI_EDITED' },
        { suggests: 'AI_GENERATED' },
        { suggests: null },
      ]),
    ).toBe('AI_GENERATED');
  });

  it('flags only signals that suggest more AI than declared', () => {
    expect(disclosureMismatch('NOT_AI', 'AI_EDITED')).toBe(true);
    expect(disclosureMismatch('AI_EDITED', 'AI_GENERATED')).toBe(true);
    expect(disclosureMismatch('AI_GENERATED', 'AI_EDITED')).toBe(false);
    expect(disclosureMismatch('AI_EDITED', 'AI_EDITED')).toBe(false);
    expect(disclosureMismatch('NOT_AI', null)).toBe(false);
  });

  it('is required on every upload, with no default', () => {
    const base = { fileName: 'ring.jpg', contentType: 'image/jpeg', sizeBytes: 1000 };
    expect(createMediaUploadSchema.safeParse(base).success).toBe(false);
    expect(createMediaUploadSchema.safeParse({ ...base, aiDisclosure: 'NOT_AI' }).success).toBe(
      true,
    );
  });

  it('limits photos and videos to their own sizes', () => {
    const photo = {
      fileName: 'a.png',
      contentType: 'image/png',
      sizeBytes: MAX_IMAGE_BYTES + 1,
      aiDisclosure: 'NOT_AI',
    };
    expect(createMediaUploadSchema.safeParse(photo).success).toBe(false);
    expect(
      createMediaUploadSchema.safeParse({ ...photo, contentType: 'video/mp4', fileName: 'a.mp4' })
        .success,
    ).toBe(true);
  });

  it('needs a corrected disclosure only when a dispute is upheld', () => {
    const note = 'Credentials name an image generator.';
    expect(resolveDisputeSchema.safeParse({ outcome: 'UPHELD', note }).success).toBe(false);
    expect(
      resolveDisputeSchema.safeParse({ outcome: 'UPHELD', note, corrected: 'AI_GENERATED' })
        .success,
    ).toBe(true);
    expect(resolveDisputeSchema.safeParse({ outcome: 'DISMISSED', note }).success).toBe(true);
    expect(resolveDisputeSchema.safeParse({ outcome: 'DISMISSED', note: 'short' }).success).toBe(
      false,
    );
  });
});
