import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ESLint } from 'eslint';
import { rtlClassRule } from '../eslint.config.js';
import { describe, expect, it } from 'vitest';
import en from '../messages/en.json';
import ur from '../messages/ur.json';
import { directionOf } from '../i18n/routing';
import { isDesignGalleryEnabled } from './design-gallery';
import { formatDate, formatMoney, formatNumber } from './format';
import { monthlySales, orders, summary, topProducts, weeklySales } from './sample-data';
import { parseTheme } from './theme';

const webRoot = resolve(import.meta.dirname, '..');

function flatten(value: unknown, prefix = ''): Map<string, string> {
  const result = new Map<string, string>();
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof child === 'string') result.set(path, child);
    else for (const [k, v] of flatten(child, path)) result.set(k, v);
  }
  return result;
}

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('translations', () => {
  const english = flatten(en);
  const urdu = flatten(ur);

  it('have the same keys in both languages', () => {
    expect([...urdu.keys()].sort()).toEqual([...english.keys()].sort());
  });

  it('have the same placeholders in both languages', () => {
    for (const [key, text] of english) {
      expect(placeholders(urdu.get(key) ?? ''), key).toEqual(placeholders(text));
    }
  });

  it('are actually written in Urdu', () => {
    for (const [key, text] of urdu) {
      expect(text, key).toMatch(/[؀-ۿ]/);
    }
  });
});

describe('formatting', () => {
  it('uses Western digits in both languages', () => {
    for (const locale of ['en', 'ur']) {
      expect(formatNumber(1234567, locale)).toBe('1,234,567');
      expect(formatMoney(1234567, locale)).toMatch(/1,234,567/);
      expect(formatDate(new Date('2026-11-05T12:00:00+05:00'), locale)).toMatch(/2026/);
    }
  });

  it('shows dates in Pakistan time whatever the server clock uses', () => {
    // 20:00 UTC on 4 November is already 5 November in Pakistan.
    expect(formatDate(new Date('2026-11-04T20:00:00Z'), 'en')).toMatch(/5/);
  });
});

describe('sample data', () => {
  it('adds up the same way on every page of the preview', () => {
    const weeks = weeklySales.reduce((sum, week) => sum + week.total, 0);
    const byProduct = topProducts.reduce((sum, product) => sum + product.total, 0);
    expect(weeks).toBe(summary.sales);
    expect(byProduct).toBe(summary.sales);
    expect(monthlySales.at(-1)?.total).toBe(summary.sales);
  });

  it('leaves pending and cancelled orders out of sales', () => {
    const everything = orders.reduce((sum, order) => sum + order.total, 0);
    const excluded = orders
      .filter((order) => order.status === 'orderPending' || order.status === 'orderCancelled')
      .reduce((sum, order) => sum + order.total, 0);
    expect(excluded).toBeGreaterThan(0);
    expect(summary.sales).toBe(everything - excluded);
  });
});

describe('small helpers', () => {
  it('sets direction from the language', () => {
    expect(directionOf('ur')).toBe('rtl');
    expect(directionOf('en')).toBe('ltr');
  });

  it('falls back to the device theme for an unknown cookie', () => {
    expect(parseTheme('dark')).toBe('dark');
    expect(parseTheme('<script>')).toBe('system');
    expect(parseTheme(undefined)).toBe('system');
  });

  it('keeps the gallery closed in production unless opened on purpose', () => {
    expect(isDesignGalleryEnabled({ NODE_ENV: 'production' })).toBe(false);
    expect(isDesignGalleryEnabled({ NODE_ENV: 'production', DESIGN_GALLERY: 'true' })).toBe(true);
    expect(isDesignGalleryEnabled({ NODE_ENV: 'development' })).toBe(true);
  });
});

describe('right-to-left safety', () => {
  it('has no physical left or right properties in the stylesheet', () => {
    const css = readFileSync(resolve(webRoot, 'app/globals.css'), 'utf8');
    expect(css).not.toMatch(
      /(^|[\s;{])(margin|padding|border)-(left|right)\b|(^|[\s;{])(left|right):|text-align:\s*(left|right)|float:\s*(left|right)/m,
    );
  });

  it('lint rejects physical classes and accepts logical ones', async () => {
    const physical = [
      'ml-2',
      'pr-4',
      'left-0',
      'text-right',
      'border-l',
      'rounded-tl-md',
      'md:mr-3',
    ];
    const logical = ['ms-2', 'pe-4', 'start-0', 'text-start', 'border-s', 'rounded-ss-md'];
    const element = (name: string) => `<div className="${name}" />`;
    const source = [...physical, ...logical].map(element).join('');

    // Only the rule under test. A full type-aware lint run is slow, and this checks the rule itself.
    const eslint = new ESLint({
      cwd: webRoot,
      overrideConfigFile: true,
      overrideConfig: [
        {
          files: ['**/*.jsx'],
          languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
          rules: { 'no-restricted-syntax': rtlClassRule },
        },
      ],
    });
    const [result] = await eslint.lintText(`export const Example = () => <>${source}</>;\n`, {
      filePath: resolve(webRoot, 'example.jsx'),
    });
    const flagged = (result?.messages ?? []).filter((m) => m.ruleId === 'no-restricted-syntax');

    expect(flagged).toHaveLength(physical.length);
  });
});
