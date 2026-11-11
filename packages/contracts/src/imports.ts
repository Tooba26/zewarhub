import { z } from 'zod';
import {
  BASE_MATERIALS,
  MAX_PRICE_MINOR,
  MAX_WEIGHT_MG,
  METALS,
  normaliseTag,
  PLATINGS,
  PURITY_PRESETS,
  SKU_PATTERN,
  type BaseMaterial,
  type Metal,
  type Plating,
} from './catalog.js';
import type { StoreType } from './stores.js';

// ---- Limits ---------------------------------------------------------------------------------------

export const MAX_IMPORT_BYTES = 1024 * 1024;
export const MAX_IMPORT_ROWS = 500;
export const MAX_VARIANTS_PER_IMPORTED_PRODUCT = 50;
export const MAX_IMPORT_STOCK = 1_000_000;

/**
 * One row per variant. Rows that share a `product_ref` become one product; the product's own
 * columns are read from its first row. Without a reference, each row is a product of its own.
 */
export const IMPORT_COLUMNS = [
  'product_ref',
  'type',
  'title_en',
  'title_ur',
  'description_en',
  'description_ur',
  'category',
  'tags',
  'variant_label',
  'sku',
  'price',
  'size',
  'gross_weight_g',
  'net_weight_g',
  'stock',
  'low_stock_level',
  'metal',
  'purity',
  'hallmark',
  'base_material',
  'plating',
  'stones',
  'material',
  'maker',
  'technique',
  'length_mm',
  'width_mm',
  'height_mm',
] as const;
export type ImportColumn = (typeof IMPORT_COLUMNS)[number];

export const REQUIRED_COLUMNS: readonly ImportColumn[] = ['type', 'title_en', 'sku'];

/** Columns describing the product rather than one variant of it. */
export const PRODUCT_COLUMNS: readonly ImportColumn[] = [
  'type',
  'title_en',
  'title_ur',
  'description_en',
  'description_ur',
  'category',
  'tags',
  'metal',
  'purity',
  'hallmark',
  'base_material',
  'plating',
  'stones',
  'material',
  'maker',
  'technique',
  'length_mm',
  'width_mm',
  'height_mm',
];

const TYPE_COLUMNS: Record<StoreType, readonly ImportColumn[]> = {
  FINE_JEWELLERY: ['metal', 'purity', 'hallmark'],
  ARTIFICIAL_JEWELLERY: ['base_material', 'plating', 'stones'],
  HANDMADE_ART: ['material', 'maker', 'technique', 'length_mm', 'width_mm', 'height_mm'],
};

export const IMPORT_ERROR_CODES = [
  'REQUIRED',
  'INVALID',
  'TOO_LONG',
  'UNKNOWN_TYPE',
  'TYPE_NOT_ALLOWED',
  'UNKNOWN_CATEGORY',
  'CATEGORY_TYPE',
  'WRONG_TYPE_FIELD',
  'NET_OVER_GROSS',
  'DUPLICATE_SKU',
  'GROUP_MISMATCH',
  'GROUP_TOO_LARGE',
  'GROUP_HAS_ERRORS',
  'PARTLY_EXISTS',
] as const;
export type ImportErrorCode = (typeof IMPORT_ERROR_CODES)[number];

export const importErrorSchema = z.object({
  column: z.string().nullable(),
  code: z.enum(IMPORT_ERROR_CODES),
});
export type ImportError = z.infer<typeof importErrorSchema>;

/** English text for the downloadable error file. The screens translate the codes. */
export const IMPORT_ERROR_TEXT: Record<ImportErrorCode, string> = {
  REQUIRED: 'Required',
  INVALID: 'Not a valid value',
  TOO_LONG: 'Too long',
  UNKNOWN_TYPE: 'Use fine, artificial or handmade',
  TYPE_NOT_ALLOWED: 'Your store does not sell this type',
  UNKNOWN_CATEGORY: 'No such category',
  CATEGORY_TYPE: 'This category does not suit the type',
  WRONG_TYPE_FIELD: 'This column does not apply to the type',
  NET_OVER_GROSS: 'Net weight is more than gross weight',
  DUPLICATE_SKU: 'This SKU appears more than once in the file',
  GROUP_MISMATCH: 'Differs from the first row of this product',
  GROUP_TOO_LARGE: 'More than 50 variants for one product',
  GROUP_HAS_ERRORS: 'Another row of this product has errors',
  PARTLY_EXISTS: 'Some SKUs of this product are already in your catalog',
};

// ---- CSV ------------------------------------------------------------------------------------------

export class CsvSyntaxError extends Error {
  constructor(readonly line: number) {
    super(`Unclosed quote starting on line ${String(line)}`);
    this.name = 'CsvSyntaxError';
  }
}

