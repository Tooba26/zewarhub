import { describe, expect, it } from 'vitest';
import { formulaPrice, perGramFromTola, perTolaFromGram, platformSettingsSchema } from './trust.js';

describe('formula price', () => {
  it('matches a hand calculation for a 22K ring', () => {
    // 10 g net at 916 fineness, pure gold at Rs 25,000 a gram: 10 × 0.916 × 25,000 = Rs 229,000.
    // Making: Rs 5,000 fixed plus Rs 1,000 a gram = Rs 15,000. Stones: Rs 20,000.
    // Subtotal Rs 264,000; 5% markup Rs 13,200; total Rs 277,200.
    expect(
      formulaPrice({
        netWeightMg: 10_000,
        fineness: 916,
        ratePerGramMinor: 2_500_000,
        rule: {
          makingChargeMinor: 500_000,
          makingPerGramMinor: 100_000,
          gemstoneValueMinor: 2_000_000,
          markupBps: 500,
        },
      }),
    ).toEqual({
      metalValueMinor: 22_900_000,
      makingMinor: 1_500_000,
      gemstoneValueMinor: 2_000_000,
      markupMinor: 1_320_000,
      totalMinor: 27_720_000,
    });
  });

  it('rounds each term to the nearest paisa, halves up', () => {
    // 1 mg at 999 and 1,001 paisa a gram is 0.999999 paisa: one paisa.
    const result = formulaPrice({
      netWeightMg: 1,
      fineness: 999,
      ratePerGramMinor: 1001,
      rule: { makingChargeMinor: 0, makingPerGramMinor: 500, gemstoneValueMinor: 0, markupBps: 0 },
    });
    expect(result.metalValueMinor).toBe(1);
    // 1 mg × 500 paisa a gram is 0.5 paisa, which rounds up.
    expect(result.makingMinor).toBe(1);
  });

  it('converts tola rates using the tola setting', () => {
    // Rs 291,600 a tola of 11.664 g is exactly Rs 25,000 a gram.
    expect(perGramFromTola(29_160_000, 11_664)).toBe(2_500_000);
    expect(perTolaFromGram(2_500_000, 11_664)).toBe(29_160_000);
    // The 11.6638 g figure some traders use gives a slightly higher per-gram price.
    expect(perGramFromTola(29_160_000, 11_664 - 0)).toBeLessThan(
      perGramFromTola(29_160_000, 11_663),
    );
  });

  it('keeps settings within sensible bounds', () => {
    expect(platformSettingsSchema.safeParse({ tolaMg: 11_664, rateMaxAgeHours: 24 }).success).toBe(
      true,
    );
    expect(platformSettingsSchema.safeParse({ tolaMg: 1_000, rateMaxAgeHours: 24 }).success).toBe(
      false,
    );
    expect(platformSettingsSchema.safeParse({ tolaMg: 11_664, rateMaxAgeHours: 0 }).success).toBe(
      false,
    );
  });
});
