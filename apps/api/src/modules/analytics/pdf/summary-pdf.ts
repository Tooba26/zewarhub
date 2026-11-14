import { fileURLToPath } from 'node:url';
import type { AnalyticsKpis, AnalyticsSummary } from '@zewarhub/contracts';
import PDFDocument from 'pdfkit';
import {
  directionOf,
  needsArabicFont,
  runPieces,
  visualRuns,
  winAnsi,
  type Direction,
} from './bidi.js';
import { reportCopy, type ReportCopy } from './report-copy.js';

const FONT_DIR = fileURLToPath(new URL('../../../../assets/fonts/', import.meta.url));

const PAGE = { width: 595.28, height: 841.89, margin: 40 };
const CONTENT = PAGE.width - PAGE.margin * 2;
const BOTTOM = PAGE.height - 56;

const COLOR = {
  ink: '#1f1a17',
  muted: '#6b625b',
  line: '#e4ddd4',
  accent: '#9a6b1f',
  bar: '#b8860b',
  up: '#2e7d4f',
  down: '#b3261e',
  demoFill: '#fff4dc',
  demoEdge: '#e0b45a',
  tileFill: '#faf7f2',
};

export interface SummaryPdfInput {
  summary: AnalyticsSummary;
  storeName: string;
  locale: 'en' | 'ur';
  generatedAt: Date;
}

type Align = 'start' | 'end' | 'center';

interface TextStyle {
  size: number;
  bold?: boolean;
  color?: string;
  align?: Align;
  /** Takes its reading direction from its own first letter, like `dir="auto"`: for data. */
  auto?: boolean;
}

/**
 * Writes text in a box measured from the line's starting edge: the left in English, the right in
 * Urdu, so one layout serves both directions. Lines never wrap; anything too long is shortened.
 */
class Writer {
  readonly dir: Direction;

  constructor(
    readonly doc: PDFKit.PDFDocument,
    locale: 'en' | 'ur',
  ) {
    this.dir = locale === 'ur' ? 'rtl' : 'ltr';
  }

  /** Physical left edge of a box that starts `x` from the line's starting edge. */
  left(x: number, width: number): number {
    return this.dir === 'rtl' ? PAGE.width - PAGE.margin - x - width : PAGE.margin + x;
  }

  private font(arabic: boolean, bold: boolean) {
    if (arabic) return bold ? 'naskh-bold' : 'naskh';
    return bold ? 'Helvetica-Bold' : 'Helvetica';
  }

  private pieces(text: string, style: TextStyle) {
    const out: { font: string; value: string; width: number }[] = [];
    const dir = style.auto ? directionOf(text, this.dir) : this.dir;
    for (const run of visualRuns(text, dir)) {
      const runFont = this.font(run.arabicFont, style.bold ?? false);
      const space = this.doc.font(runFont).fontSize(style.size).widthOfString(' ');
      for (const piece of runPieces(run)) {
        if ('spaces' in piece) {
          out.push({ font: runFont, value: '', width: space * piece.spaces });
          continue;
        }
        // Symbols such as "×" or "=" are only in the Latin font, even inside an Urdu run.
        const arabic = needsArabicFont(piece.word);
        const font = this.font(arabic, style.bold ?? false);
        const value = arabic ? piece.word : winAnsi(piece.word);
        out.push({
          font,
          value,
          width: this.doc.font(font).fontSize(style.size).widthOfString(value),
        });
      }
    }
    return out;
  }

  width(text: string, style: TextStyle): number {
    return this.pieces(text, style).reduce((sum, p) => sum + p.width, 0);
  }

  /** Shortens text with an ellipsis until it fits. */
  fit(text: string, max: number, style: TextStyle): string {
    if (this.width(text, style) <= max) return text;
    const chars = Array.from(text);
    let low = 0;
    let high = chars.length;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (this.width(`${chars.slice(0, mid).join('')}…`, style) <= max) low = mid;
      else high = mid - 1;
    }
    return `${chars.slice(0, low).join('').trimEnd()}…`;
  }

  /** `baseline` is the y of the text's baseline. */
  text(text: string, x: number, baseline: number, width: number, style: TextStyle): void {
    const pieces = this.pieces(this.fit(text, width, style), style);
    const total = pieces.reduce((sum, p) => sum + p.width, 0);
    const left = this.left(x, width);
    const align = style.align ?? 'start';
    const startsLeft = (align === 'start') === (this.dir === 'ltr');
    let cursor =
      align === 'center' ? left + (width - total) / 2 : startsLeft ? left : left + width - total;
    this.doc.fillColor(style.color ?? COLOR.ink);
    for (const piece of pieces) {
      if (piece.value) {
        this.doc
          .font(piece.font)
          .fontSize(style.size)
          .text(piece.value, cursor, baseline, { lineBreak: false, baseline: 'alphabetic' });
      }
      cursor += piece.width;
    }
  }

  rule(y: number): void {
    this.doc
      .moveTo(PAGE.margin, y)
      .lineTo(PAGE.width - PAGE.margin, y)
      .lineWidth(0.6)
      .strokeColor(COLOR.line)
      .stroke();
  }
}

