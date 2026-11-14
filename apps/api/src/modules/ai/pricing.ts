import type { Usage } from './provider.js';

/**
 * US dollars per million tokens, from Anthropic's published prices. A price per million tokens,
 * times tokens, is the cost in millionths of a dollar, so costs stay whole numbers.
 */
const PRICES: Record<
  string,
  { input: number; output: number; cacheRead: number; cacheWrite: number }
> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  'claude-fable-5-2': { input: 8, output: 40, cacheRead: 0.2, cacheWrite: 10 },
};

/** Cost in millionths of a dollar, or null for a model with no known price. */
export function costMicros(model: string, usage: Usage): number | null {
  const price = PRICES[model];
  if (!price) return null;
  return Math.round(
    usage.inputTokens * price.input +
      usage.outputTokens * price.output +
      usage.cacheReadTokens * price.cacheRead +
      usage.cacheWriteTokens * price.cacheWrite,
  );
}
