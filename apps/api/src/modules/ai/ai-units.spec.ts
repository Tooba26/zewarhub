import { describe, expect, it } from 'vitest';
import type { TenantTx } from '../../platform/tenancy/tenant-db.js';
import { toMessages } from './anthropic-provider.js';
import { weekdayAverage } from './forecast.js';
import { CONTEXT_MARK, MOCK_MADE_UP_FIGURE, MockProvider } from './mock-provider.js';
import { checkNumbers, numbersIn } from './number-check.js';
import { costMicros } from './pricing.js';
import { runTool, TOOL_SPECS } from './tools.js';

const facts = [
  {
    from: '2026-03-01',
    to: '2026-03-31',
    current: { revenue: 1_250_000, orders: 84, average_order: 14_881 },
    change_percent: { revenue: 25, orders: -12.5 },
  },
];

describe('number check', () => {
  it('accepts figures as the tools gave them, grouped or rounded', () => {
    expect(checkNumbers('Revenue was Rs 1,250,000 from 84 orders.', facts).ok).toBe(true);
    expect(checkNumbers('Revenue was about Rs 1.25M, up 25%.', facts).ok).toBe(true);
    expect(checkNumbers('Revenue was Rs 12.5 lakh; orders fell 12.5%.', facts).ok).toBe(true);
    expect(checkNumbers('آمدنی 12.5 لاکھ روپے رہی۔', facts).ok).toBe(true);
    expect(checkNumbers('Average order: Rs 14.9K.', facts).ok).toBe(true);
  });

  it('accepts Pakistani digit grouping and Urdu digits', () => {
    expect(checkNumbers('Rs 12,50,000 in total.', facts).ok).toBe(true);
    expect(checkNumbers('۸۴ آرڈرز', facts).ok).toBe(true);
  });

  it('accepts dates the tools used and small counting words', () => {
    expect(
      checkNumbers('From 1 March to 31 March 2026, the top 3 products sold well.', facts).ok,
    ).toBe(true);
    expect(checkNumbers('Between 2026-03-01 and 2026-03-31.', facts).ok).toBe(true);
  });

  it('catches a figure no tool returned', () => {
    const result = checkNumbers('Revenue was Rs 1,300,000 from 84 orders.', facts);
    expect(result).toEqual({ ok: false, unmatched: ['1,300,000'] });
  });

  it('catches a rounding that changes the figure, and a sum the model worked out itself', () => {
    expect(checkNumbers('Revenue was Rs 1.4M.', facts).ok).toBe(false);
    // 84 + 1,250,000 is not a looked-up figure.
    expect(checkNumbers('Together that makes 1,250,084.', facts).ok).toBe(false);
  });

  it('allows numbers the seller wrote in the question', () => {
    expect(checkNumbers('Yes, more than 500 sales.', facts, ['Did I sell more than 500?']).ok).toBe(
      true,
    );
  });

  it('reads units after a number', () => {
    expect(numbersIn('Rs 3.5 crore and 12K')).toEqual([
      { text: '3.5 crore', value: 3.5, decimals: 1, multiplier: 1e7 },
      { text: '12K', value: 12, decimals: 0, multiplier: 1e3 },
    ]);
  });
});

describe('forecast', () => {
  it('averages each weekday over the history and never goes below zero', () => {
    // 2026-03-02 is a Monday. Mondays: 100, 200, 300, 400 -> 250. Tuesdays: refunds only.
    const history = [0, 1, 2, 3].flatMap((week) => [
      { day: `2026-03-${String(2 + week * 7).padStart(2, '0')}`, value: (week + 1) * 100 },
      { day: `2026-03-${String(3 + week * 7).padStart(2, '0')}`, value: -50 },
    ]);
    const points = weekdayAverage(history, '2026-03-30', 3);
    expect(points).toEqual([
      { day: '2026-03-30', value: 250 },
      { day: '2026-03-31', value: 0 },
      // No Wednesdays in the history.
      { day: '2026-04-01', value: 0 },
    ]);
  });
});