const CONTROLS = /[\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069]/g;

function formats(locale: 'en' | 'ur', currency: string) {
  const money = new Intl.NumberFormat('en-PK', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  });
  const count = new Intl.NumberFormat('en-PK');
  const day = new Intl.DateTimeFormat(locale === 'ur' ? 'ur-PK' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
    numberingSystem: 'latn',
  });
  return {
    // Amounts are whole units: paisa are not shown in reports.
    money: (minor: number) => money.format(Math.round(minor / 100)).replace(CONTROLS, ''),
    count: (n: number) => count.format(n),
    day: (iso: string) => day.format(new Date(`${iso}T00:00:00Z`)).replace(CONTROLS, ''),
  };
}

function change(copy: ReportCopy, current: number, previous: number) {
  if (previous === 0) {
    return current === 0
      ? { text: copy.noChange, color: COLOR.muted }
      : { text: copy.newFigure, color: COLOR.up };
  }
  const pct = ((current - previous) / Math.abs(previous)) * 100;
  if (Math.abs(pct) < 0.05) return { text: copy.noChange, color: COLOR.muted };
  const sign = pct > 0 ? '+' : '-';
  return {
    text: `${sign}${Math.abs(pct).toFixed(1)}%`,
    color: pct > 0 ? COLOR.up : COLOR.down,
  };
}

/**
 * The summary report as a PDF stream: the same figures as the dashboard, laid out right to left in
 * Urdu. Pages are kept until the end only so page numbers can be written; a report is a few pages.
 */
