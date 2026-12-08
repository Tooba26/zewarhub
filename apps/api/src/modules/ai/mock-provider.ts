import { addDays } from '@zewarhub/contracts';
import type {
  AiProvider,
  PromptImage,
  Reply,
  ToolCall,
  ToolSpec,
  Turn,
  Usage,
} from './provider.js';

/**
 * A deterministic stand-in for a language model, for development and tests. It picks a tool by
 * keywords, then writes a plain sentence from the tool's result. Markers in a question make it
 * misbehave on purpose, so the safeguards can be tested without a real model:
 *
 * - `[mock:fabricate]` adds a made-up figure to the first answer only.
 * - `[mock:fabricate-always]` adds one to every answer, including the retry.
 * - `[mock:refuse]` declines.
 * - `[mock:other-store <id>]` asks for another store's figures by passing a store ID.
 *
 * Production refuses this provider.
 */

export const MOCK_MADE_UP_FIGURE = 'Rs 987,654,321';

const estimate = (text: string) => Math.ceil(text.length / 4);

function usageFor(input: string, output: string): Usage {
  return {
    inputTokens: estimate(input),
    outputTokens: estimate(output),
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  };
}

const group = (n: number) => n.toLocaleString('en-US');

/** Starts the context line the runner puts before every question. */
export const CONTEXT_MARK = 'Today in the store:';

function todayFrom(text: string): string {
  return /Today in the store: (\d{4}-\d{2}-\d{2})/.exec(text)?.[1] ?? '2026-01-31';
}

function chooseTool(question: string, today: string): ToolCall {
  const q = question.toLowerCase();
  const range = { from: addDays(today, -29), to: today };
  const call = (name: string, input: unknown): ToolCall => ({ id: `mock-${name}`, name, input });
  const other = /\[mock:other-store ([0-9a-f-]{36})\]/.exec(question)?.[1];
  if (other) return call('get_sales_summary', { ...range, storeId: other });
  if (/forecast|next (week|month)|پیشگوئی|اندازہ/.test(q)) {
    return call('get_forecast', { metric: 'revenue', days: 14 });
  }
  if (/best|top|sell|بہترین|سب سے زیادہ فروخت/.test(q)) {
    return call('get_best_sellers', { ...range, by: 'units' });
  }
  if (/stock|اسٹاک/.test(q)) return call('get_low_stock', {});
  if (/demand|view|enquir|مانگ/.test(q)) return call('get_demand', range);
  const quoted = /"([^"]{1,100})"/.exec(question)?.[1];
  if (quoted) return call('find_products', { query: quoted });
  return call('get_sales_summary', range);
}

function describe(result: Record<string, unknown>): string {
  if ('error' in result) return 'I could not look that up.';
  if ('current' in result) {
    const now = result['current'] as Record<string, number>;
    return (
      `From ${String(result['from'])} to ${String(result['to'])}, revenue was ` +
      `Rs ${group(now['revenue'] ?? 0)} from ${group(now['orders'] ?? 0)} orders ` +
      `(${String(result['data'])}).`
    );
  }
  if ('ranked_by' in result) {
    const top = (result['products'] as { title: string; quantity_sold: number }[])[0];
    return top
      ? `Your best seller was ${top.title}, with ${group(top.quantity_sold)} sold.`
      : 'Nothing sold in that period.';
  }
  if ('method' in result) {
    return `Forecast for the next ${String((result['days'] as unknown[]).length)} days: about Rs ${group(Number(result['total']))}, from the average of each weekday over the last four weeks.`;
  }
  if ('variants' in result) {
    const n = (result['variants'] as unknown[]).length;
    return n === 0
      ? 'Nothing is running low.'
      : `${String(n)} variants are at or below their low-stock level.`;
  }
  if ('weights' in result) {
    const top = (result['products'] as { title: string; score: number }[])[0];
    return top
      ? `${top.title} drew the most interest, with a score of ${group(top.score)}.`
      : 'No views yet.';
  }
  const products = (result['products'] as { title: string }[] | undefined) ?? [];
  return products.length === 0
    ? 'No products matched.'
    : `I found ${products.map((p) => p.title).join(', ')}.`;
}

export class MockProvider implements AiProvider {
  readonly name = 'mock' as const;
  readonly model = 'mock';