/**
 * Reads RFC 4180 CSV: commas, double-quoted fields with doubled quotes inside, and CRLF or LF line
 * ends. A byte-order mark is dropped, so files saved by Excel read the same as any other.
 */
export function parseCsv(text: string): string[][] {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let quoteLine = 1;
  let line = 1;
  for (let i = 0; i < source.length; i += 1) {
    const c = source.charAt(i);
    if (quoted) {
      if (c === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        if (c === '\n') line += 1;
        field += c;
      }
      continue;
    }
    if (c === '"' && field.length === 0) {
      quoted = true;
      quoteLine = line;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      line += 1;
    } else {
      field += c;
    }
  }
  if (quoted) throw new CsvSyntaxError(quoteLine);
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  // Blank lines carry nothing.
  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

/**
 * One CSV cell, quoted when needed. A cell that a spreadsheet would run as a formula gets a leading
 * apostrophe, so an exported file can never execute anything (OWASP CSV injection).
 */
export function csvCell(value: string | number | null | undefined): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const toCsv = (rows: (string | number | null | undefined)[][]) =>
  `${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;

export const IMPORT_TEMPLATE_ROWS: string[][] = [
  [...IMPORT_COLUMNS],
  [
    'jhumka-01',
    'artificial',
    'Kundan jhumka',
    '',
    'Gold-plated kundan jhumkas with pearl drops, light enough for all-day wear.',
    '',
    'earrings',
    'kundan; bridal',
    'Small',
    'JH-01-S',
    '4500',
    '',
    '',
    '',
    '10',
    '2',
    '',
    '',
    '',
    'BRASS',
    'GOLD',
    'Kundan stones, pearls',
    '',
    '',
    '',
    '',
    '',
    '',
  ],
];

// ---- Checking rows --------------------------------------------------------------------------------

export interface ImportCategory {
  id: string;
  slug: string;
  nameEn: string;
  productTypes: StoreType[];
}

export interface ParsedProduct {
  productType: StoreType;
  titleEn: string;
  titleUr: string | null;
  descriptionEn: string | null;
  descriptionUr: string | null;
  categoryId: string | null;
  tags: string[];
  jewellery: { metal: Metal | null; fineness: number | null; hallmark: string | null };
  artificial: { baseMaterial: BaseMaterial | null; plating: Plating | null; stones: string | null };
  artifact: {
    material: string | null;
    maker: string | null;
    technique: string | null;
    lengthMm: number | null;
    widthMm: number | null;
    heightMm: number | null;
  };
}

export interface ParsedVariant {
  label: string | null;
  sku: string;
  priceMinor: number;
  size: string | null;
  grossWeightMg: number | null;
  netWeightMg: number | null;
  stock: number;
  lowThreshold: number | null;
}

export interface CheckedRow {
  rowNumber: number;
  productRef: string;
  sku: string | null;
  raw: Record<string, string>;
  errors: ImportError[];
  /** Present on the first row of each product. */
  product: ParsedProduct | null;
  variant: ParsedVariant | null;
}

export interface ImportCheckContext {
  allowedTypes: readonly StoreType[];
  categories: readonly ImportCategory[];
}

export type HeaderProblem =
  | { kind: 'EMPTY' }
  | { kind: 'TOO_MANY_ROWS'; max: number }
  | { kind: 'MISSING_COLUMNS'; columns: string[] }
  | { kind: 'UNKNOWN_COLUMNS'; columns: string[] }
  | { kind: 'SYNTAX'; line: number };

const word = (value: string) =>
  value
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');

const TYPE_WORDS: Record<string, StoreType> = {
  FINE: 'FINE_JEWELLERY',
  FINE_JEWELLERY: 'FINE_JEWELLERY',
  FINE_JEWELRY: 'FINE_JEWELLERY',
  ARTIFICIAL: 'ARTIFICIAL_JEWELLERY',
  ARTIFICIAL_JEWELLERY: 'ARTIFICIAL_JEWELLERY',
  ARTIFICIAL_JEWELRY: 'ARTIFICIAL_JEWELLERY',
  HANDMADE: 'HANDMADE_ART',
  HANDMADE_ART: 'HANDMADE_ART',
};

/** Rupees with up to two decimals, commas allowed, into paisa. */
function money(text: string): number | null {
  const clean = text.replace(/[,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const minor = Math.round(Number(clean) * 100);
  return minor <= MAX_PRICE_MINOR ? minor : null;
}

function grams(text: string): number | null {
  if (!/^\d+(\.\d{1,3})?$/.test(text)) return null;
  const mg = Math.round(Number(text) * 1000);
  return mg <= MAX_WEIGHT_MG ? mg : null;
}

function whole(text: string, max: number): number | null {
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return n <= max ? n : null;
}

/** A fineness such as 916, or a gold karat such as 22K. */
function purity(text: string, metal: Metal | null): number | null {
  const label = text.trim().toUpperCase().replace(/\s+/g, '').replace(/KT$/, 'K');
  const preset = PURITY_PRESETS.find(
    (p) => p.label === label && (metal === null || p.metal === metal),
  );
  if (preset) return preset.fineness;
  return whole(label, 999) || null;
}

/**
 * Checks every row against the catalog rules before anything is saved. The caller supplies what
 * depends on the store: its product types, the categories, and which SKUs it already has.
 */
export function checkImport(
  table: string[][],
  context: ImportCheckContext,
): { problem: HeaderProblem } | { rows: CheckedRow[] } {
  const [header, ...body] = table;
  if (!header || body.length === 0) return { problem: { kind: 'EMPTY' } };
  if (body.length > MAX_IMPORT_ROWS) {
    return { problem: { kind: 'TOO_MANY_ROWS', max: MAX_IMPORT_ROWS } };
  }
  const names = header.map((h) => h.trim().toLowerCase());
  const unknown = names.filter((n) => n && !(IMPORT_COLUMNS as readonly string[]).includes(n));
  if (unknown.length > 0) return { problem: { kind: 'UNKNOWN_COLUMNS', columns: unknown } };
  const missing = REQUIRED_COLUMNS.filter((c) => !names.includes(c));
  if (missing.length > 0) return { problem: { kind: 'MISSING_COLUMNS', columns: [...missing] } };

  const firstOf = new Map<string, CheckedRow>();
  const skuRows = new Map<string, number>();
  const rows: CheckedRow[] = body.map((cells, index) => {
    const raw: Record<string, string> = {};
    names.forEach((name, i) => {
      if (name) raw[name] = (cells[i] ?? '').trim();
    });
    const get = (c: ImportColumn) => raw[c] ?? '';
    const errors: ImportError[] = [];
    const fail = (column: ImportColumn | null, code: ImportErrorCode) => {
      errors.push({ column, code });
    };
    const textOf = (c: ImportColumn, max: number, required = false): string | null => {
      const value = get(c);
      if (!value) {
        if (required) fail(c, 'REQUIRED');
        return null;
      }
      if (value.length > max) fail(c, 'TOO_LONG');
      return value.slice(0, max);
    };

    const skuText = get('sku').toUpperCase();
    let sku: string | null = null;
    if (!skuText) fail('sku', 'REQUIRED');
    else if (!SKU_PATTERN.test(skuText)) fail('sku', 'INVALID');
    else sku = skuText;
    if (sku) {
      if (skuRows.has(sku)) fail('sku', 'DUPLICATE_SKU');
      else skuRows.set(sku, index + 2);
    }

    const productRef = get('product_ref') || sku || `row-${String(index + 2)}`;
    const first = firstOf.get(productRef);
    const row: CheckedRow = {
      rowNumber: index + 2,
      productRef,
      sku,
      raw,
      errors,
      product: null,
      variant: null,
    };

    if (first) {
      // Later rows may repeat the product's columns, but must not contradict them.
      for (const c of PRODUCT_COLUMNS) {
        const value = get(c);
        if (value && value !== (first.raw[c] ?? '')) fail(c, 'GROUP_MISMATCH');
      }
    } else {
      firstOf.set(productRef, row);
      const typeWord = TYPE_WORDS[word(get('type'))];
      if (!get('type')) fail('type', 'REQUIRED');
      else if (!typeWord) fail('type', 'UNKNOWN_TYPE');
      else if (!context.allowedTypes.includes(typeWord)) fail('type', 'TYPE_NOT_ALLOWED');
      const type = typeWord ?? null;

      if (type) {
        for (const [other, columns] of Object.entries(TYPE_COLUMNS)) {
          if (other === type) continue;
          for (const c of columns) if (get(c)) fail(c, 'WRONG_TYPE_FIELD');
        }
      }

      let categoryId: string | null = null;
      const categoryText = get('category').toLowerCase();
      if (categoryText) {
        const category = context.categories.find(
          (c) => c.slug === categoryText || c.nameEn.toLowerCase() === categoryText,
        );
        if (!category) fail('category', 'UNKNOWN_CATEGORY');
        else if (type && !category.productTypes.includes(type)) fail('category', 'CATEGORY_TYPE');
        else categoryId = category.id;
      }

      const enumOf = <T extends string>(c: ImportColumn, values: readonly T[]): T | null => {
        const value = get(c);
        if (!value) return null;
        const found = values.find((v) => v === word(value));
        if (!found) fail(c, 'INVALID');
        return found ?? null;
      };
      const mmOf = (c: ImportColumn) => {
        const value = get(c);
        if (!value) return null;
        const n = whole(value, 100_000);
        if (n === null) fail(c, 'INVALID');
        return n;
      };
      const metal = enumOf('metal', METALS);
      let fineness: number | null = null;
      if (get('purity')) {
        fineness = purity(get('purity'), metal);
        if (fineness === null) fail('purity', 'INVALID');
      }

      const tags = [
        ...new Set(
          get('tags')
            .split(/[;|]/)
            .map(normaliseTag)
            .filter((t) => t.length > 0),
        ),
      ].slice(0, 20);

      const titleEn = textOf('title_en', 140, true);
      if (titleEn !== null && titleEn.length < 2) fail('title_en', 'INVALID');

      row.product = type
        ? {
            productType: type,
            titleEn: titleEn ?? '',
            titleUr: textOf('title_ur', 140),
            descriptionEn: textOf('description_en', 5000),
            descriptionUr: textOf('description_ur', 5000),
            categoryId,
            tags,
            jewellery: { metal, fineness, hallmark: textOf('hallmark', 120) },
            artificial: {
              baseMaterial: enumOf('base_material', BASE_MATERIALS),
              plating: enumOf('plating', PLATINGS),
              stones: textOf('stones', 200),
            },
            artifact: {
              material: textOf('material', 120),
              maker: textOf('maker', 120),
              technique: textOf('technique', 120),
              lengthMm: mmOf('length_mm'),
              widthMm: mmOf('width_mm'),
              heightMm: mmOf('height_mm'),
            },
          }
        : null;
    }

    const priceText = get('price');
    let priceMinor = 0;
    if (priceText) {
      const parsed = money(priceText);
      if (parsed === null) fail('price', 'INVALID');
      else priceMinor = parsed;
    }
    const weight = (c: ImportColumn) => {
      const value = get(c);
      if (!value) return null;
      const mg = grams(value);
      if (mg === null) fail(c, 'INVALID');
      return mg;
    };
    const grossWeightMg = weight('gross_weight_g');
    const netWeightMg = weight('net_weight_g');
    if (grossWeightMg !== null && netWeightMg !== null && netWeightMg > grossWeightMg) {
      fail('net_weight_g', 'NET_OVER_GROSS');
    }
    let stock = 0;
    if (get('stock')) {
      const n = whole(get('stock'), MAX_IMPORT_STOCK);
      if (n === null) fail('stock', 'INVALID');
      else stock = n;
    }
    let lowThreshold: number | null = null;
    if (get('low_stock_level')) {
      lowThreshold = whole(get('low_stock_level'), MAX_IMPORT_STOCK);
      if (lowThreshold === null) fail('low_stock_level', 'INVALID');
    }
    if (sku) {
      row.variant = {
        label: textOf('variant_label', 60),
        sku,
        priceMinor,
        size: textOf('size', 30),
        grossWeightMg,
        netWeightMg,
        stock,
        lowThreshold,
      };
    }
    return row;
  });

  // A product is created whole or not at all.
  const groups = new Map<string, CheckedRow[]>();
  for (const row of rows) groups.set(row.productRef, [...(groups.get(row.productRef) ?? []), row]);
  for (const group of groups.values()) {
    if (group.length > MAX_VARIANTS_PER_IMPORTED_PRODUCT) {
      for (const row of group) row.errors.push({ column: 'product_ref', code: 'GROUP_TOO_LARGE' });
    }
    if (group.some((r) => r.errors.length > 0)) {
      for (const row of group) {
        if (row.errors.length === 0) row.errors.push({ column: null, code: 'GROUP_HAS_ERRORS' });
      }
    }
  }
  return { rows };
}

// ---- Reports --------------------------------------------------------------------------------------

export const CSV_ROW_STATUSES = ['VALID', 'INVALID', 'EXISTING', 'CREATED', 'SKIPPED'] as const;
export type CsvRowStatus = (typeof CSV_ROW_STATUSES)[number];

export const importRowSchema = z.object({
  rowNumber: z.number().int(),
  productRef: z.string(),
  sku: z.string().nullable(),
  title: z.string().nullable(),
  status: z.enum(CSV_ROW_STATUSES),
  errors: z.array(importErrorSchema),
  productId: z.uuid().nullable(),
});
export type ImportRow = z.infer<typeof importRowSchema>;

export const importReportSchema = z.object({
  id: z.uuid(),
  fileName: z.string(),
  status: z.enum(['VALIDATED', 'COMMITTED']),
  totalRows: z.number().int(),
  counts: z.record(z.enum(CSV_ROW_STATUSES), z.number().int()),
  /** Products the valid rows will create. */
  productsToCreate: z.number().int(),
  createdProducts: z.number().int(),
  rows: z.array(importRowSchema),
  createdAt: z.iso.datetime(),
  committedAt: z.iso.datetime().nullable(),
});
export type ImportReport = z.infer<typeof importReportSchema>;

export const importFileNameSchema = z.string().trim().min(1).max(200);