export function createSummaryPdf(input: SummaryPdfInput): PDFKit.PDFDocument {
  const { summary, locale } = input;
  const copy = reportCopy(locale);
  const f = formats(locale, summary.currency);
  const doc = new PDFDocument({
    size: 'A4',
    margin: PAGE.margin,
    bufferPages: true,
    info: {
      Title: `${copy.title} – ${input.storeName}`,
      Producer: 'ZewarHub',
      Creator: 'ZewarHub',
    },
  });
  doc.registerFont('naskh', `${FONT_DIR}NotoNaskhArabic-Regular.ttf`);
  doc.registerFont('naskh-bold', `${FONT_DIR}NotoNaskhArabic-Bold.ttf`);
  const w = new Writer(doc, locale);
  let y = PAGE.margin;

  const ensure = (needed: number) => {
    if (y + needed <= BOTTOM) return;
    doc.addPage();
    y = PAGE.margin;
  };

  // ---- Heading ----
  w.text('ZewarHub', 0, y + 10, CONTENT, { size: 9, bold: true, color: COLOR.accent });
  w.text(copy.title, 0, y + 34, CONTENT, { size: 20, bold: true });
  w.text(input.storeName, 0, y + 54, CONTENT, { size: 12, color: COLOR.muted });
  y += 70;
  const period = `${copy.period}: ${f.day(summary.range.from)} – ${f.day(summary.range.to)}`;
  w.text(period, 0, y, CONTENT, { size: 9.5 });
  const generated = `${copy.generated}: ${input.generatedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  w.text(generated, 0, y, CONTENT, { size: 8.5, color: COLOR.muted, align: 'end' });
  y += 14;
  w.text(`${copy.timezone}: ${summary.timezone}`, 0, y, CONTENT, {
    size: 8.5,
    color: COLOR.muted,
  });
  y += 12;

  // ---- Demo banner ----
  if (summary.dataSource === 'SEED') {
    doc
      .roundedRect(PAGE.margin, y, CONTENT, 40, 6)
      .lineWidth(0.8)
      .fillAndStroke(COLOR.demoFill, COLOR.demoEdge);
    w.text(copy.demoTitle, 12, y + 16, CONTENT - 24, { size: 10, bold: true });
    w.text(copy.demoBody, 12, y + 31, CONTENT - 24, { size: 8.5, color: COLOR.muted });
    y += 52;
  } else {
    y += 8;
  }

  if (!summary.dataSource) {
    w.text(copy.noData, 0, y + 20, CONTENT, { size: 11, color: COLOR.muted });
    y += 40;
  } else {
    y = kpiGrid(w, copy, f, summary.kpis, summary.previousKpis, y);
    w.text(
      `${copy.versusPrevious}: ${f.day(summary.previous.from)} – ${f.day(summary.previous.to)}`,
      0,
      y + 12,
      CONTENT,
      { size: 8, color: COLOR.muted },
    );
    y += 22;

    ensure(190);
    y = revenueChart(w, copy, f, summary, y);

    const productTable = (
      title: string,
      rows: { titleEn: string; titleUr: string | null; units: number; salesMinor: number }[],
    ) => {
      ensure(60);
      y = tableHeading(w, title, y);
      const columns = [
        { label: copy.columns.rank, width: 24 },
        { label: copy.columns.product, width: CONTENT - 24 - 80 - 110 },
        { label: copy.columns.units, width: 80, align: 'end' as const },
        { label: copy.columns.sales, width: 110, align: 'end' as const },
      ];
      y = tableRow(
        w,
        columns,
        columns.map((c) => c.label),
        y,
        true,
      );
      rows.forEach((row, index) => {
        ensure(18);
        y = tableRow(
          w,
          columns,
          [
            String(index + 1),
            productTitle(row, locale, copy),
            f.count(row.units),
            f.money(row.salesMinor),
          ],
          y,
          false,
        );
      });
      y += 10;
    };
    productTable(copy.bestByUnits, summary.bestSellers.byUnits);
    productTable(copy.bestBySales, summary.bestSellers.bySales);

    ensure(60);
    y = tableHeading(w, copy.mostDemanded, y);
    const demandColumns = [
      { label: copy.columns.rank, width: 24 },
      { label: copy.columns.product, width: CONTENT - 24 - 4 * 64 },
      { label: copy.columns.views, width: 64, align: 'end' as const },
      { label: copy.columns.wishlists, width: 64, align: 'end' as const },
      { label: copy.columns.enquiries, width: 64, align: 'end' as const },
      { label: copy.columns.score, width: 64, align: 'end' as const },
    ];
    y = tableRow(
      w,
      demandColumns,
      demandColumns.map((c) => c.label),
      y,
      true,
    );
    summary.mostDemanded.forEach((row, index) => {
      ensure(18);
      y = tableRow(
        w,
        demandColumns,
        [
          String(index + 1),
          productTitle(row, locale, copy),
          f.count(row.views),
          f.count(row.wishlists),
          f.count(row.enquiries),
          f.count(row.score),
        ],
        y,
        false,
      );
    });
    y += 6;
    w.text(
      copy.weights(summary.weights.views, summary.weights.wishlists, summary.weights.enquiries),
      0,
      y + 8,
      CONTENT,
      { size: 8, color: COLOR.muted },
    );
    y += 20;
  }

  ensure(16 + copy.definitions.length * 13);
  w.rule(y);
  y += 4;
  for (const line of copy.definitions) {
    y += 13;
    w.text(line, 0, y, CONTENT, { size: 8, color: COLOR.muted });
  }

  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i += 1) {
    doc.switchToPage(range.start + i);
    w.text(copy.page(i + 1, range.count), 0, PAGE.height - 30, CONTENT, {
      size: 8,
      color: COLOR.muted,
      align: 'center',
    });
  }
  doc.end();
  return doc;
}

function productTitle(
  row: { titleEn: string; titleUr: string | null },
  locale: 'en' | 'ur',
  copy: ReportCopy,
): string {
  const title = locale === 'ur' && row.titleUr ? row.titleUr : row.titleEn;
  return title || copy.removedProduct;
}

function kpiGrid(
  w: Writer,
  copy: ReportCopy,
  f: ReturnType<typeof formats>,
  now: AnalyticsKpis,
  before: AnalyticsKpis,
  top: number,
): number {
  const tiles: { label: string; value: string; current: number; previous: number }[] = [
    {
      label: copy.kpis.revenue,
      value: f.money(now.revenueMinor),
      current: now.revenueMinor,
      previous: before.revenueMinor,
    },
    {
      label: copy.kpis.orders,
      value: f.count(now.orders),
      current: now.orders,
      previous: before.orders,
    },
    {
      label: copy.kpis.averageOrder,
      value: f.money(now.averageOrderMinor),
      current: now.averageOrderMinor,
      previous: before.averageOrderMinor,
    },
    {
      label: copy.kpis.itemsSold,
      value: f.count(now.itemsSold),
      current: now.itemsSold,
      previous: before.itemsSold,
    },
    {
      label: copy.kpis.newCustomers,
      value: f.count(now.newCustomers),
      current: now.newCustomers,
      previous: before.newCustomers,
    },
    {
      label: copy.kpis.returningCustomers,
      value: f.count(now.returningCustomers),
      current: now.returningCustomers,
      previous: before.returningCustomers,
    },
    {
      label: copy.kpis.gross,
      value: f.money(now.grossMinor),
      current: now.grossMinor,
      previous: before.grossMinor,
    },
    {
      label: copy.kpis.refunds,
      value: f.money(now.refundsMinor),
      current: now.refundsMinor,
      previous: before.refundsMinor,
    },
  ];
  const gap = 8;
  const width = (CONTENT - gap * 3) / 4;
  const height = 58;
  tiles.forEach((tile, i) => {
    const x = (i % 4) * (width + gap);
    const y = top + Math.floor(i / 4) * (height + gap);
    w.doc
      .roundedRect(w.left(x, width), y, width, height, 5)
      .lineWidth(0.6)
      .fillAndStroke(COLOR.tileFill, COLOR.line);
    w.text(tile.label, x + 9, y + 16, width - 18, { size: 8, color: COLOR.muted });
    w.text(tile.value, x + 9, y + 35, width - 18, { size: 13, bold: true });
    // Refunds going up is not good news, so it is never shown in green.
    const delta = change(copy, tile.current, tile.previous);
    const color =
      tile.label === copy.kpis.refunds && delta.color === COLOR.up ? COLOR.down : delta.color;
    w.text(delta.text, x + 9, y + 50, width - 18, { size: 7.5, color });
  });
  return top + 2 * height + gap + 4;
}

function revenueChart(
  w: Writer,
  copy: ReportCopy,
  f: ReturnType<typeof formats>,
  summary: AnalyticsSummary,
  top: number,
): number {
  let y = tableHeading(w, copy.revenueChart, top);
  const height = 120;
  const values = summary.series.map((p) => p.revenueMinor);
  const max = Math.max(1, ...values);
  const min = Math.min(0, ...values);
  const span = max - min;
  const zero = y + height * (max / span);
  // Time runs left to right in both languages, like the dashboard chart and printed calendars.
  const left = PAGE.margin + 56;
  const width = CONTENT - 56;
  const slot = width / Math.max(1, values.length);
  const bar = Math.max(1, slot * 0.7);
  values.forEach((value, i) => {
    const h = (Math.abs(value) / span) * height;
    const x = left + i * slot + (slot - bar) / 2;
    w.doc
      .rect(x, value >= 0 ? zero - h : zero, bar, Math.max(h, value === 0 ? 0 : 0.6))
      // One colour: a bar below the line already says the day was negative.
      .fill(COLOR.bar);
  });
  w.doc
    .moveTo(left, zero)
    .lineTo(left + width, zero)
    .lineWidth(0.6)
    .strokeColor(COLOR.muted)
    .stroke();
  // Axis labels are numbers and dates, written left to right at fixed positions.
  const label = (text: string, x: number, baseline: number, align: 'left' | 'right') => {
    const size = 7.5;
    w.doc.font('Helvetica').fontSize(size).fillColor(COLOR.muted);
    const tw = w.doc.widthOfString(text);
    w.doc.text(text, align === 'left' ? x : x - tw, baseline, {
      lineBreak: false,
      baseline: 'alphabetic',
    });
  };
  label(f.money(max), left - 6, y + 7, 'right');
  label(f.money(0), left - 6, zero + 3, 'right');
  const first = summary.series[0];
  const last = summary.series.at(-1);
  if (first) label(dateLabel(f, first.start), left, y + height + 14, 'left');
  if (last && last !== first)
    label(dateLabel(f, last.start), left + width, y + height + 14, 'right');
  y += height + 26;
  return y;
}

/** Axis dates use the Latin font, so Urdu month names fall back to numbers. */
const dateLabel = (f: ReturnType<typeof formats>, iso: string) =>
  /[\u0600-\u06FF]/.test(f.day(iso)) ? iso : f.day(iso);

function tableHeading(w: Writer, title: string, top: number): number {
  w.text(title, 0, top + 14, CONTENT, { size: 11.5, bold: true });
  return top + 22;
}

function tableRow(
  w: Writer,
  columns: { width: number; align?: Align }[],
  cells: string[],
  top: number,
  header: boolean,
): number {
  const height = header ? 16 : 17;
  let x = 0;
  columns.forEach((column, i) => {
    w.text(cells[i] ?? '', x + 3, top + 11.5, column.width - 6, {
      size: header ? 8 : 8.8,
      bold: header,
      color: header ? COLOR.muted : COLOR.ink,
      align: column.align ?? 'start',
      auto: !header,
    });
    x += column.width;
  });
  w.rule(top + height);
  return top + height;
}