  converse(input: { system: string; tools: ToolSpec[]; turns: Turn[] }): Promise<Reply> {
    // The current question is the user turn carrying the store's context; later user turns are
    // the number check asking for a rewrite.
    const at = input.turns.findLastIndex((t) => t.role === 'user' && t.text.includes(CONTEXT_MARK));
    const current = input.turns[at];
    const question = current?.role === 'user' ? current.text : '';
    const everything = input.system + JSON.stringify(input.turns);
    const reply = (text: string, toolCalls: ToolCall[], stop: Reply['stop']): Promise<Reply> =>
      Promise.resolve({
        text,
        toolCalls,
        stop,
        model: this.model,
        usage: usageFor(everything, text + JSON.stringify(toolCalls)),
        raw: null,
      });

    if (question.includes('[mock:refuse]')) return reply('', [], 'refusal');

    const since = input.turns.slice(at + 1);
    const results = since.flatMap((t) => (t.role === 'tool' ? t.results : []));
    if (results.length === 0) {
      return reply('', [chooseTool(question, todayFrom(question))], 'tool');
    }
    const last = results.at(-1);
    let text = describe(JSON.parse(last?.content ?? '{}') as Record<string, unknown>);
    const retried = since.some((t) => t.role === 'user');
    if (
      question.includes('[mock:fabricate-always]') ||
      (question.includes('[mock:fabricate]') && !retried)
    ) {
      text += ` That is ${MOCK_MADE_UP_FIGURE} more than last year.`;
    }
    return reply(text, [], 'end');
  }

  structured(input: {
    system: string;
    prompt: string;
    schema: Record<string, unknown>;
    images?: PromptImage[];
  }) {
    const properties = (input.schema['properties'] ?? {}) as Record<string, unknown>;
    if ('isJewellery' in properties) return Promise.resolve(this.styleDraft(input));
    if ('hasGarment' in properties) return Promise.resolve(this.outfitDraft(input));
    if ('looks' in properties) return Promise.resolve(this.outfitPick(input));
    const title = /Title \(English\): (.+)/.exec(input.prompt)?.[1]?.trim() ?? 'Product';
    const fields =
      /Write these fields: (.+)/
        .exec(input.prompt)?.[1]
        ?.split(',')
        .map((f) => f.trim()) ?? [];
    const want = (f: string) => fields.includes(f);
    const json = {
      titleEn: want('titleEn') ? `${title} – handcrafted` : null,
      titleUr: want('titleUr') ? `${title} – ہاتھ سے بنا ہوا` : null,
      descriptionEn: want('descriptionEn')
        ? `${title}, made with care. Describe the materials and size before publishing.`
        : null,
      descriptionUr: want('descriptionUr') ? `${title}، توجہ سے تیار کیا گیا۔` : null,
      tags: want('tags') ? ['handcrafted', 'gift'] : null,
    };
    return Promise.resolve({
      json,
      refused: input.prompt.includes('[mock:refuse]'),
      model: this.model,
      usage: usageFor(input.system + input.prompt, JSON.stringify(json)),
    });
  }

  /**
   * A style profile draft read from keywords, with confidences, so merging can be tested. Markers:
   * `[mock:low-confidence]` makes every answer unsure, `[mock:not-jewellery]` says the photos show
   * something else, and `[mock:refuse]` declines.
   */
  private styleDraft(input: { system: string; prompt: string; images?: PromptImage[] }) {
    const text = input.prompt.toLowerCase();
    const sure = text.includes('[mock:low-confidence]') ? 0.3 : 0.9;
    const pick = <T>(pairs: [string, T][]): T | null =>
      pairs.find(([word]) => text.includes(word))?.[1] ?? null;
    const styleFamily = pick([
      ['polki', 'POLKI'],
      ['kundan', 'KUNDAN'],
      ['jadau', 'JADAU'],
      ['meena', 'MEENAKARI'],
      ['pearl', 'PEARL'],
      ['oxidi', 'OXIDISED_TRIBAL'],
    ]);
    const bridal = text.includes('bridal');
    const json = {
      isJewellery: !text.includes('[mock:not-jewellery]'),
      // Left to the rules, which read the category.
      pieceTypes: { value: [], confidence: 0.2 },
      metalTone: { value: pick([['antique', 'ANTIQUE']]), confidence: sure },
      styleFamily: { value: styleFamily, confidence: styleFamily ? sure : 0.2 },
      heaviness: { value: bridal ? 'BRIDAL' : 'MEDIUM', confidence: bridal ? sure : 0.5 },
      necklaceLength: { value: null, confidence: 0.2 },
      earringType: { value: pick([['jhumk', 'JHUMKAY']]), confidence: sure },
      occasions: { value: bridal ? ['BARAT', 'WALIMA'] : ['PARTY'], confidence: sure },
      stoneColours: { value: pick([['emerald', ['GREEN']]]) ?? [], confidence: sure },
    };
    return {
      json,
      refused: text.includes('[mock:refuse]'),
      model: this.model,
      usage: usageFor(input.system + input.prompt, JSON.stringify(json)),
    };
  }

