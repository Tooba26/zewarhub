import { describe, expect, it } from 'vitest';
import {
  checkImport,
  csvCell,
  CsvSyntaxError,
  IMPORT_TEMPLATE_ROWS,
  parseCsv,
  toCsv,
  type CheckedRow,
  type ImportCheckContext,
} from './imports.js';

const both = ['FINE_JEWELLERY', 'ARTIFICIAL_JEWELLERY'] as const;
const context: ImportCheckContext = {
  allowedTypes: [...both],
  categories: [
    { id: 'c-rings', slug: 'rings', nameEn: 'Rings', productTypes: [...both] },
    { id: 'c-ear', slug: 'earrings', nameEn: 'Earrings', productTypes: [...both] },
    { id: 'c-wall', slug: 'wall-art', nameEn: 'Wall art', productTypes: ['HANDMADE_ART'] },
  ],
};

const HEADER =
  'product_ref,type,title_en,category,sku,price,stock,metal,purity,net_weight_g,gross_weight_g,plating';

function check(lines: string[]): CheckedRow[] {
  const result = checkImport(parseCsv([HEADER, ...lines].join('\n')), context);
  if ('problem' in result) throw new Error(result.problem.kind);
  return result.rows;
}
const codes = (row: CheckedRow | undefined) =>
  row?.errors.map((e) => `${e.column ?? '-'}:${e.code}`);

describe('CSV reading', () => {
  it('reads quotes, doubled quotes, line breaks inside quotes and CRLF', () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\r\n"two\nlines",z')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['two\nlines', 'z'],
    ]);
  });

  it('drops a byte-order mark and blank lines, and keeps Urdu intact', () => {
    expect(parseCsv('﻿title_ur\n\nکنگن\n')).toEqual([['title_ur'], ['کنگن']]);
  });

  it('reports an unclosed quote', () => {
    expect(() => parseCsv('a\n"open')).toThrow(CsvSyntaxError);
  });

  it('writes cells that cannot run as spreadsheet formulas', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+92 300')).toBe("'+92 300");
    expect(csvCell('-5')).toBe("'-5");
    expect(csvCell('plain')).toBe('plain');
    expect(toCsv([['a', 'b,c']])).toBe('a,"b,c"\r\n');
  });

  it('ships a template that passes its own checks', () => {
    const result = checkImport(IMPORT_TEMPLATE_ROWS, context);
    expect('rows' in result && result.rows.every((r) => r.errors.length === 0)).toBe(true);
  });
});

describe('import checks', () => {
  it('refuses files without the required columns, unknown columns or too many rows', () => {
    expect(checkImport(parseCsv('sku\nA'), context)).toEqual({
      problem: { kind: 'MISSING_COLUMNS', columns: ['type', 'title_en'] },
    });
    expect(checkImport(parseCsv('type,title_en,sku,colour\na,b,c,d'), context)).toEqual({
      problem: { kind: 'UNKNOWN_COLUMNS', columns: ['colour'] },
    });
    expect(checkImport(parseCsv(HEADER), context)).toEqual({ problem: { kind: 'EMPTY' } });
    const many = [HEADER, ...Array.from({ length: 501 }, (_, i) => `,fine,Ring,,S${String(i)}`)];
    expect(checkImport(parseCsv(many.join('\n')), context)).toEqual({
      problem: { kind: 'TOO_MANY_ROWS', max: 500 },
    });
  });

  it('reads a good fine jewellery row into paisa, milligrams and fineness', () => {
    const [row] = check(['r1,Fine,Bridal ring,rings,rng-1,"41,200.50",3,gold,22k,4.21,5,']);
    expect(row?.errors).toEqual([]);
    expect(row?.product).toMatchObject({
      productType: 'FINE_JEWELLERY',
      categoryId: 'c-rings',
      jewellery: { metal: 'GOLD', fineness: 916 },
    });
    expect(row?.variant).toMatchObject({
      sku: 'RNG-1',
      priceMinor: 4_120_050,
      stock: 3,
      netWeightMg: 4210,
      grossWeightMg: 5000,
    });
  });

  it('groups rows by product reference into variants of one product', () => {
    const rows = check([
      'set,artificial,Jhumka,earrings,J-S,100,1,,,,,gold',
      'set,,,,J-M,120,1,,,,,',
      'set,artificial,Jhumka,,J-L,140,1,,,,,',
    ]);
    expect(rows.map((r) => r.errors)).toEqual([[], [], []]);
    expect(rows[0]?.product?.productType).toBe('ARTIFICIAL_JEWELLERY');
    expect(rows[1]?.product).toBeNull();
  });

  it('marks every row of a product when one of its rows is wrong', () => {
    const rows = check([
      'set,artificial,Jhumka,earrings,J-S,100,1,,,,,',
      'set,artificial,Different,,J-M,abc,1,,,,,',
    ]);
    expect(codes(rows[1])).toEqual(['title_en:GROUP_MISMATCH', 'price:INVALID']);
    expect(codes(rows[0])).toEqual(['-:GROUP_HAS_ERRORS']);
  });

  it('explains each kind of mistake', () => {
    const rows = check([
      ',jewels,X,,A1,,,,,,,',
      ',handmade,Wall hanging,,A2,,,,,,,',
      ',artificial,Ring,wall-art,A3,,,,,,,',
      ',artificial,Ring,bracelets,A4,,,gold,,,,',
      ',fine,Ring,rings,A5,,-1,,,6,5,',
      ',fine,Ring,rings,A5,,,,,,,',
      ',fine,,rings,bad sku!,,,,,,,',
    ]);
    expect(codes(rows[0])).toEqual(['type:UNKNOWN_TYPE', 'title_en:INVALID']);
    expect(codes(rows[1])).toEqual(['type:TYPE_NOT_ALLOWED']);
    expect(codes(rows[2])).toEqual(['category:CATEGORY_TYPE']);
    expect(codes(rows[3])).toEqual(['metal:WRONG_TYPE_FIELD', 'category:UNKNOWN_CATEGORY']);
    expect(codes(rows[4])).toEqual(['net_weight_g:NET_OVER_GROSS', 'stock:INVALID']);
    expect(codes(rows[5])).toEqual(['sku:DUPLICATE_SKU']);
    expect(codes(rows[6])).toEqual(['sku:INVALID', 'title_en:REQUIRED']);
  });
});
