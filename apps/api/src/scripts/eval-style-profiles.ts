/* eslint-disable no-console -- a command-line tool that reports to the person running it */
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import sharp from 'sharp';
import { z } from 'zod';
import { AnthropicProvider } from '../modules/ai/anthropic-provider.js';
import { MockProvider } from '../modules/ai/mock-provider.js';
import type { AiProvider, PromptImage } from '../modules/ai/provider.js';
import {
  evalFileSchema,
  formatScores,
  profileCase,
  scoreCases,
  type EvalCase,
} from '../modules/style/evaluation.js';
import { loadEnv } from '../platform/config/config.module.js';

/**
 * Scores style profiles against the labelled set in eval/style-profiles/cases.json.
 *
 *   pnpm --filter @zewarhub/api eval:profiles [--file=eval/style-profiles/cases.json]
 *     [--provider=rules|mock|anthropic] [--confirm-cost]
 *
 * `rules` (the default) and `mock` cost nothing. `anthropic` calls the real model once per case,
 * which costs money, so it refuses to run without --confirm-cost and prints the bill afterwards.
 */
const parsed = z
  .object({
    file: z.string().default('eval/style-profiles/cases.json'),
    provider: z.enum(['rules', 'mock', 'anthropic']).default('rules'),
    confirmcost: z.literal('true').optional(),
  })
  .safeParse(
    Object.fromEntries(
      process.argv.slice(2).map((arg) => {
        const match = /^--([a-z-]+)(?:=(.*))?$/.exec(arg);
        return match ? [match[1]?.replace('-', ''), match[2] ?? 'true'] : ['invalid', arg];
      }),
    ),
  );
if (!parsed.success) {
  console.error(
    'Usage: eval:profiles [--file=<cases.json>] [--provider=rules|mock|anthropic] [--confirm-cost]',
  );
  process.exit(2);
}
const { file, provider: choice, confirmcost } = parsed.data;

let provider: AiProvider | null = null;
if (choice === 'mock') provider = new MockProvider();
if (choice === 'anthropic') {
  const env = loadEnv();
  if (!env.ANTHROPIC_API_KEY) {
    console.error('ANTHROPIC_API_KEY is not set.');
    process.exit(2);
  }
  if (!confirmcost) {
    console.error('The live evaluation calls the model once per case and costs money.');
    console.error('Run it again with --confirm-cost once the owner has approved it.');
    process.exit(2);
  }
  provider = new AnthropicProvider(env.ANTHROPIC_API_KEY, env.AI_MODEL, env.AI_EFFORT);
}

const path = resolve(file);
const { cases } = evalFileSchema.parse(JSON.parse(await readFile(path, 'utf8')));

/** A photo as the media pipeline would have stored it: WebP, at most 1000 px. */
async function photo(name: string): Promise<PromptImage> {
  const bytes = await readFile(resolve(dirname(path), name));
  const data = await sharp(bytes)
    .rotate()
    .resize(1000, 1000, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();
  return { mediaType: 'image/webp', data };
}

const results = [];
const misses: string[] = [];
for (const item of cases as EvalCase[]) {
  const photos = await Promise.all(item.photos.map(photo));
  const actual = await profileCase(item, provider, photos);
  results.push({ expected: item.expected, actual });
  for (const [field, want] of Object.entries(item.expected)) {
    const got = actual[field as keyof typeof actual];
    if (JSON.stringify(got) !== JSON.stringify(want)) {
      misses.push(
        `${item.id}.${field}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`,
      );
    }
  }
}

console.log(`${String(cases.length)} cases, provider: ${choice}\n`);
console.log(formatScores(scoreCases(results)));
if (misses.length > 0)
  console.log(`\nDifferences (lists compared in order here):\n${misses.join('\n')}`);