  /**
   * An outfit read from the words of the description, with confidences. With a photo it points at
   * the middle of the frame as the dress and, when a dupatta is mentioned, the right-hand strip as
   * the dupatta, so colour measuring can be tested on real pixels. Markers: `[mock:no-garment]`,
   * `[mock:low-confidence]` and `[mock:refuse]`.
   */
  private outfitDraft(input: { system: string; prompt: string; images?: PromptImage[] }) {
    const text = input.prompt.toLowerCase();
    const sure = text.includes('[mock:low-confidence]') ? 0.3 : 0.9;
    // Words are matched from their start, so "embroidered" is not read as "red".
    const pick = <T>(pairs: [string, T][]): T | null =>
      pairs.find(([word]) => new RegExp(`\\b${word}`).test(text))?.[1] ?? null;
    const answer = <T>(value: T | null) => ({ value, confidence: value === null ? 0.2 : sure });
    const hasPhoto = (input.images ?? []).length > 0;
    const colour = pick([
      ['maroon', 'MAROON'],
      ['red', 'RED'],
      ['pink', 'PINK'],
      ['green', 'GREEN'],
      ['blue', 'BLUE'],
      ['black', 'BLACK'],
      ['white', 'WHITE'],
    ]);
    const json = {
      hasGarment: !text.includes('[mock:no-garment]'),
      dressType: answer(
        pick([
          ['lehenga', 'LEHENGA_CHOLI'],
          ['saree', 'SAREE'],
          ['anarkali', 'ANARKALI'],
          ['kurta', 'KURTA'],
          ['kameez', 'SHALWAR_KAMEEZ'],
        ]),
      ),
      regions: {
        garment: hasPhoto ? { x: 0.2, y: 0.2, w: 0.5, h: 0.6 } : null,
        dupatta: hasPhoto && text.includes('dupatta') ? { x: 0.8, y: 0.1, w: 0.2, h: 0.8 } : null,
        border: null,
      },
      colours: {
        base: answer(colour),
        accent: answer(null),
        embroidery: answer(text.includes('zari') ? 'GOLD' : null),
        dupatta: answer(null),
      },
      metallicWork: answer(
        pick([
          ['silver', 'SILVER'],
          ['zari', 'GOLD'],
          ['gold', 'GOLD'],
        ]),
      ),
      workDensity: answer(
        pick([
          ['heavy', 'HEAVY'],
          ['plain', 'NONE'],
          ['embroider', 'MEDIUM'],
        ]),
      ),
      neckline: answer(
        pick([
          ['high neck', 'HIGH'],
          ['v-neck', 'V'],
          ['boat', 'BOAT'],
          ['round', 'ROUND'],
        ]),
      ),
      occasion: answer(
        pick([
          ['barat', 'BARAT'],
          ['mehndi', 'MEHNDI'],
          ['eid', 'EID'],
        ]),
      ),
    };
    return {
      json,
      refused: text.includes('[mock:refuse]'),
      model: this.model,
      usage: usageFor(input.system + input.prompt, JSON.stringify(json)),
    };
  }

  /**
   * A final pick from the candidates in the prompt: one look from the first pieces that sit in
   * different places, then the first few pieces by themselves, each with a plain sentence.
   */
  private outfitPick(input: { system: string; prompt: string }) {
    const urdu = input.prompt.includes('Reply language: Urdu');
    let candidates: { id: string; slots: string[] }[];
    try {
      candidates = JSON.parse(/Candidates:\n(.+)$/s.exec(input.prompt)?.[1] ?? '[]') as {
        id: string;
        slots: string[];
      }[];
    } catch {
      candidates = [];
    }
    const reason = urdu
      ? 'یہ لباس کے رنگوں کے ساتھ جچتا ہے۔'
      : 'It goes with the colours of the dress.';
    const filled = new Set<string>();
    const pieces: { id: string; reason: string }[] = [];
    for (const c of candidates) {
      if (c.slots.some((slot) => filled.has(slot))) continue;
      for (const slot of c.slots) filled.add(slot);
      pieces.push({ id: c.id, reason });
    }
    const json = {
      looks:
        pieces.length > 0
          ? [{ reason: urdu ? 'ایک مکمل انداز۔' : 'A complete look.', pieces }]
          : [],
      singles: candidates.slice(0, 6).map((c) => ({ id: c.id, reason })),
    };
    return {
      json,
      refused: false,
      model: this.model,
      usage: usageFor(input.system + input.prompt, JSON.stringify(json)),
    };
  }
}