describe('Claude adapter', () => {
  it('sends the model’s own content back unchanged and tool results as one user turn', () => {
    const raw = [
      { type: 'thinking', thinking: '', signature: 'sig' },
      { type: 'tool_use', id: 't1', name: 'get_low_stock', input: {} },
    ];
    const messages = toMessages([
      { role: 'user', text: 'Hi' },
      { role: 'assistant', text: '', toolCalls: [], raw },
      { role: 'tool', results: [{ id: 't1', content: '{"variants":[]}', isError: false }] },
    ]);
    expect(messages[1]).toEqual({ role: 'assistant', content: raw });
    expect(messages[2]).toEqual({
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: 't1', content: '{"variants":[]}', is_error: false },
      ],
    });
  });

  it('prices calls in millionths of a dollar', () => {
    const usage = {
      inputTokens: 1000,
      outputTokens: 500,
      cacheReadTokens: 2000,
      cacheWriteTokens: 0,
    };
    // 1000 × $4 + 500 × $20 + 2000 × $0.20 per million tokens.
    expect(costMicros('claude-opus-5-5', usage)).toBe(14_400);
    expect(costMicros('unknown-model', usage)).toBeNull();
  });
});

describe('tools', () => {
  const noDb = {
    tx: {} as TenantTx,
    storeId: '00000000-0000-0000-0000-000000000001',
    allowSeed: true,
  };

  it('are all read-only lookups with closed schemas', () => {
    expect(TOOL_SPECS.map((t) => t.name).sort()).toEqual([
      'find_products',
      'get_best_sellers',
      'get_demand',
      'get_forecast',
      'get_low_stock',
      'get_sales_summary',
      'get_sales_trend',
    ]);
    for (const tool of TOOL_SPECS) {
      expect(tool.inputSchema['additionalProperties']).toBe(false);
      const properties = Object.keys(tool.inputSchema['properties'] ?? {});
      expect(properties.some((p) => /store/i.test(p))).toBe(false);
    }
  });

  it('refuse a store ID, unknown tools and bad ranges before touching the database', async () => {
    const other = await runTool(noDb, 'get_sales_summary', {
      from: '2026-03-01',
      to: '2026-03-31',
      storeId: '00000000-0000-0000-0000-000000000002',
    });
    expect(other.isError).toBe(true);
    expect(other.content).toMatch(/Invalid input/);
    expect((await runTool(noDb, 'update_price', {})).content).toMatch(/Unknown tool/);
    expect(
      (await runTool(noDb, 'get_sales_trend', { from: '2026-04-01', to: '2026-03-01' })).isError,
    ).toBe(true);
  });
});

describe('mock provider', () => {
  const question = `${CONTEXT_MARK} 2026-03-31 (Asia/Karachi). Answer in English.\n\nQuestion: `;

  it('looks up a summary, then answers from it', async () => {
    const mock = new MockProvider();
    const first = await mock.converse({
      system: '',
      tools: TOOL_SPECS,
      turns: [{ role: 'user', text: `${question}How did I do?` }],
    });
    expect(first.toolCalls[0]?.name).toBe('get_sales_summary');
    const second = await mock.converse({
      system: '',
      tools: TOOL_SPECS,
      turns: [
        { role: 'user', text: `${question}How did I do? [mock:fabricate]` },
        { role: 'assistant', text: '', toolCalls: first.toolCalls, raw: null },
        {
          role: 'tool',
          results: [
            {
              id: 'x',
              content: JSON.stringify({ ...facts[0], data: 'real sales' }),
              isError: false,
            },
          ],
        },
      ],
    });
    expect(second.text).toContain('Rs 1,250,000');
    expect(second.text).toContain(MOCK_MADE_UP_FIGURE);
  });
});
