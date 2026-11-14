import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AnalyticsSummary } from '@zewarhub/contracts';
import { DEMAND_WEIGHTS } from '@zewarhub/contracts';
import { describe, expect, it } from 'vitest';
import { runPieces, visualRuns, winAnsi } from './bidi.js';
import { createSummaryPdf } from './summary-pdf.js';

const kpis = {
  revenueMinor: 125_000_000,
  grossMinor: 130_000_000,
  refundsMinor: 5_000_000,
  orders: 84,
  averageOrderMinor: 1_488_095,
  itemsSold: 120,
  newCustomers: 31,
  returningCustomers: 12,
};

export const SAMPLE: AnalyticsSummary = {
  dataSource: 'SEED',
  currency: 'PKR',
  timezone: 'Asia/Karachi',
  today: '2026-03-31',
  range: { from: '2026-03-01', to: '2026-03-31' },
  previous: { from: '2026-01-29', to: '2026-02-28' },
  granularity: 'day',
  kpis,
  previousKpis: { ...kpis, revenueMinor: 100_000_000, orders: 84, refundsMinor: 0 },
  series: Array.from({ length: 31 }, (_, i) => ({
    start: `2026-03-${String(i + 1).padStart(2, '0')}`,
    revenueMinor: i === 9 ? -200_000 : (i % 7) * 900_000 + 300_000,
    orders: i % 5,
  })),
  bestSellers: {
    byUnits: [
      {
        productId: 'a',
        titleEn: 'Kundan jhumka',
        titleUr: 'کندن جھمکا',
        units: 40,
        salesMinor: 9_000_000,
      },
      {
        productId: 'b',
        titleEn: '22K bridal set =SUM(A1)',
        titleUr: null,
        units: 12,
        salesMinor: 80_000_000,
      },
    ],
    bySales: [
      {
        productId: 'b',
        titleEn: '22K bridal set',
        titleUr: 'بائیس قیراط برائیڈل سیٹ',
        units: 12,
        salesMinor: 80_000_000,
      },
    ],
  },
  mostDemanded: [
    {
      productId: 'a',
      titleEn: 'Kundan jhumka',
      titleUr: 'کندن جھمکا',
      views: 300,
      wishlists: 20,
      enquiries: 4,
      score: 380,
    },
  ],
  weights: DEMAND_WEIGHTS,
};

async function render(locale: 'en' | 'ur'): Promise<Buffer> {
  const doc = createSummaryPdf({
    summary: SAMPLE,
    storeName: locale === 'ur' ? 'نور جیولرز' : 'Noor Jewellers',
    locale,
    generatedAt: new Date('2026-04-01T09:30:00Z'),
  });
  const chunks: Buffer[] = [];
  for await (const chunk of doc) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

describe('visual runs', () => {
  const texts = (input: string, base: 'ltr' | 'rtl') => visualRuns(input, base).map((r) => r.text);

  it('keeps an English line in order', () => {
    expect(visualRuns('Revenue: Rs 1,250', 'ltr')).toEqual([
      { text: 'Revenue: Rs 1,250', rtl: false, arabicFont: false },
    ]);
  });

  it('puts the first Urdu word on the right and keeps a number left to right', () => {
    // Drawn from the left: the number, then the Urdu words with their colon, which the shaper
    // reverses into place.
    const runs = visualRuns('نئے گاہک: 12', 'rtl');
    expect(runs.map((r) => r.text)).toEqual(['12', 'نئے گاہک: ']);
    expect(runs.map((r) => r.rtl)).toEqual([false, true]);
  });

  it('orders a date range in an Urdu line from the right', () => {
    // Logical: "1 March 2026 – 31 March 2026". Visually the first date is on the right.
    expect(texts('1 مارچ 2026 – 31 مارچ 2026', 'rtl')).toEqual([
      '2026',
      ' مارچ ',
      '31',
      ' – ',
      '2026',
      ' مارچ ',
      '1',
    ]);
  });

  it('keeps signs and separators with their number', () => {
    expect(texts('اضافہ +12.5%', 'rtl')).toEqual(['+12.5%', 'اضافہ ']);
  });

  it('keeps an English title inside an Urdu line as one left-to-right run', () => {
    expect(texts('پروڈکٹ Gold ring 22K', 'rtl')).toEqual(['Gold ring 22K', 'پروڈکٹ ']);
  });

  it('puts an Urdu title inside an English line in its own right-to-left run', () => {
    const runs = visualRuns('Product: کندن جھمکا', 'ltr');
    expect(runs.map((r) => [r.text, r.rtl])).toEqual([
      ['Product: ', false],
      ['کندن جھمکا', true],
    ]);
  });

  it('drops explicit direction marks', () => {
    expect(texts('‏Rs 1,000', 'ltr').join('')).toBe('Rs 1,000');
  });
});

describe('run pieces', () => {
  it('draws the words of a right-to-left run in reverse, with the gaps between them', () => {
    expect(runPieces({ text: 'سیلز رپورٹ', rtl: true, arabicFont: true })).toEqual([
      { word: 'رپورٹ' },
      { spaces: 1 },
      { word: 'سیلز' },
    ]);
  });

  it('reverses punctuation that the shaper would leave alone', () => {
    expect(runPieces({ text: ' – ', rtl: true, arabicFont: false })).toEqual([
      { spaces: 1 },
      { word: '–' },
      { spaces: 1 },
    ]);
  });

  it('keeps Arabic-Indic digits in reading order after the shaper reverses them', () => {
    expect(runPieces({ text: '۱۲', rtl: false, arabicFont: true })).toEqual([{ word: '۲۱' }]);
  });

  it('replaces characters the standard fonts cannot show', () => {
    expect(winAnsi('Ring – 22K 💍')).toBe('Ring – 22K ?');
  });
});

describe('summary PDF', () => {
  it.each(['en', 'ur'] as const)('renders a %s report', async (locale) => {
    const bytes = await render(locale);
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    // Small enough to build in memory per job; the fonts are subset to the glyphs used.
    expect(bytes.length).toBeLessThan(200_000);
    if (process.env['PDF_OUT'])
      writeFileSync(join(process.env['PDF_OUT'], `summary-${locale}.pdf`), bytes);
  });
});
