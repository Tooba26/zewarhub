import type { AiSignal } from '@zewarhub/contracts';

/**
 * An optional machine-learning service that scores how likely a photo is AI-generated (plan
 * section 8: Hive or Sightengine). Without one, only metadata is read. A score is a signal for
 * people, never proof, and nothing is blocked or penalised because of it.
 */
export interface AiMediaDetector {
  /** A probability from 0 to 1, or null when the service has no opinion. */
  score(image: Uint8Array): Promise<number | null>;
}

export const AI_MEDIA_DETECTOR = Symbol('AI_MEDIA_DETECTOR');

/** A score at or above this suggests the photo is AI-generated. */
export const DETECTOR_THRESHOLD = 0.9;

export class NoDetector implements AiMediaDetector {
  score(): Promise<number | null> {
    return Promise.resolve(null);
  }
}

/** The marker the mock looks for, so tests can produce a confident score on demand. */
export const MOCK_AI_MARKER = 'ZEWAR-MOCK-AI';

/** Development and tests only; refused in production. */
export class MockDetector implements AiMediaDetector {
  score(image: Uint8Array): Promise<number | null> {
    const found = Buffer.from(image).includes(MOCK_AI_MARKER, 0, 'latin1');
    return Promise.resolve(found ? 0.97 : 0.03);
  }
}

export function detectorSignal(score: number | null): AiSignal | null {
  if (score === null) return null;
  return {
    kind: 'DETECTOR',
    suggests: score >= DETECTOR_THRESHOLD ? 'AI_GENERATED' : null,
    detail: `Detector score ${score.toFixed(2)}`,
    score,
  };
}
