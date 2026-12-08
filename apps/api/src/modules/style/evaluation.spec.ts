import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MockProvider } from '../ai/mock-provider.js';
import {
  evalFileSchema,
  formatScores,
  profileCase,
  scoreCases,
  type EvalCase,
} from './evaluation.js';

const { cases } = evalFileSchema.parse(
  JSON.parse(readFileSync(resolve('eval/style-profiles/cases.json'), 'utf8')),
);

async function run(provider: MockProvider | null) {
  const results = [];
  for (const item of cases as EvalCase[]) {
    results.push({ expected: item.expected, actual: await profileCase(item, provider) });
  }
  return scoreCases(results);
}

describe('style profile evaluation set', () => {
  it('has labelled cases with unique ids', () => {
    expect(cases.length).toBeGreaterThanOrEqual(30);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
  });

  // The labelled text cases guard the rules against regressions. They are not the launch
  // evaluation: that needs real photos and the real model, and runs only with the owner's approval.
  it('the rules alone get the labelled details right', async () => {
    const scores = await run(null);
    const report = formatScores(scores);
    for (const s of scores) {
      expect(s.accuracy, report).toBeGreaterThanOrEqual(0.9);
      expect(s.wrong, report).toBe(0);
    }
  });

  it('runs end to end with the mock model', async () => {
    const scores = await run(new MockProvider());
    expect(scores.map((s) => s.field)).toHaveLength(8);
    // The mock reads keywords too, so the style families stay right.
    expect(scores.find((s) => s.field === 'styleFamily')?.wrong).toBe(0);
  });
});
