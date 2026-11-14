import { Injectable } from '@nestjs/common';
import {
  checkImport,
  CSV_ROW_STATUSES,
  CsvSyntaxError,
  IMPORT_COLUMNS,
  IMPORT_ERROR_TEXT,
  MAX_IMPORT_BYTES,
  parseCsv,
  toCsv,
  type CheckedRow,
  type CsvRowStatus,
  type HeaderProblem,
  type ImportError,
  type ImportReport,
  type ParsedProduct,
  type ParsedVariant,
} from '@zewarhub/contracts';
import { Prisma } from '../../generated/prisma/client.js';
import type { Principal, StoreAccess } from '../../platform/auth/access.decorators.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { TenantDb, type TenantTx } from '../../platform/tenancy/tenant-db.js';
import { newId, storeTypesOf } from './products.service.js';

type RowRecord = Prisma.CsvImportRowGetPayload<object>;
type ImportRecord = Prisma.CsvImportGetPayload<{ include: { rows: true } }>;

const notFound = () => new AppException('NOT_FOUND', 404, 'Not found');

function problemText(problem: HeaderProblem): string {
  switch (problem.kind) {
    case 'EMPTY':
      return 'The file has no rows below the header.';
    case 'TOO_MANY_ROWS':
      return `The file has more than ${String(problem.max)} rows. Split it into smaller files.`;
    case 'MISSING_COLUMNS':
      return `Missing columns: ${problem.columns.join(', ')}.`;
    case 'UNKNOWN_COLUMNS':
      return `Unknown columns: ${problem.columns.join(', ')}. Use the template's column names.`;
    case 'SYNTAX':
      return `A quote opened on line ${String(problem.line)} is never closed.`;
  }
}

/**
 * CSV import (plan section 7): the whole file is checked first and reported row by row; nothing is
 * saved until the seller confirms. Saving is idempotent by SKU: a SKU already in the catalog is
 * skipped, and saving the same import twice creates nothing new. Every product arrives as a draft,
 * so photos and publishing happen in the editor.
 */
@Injectable()
export class ImportsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
  ) {}

  async check(
    principal: Principal,
    access: StoreAccess,
    fileName: string,
    text: string,
  ): Promise<ImportReport> {
    const { storeId } = access;
    if (Buffer.byteLength(text, 'utf8') > MAX_IMPORT_BYTES) {
      throw new AppException(
        'PAYLOAD_TOO_LARGE',
        413,
        'File too large',
        'Files can be up to 1 MB.',
      );
    }
    let table: string[][];
    try {
      table = parseCsv(text);
    } catch (error) {
      if (!(error instanceof CsvSyntaxError)) throw error;
      throw this.refuse({ kind: 'SYNTAX', line: error.line });
    }

    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) => {
      const { types } = await storeTypesOf(tx, storeId);
      const categories = await tx.category.findMany({
        select: { id: true, slug: true, nameEn: true, productTypes: true },
      });
      const result = checkImport(table, { allowedTypes: types, categories });
      if ('problem' in result) throw this.refuse(result.problem);

      const skus = result.rows.flatMap((r) => (r.sku ? [r.sku] : []));
      const existing = new Set(
        (
          await tx.productVariant.findMany({
            where: { storeId, sku: { in: skus } },
            select: { sku: true },
          })
        ).flatMap((v) => (v.sku ? [v.sku] : [])),
      );
      const statuses = this.statuses(result.rows, existing);

      const id = await newId(tx);
      await tx.csvImport.create({
        data: { id, storeId, createdBy: principal.userId, fileName, totalRows: result.rows.length },
      });
      await tx.csvImportRow.createMany({
        data: result.rows.map((row) => {
          const { status, errors } = statuses.get(row.rowNumber) ?? {
            status: 'INVALID',
            errors: [],
          };
          return {
            importId: id,
            storeId,
            rowNumber: row.rowNumber,
            productRef: row.productRef,
            sku: row.sku,
            status,
            raw: row.raw,
            parsed:
              status === 'VALID'
                ? ({ product: row.product, variant: row.variant } as Prisma.InputJsonValue)
                : Prisma.DbNull,
            errors: errors,
          };
        }),
      });
      await this.audit.record(
        {
          action: 'catalog.import.checked',
          outcome: 'success',
          actorUserId: principal.userId,
          metadata: { storeId, importId: id, rows: result.rows.length },
        },
        tx,
      );
      return this.report(await this.load(tx, storeId, id));
    });
  }

  /** Rows of a product whose SKUs are all in the catalog already were imported before. */
  private statuses(rows: CheckedRow[], existing: Set<string>) {
    const out = new Map<number, { status: CsvRowStatus; errors: ImportError[] }>();
    const groups = new Map<string, CheckedRow[]>();
    for (const row of rows)
      groups.set(row.productRef, [...(groups.get(row.productRef) ?? []), row]);
    for (const group of groups.values()) {
      const found = group.filter((r) => r.sku && existing.has(r.sku)).length;
      for (const row of group) {
        if (row.errors.length > 0)
          out.set(row.rowNumber, { status: 'INVALID', errors: row.errors });
        else if (found === group.length) out.set(row.rowNumber, { status: 'EXISTING', errors: [] });
        else if (found > 0) {
          out.set(row.rowNumber, {
            status: 'INVALID',
            errors: [{ column: 'sku', code: 'PARTLY_EXISTS' }],
          });
        } else out.set(row.rowNumber, { status: 'VALID', errors: [] });
      }
    }
    return out;
  }

  private refuse(problem: HeaderProblem) {
    return new AppException('VALIDATION_FAILED', 400, 'File not readable', problemText(problem), [
      { path: problem.kind, message: problemText(problem) },
    ]);
  }

  async get(principal: Principal, access: StoreAccess, importId: string): Promise<ImportReport> {
    const { storeId } = access;
    return this.tenantDb.run({ userId: principal.userId, storeId }, async (tx) =>
      this.report(await this.load(tx, storeId, importId)),
    );
  }

  /**
   * Creates the checked products, one product per transaction. Each product's rows are marked as
   * they are saved, so an interrupted save can simply be run again and carries on where it stopped.
   */
  async commit(principal: Principal, access: StoreAccess, importId: string): Promise<ImportReport> {
    const { storeId } = access;
    const scope = { userId: principal.userId, storeId };
    const start = await this.tenantDb.run(scope, (tx) => this.load(tx, storeId, importId));
    if (start.status === 'COMMITTED') return this.report(start);

    const refs = [
      ...new Set(start.rows.filter((r) => r.status === 'VALID').map((r) => r.productRef)),
    ];
    for (const ref of refs) {
      await this.tenantDb.run(scope, async (tx) => {
        // One saver at a time per import.
        await tx.$queryRaw`SELECT id FROM csv_imports WHERE id = ${importId}::uuid FOR UPDATE`;
        const rows = await tx.csvImportRow.findMany({
          where: { importId, storeId, productRef: ref, status: 'VALID' },
          orderBy: { rowNumber: 'asc' },
        });
        if (rows.length === 0) return;
        const skus = rows.flatMap((r) => (r.sku ? [r.sku] : []));
        const taken = await tx.productVariant.count({ where: { storeId, sku: { in: skus } } });
        if (taken > 0) {
          await tx.csvImportRow.updateMany({
            where: { importId, storeId, productRef: ref, status: 'VALID' },
            data: { status: 'SKIPPED' },
          });
          return;
        }
        const productId = await this.createProduct(tx, principal.userId, storeId, rows);
        await tx.csvImportRow.updateMany({
          where: { importId, storeId, productRef: ref, status: 'VALID' },
          data: { status: 'CREATED', productId },
        });
        await tx.csvImport.updateMany({
          where: { id: importId, storeId },
          data: { createdProducts: { increment: 1 } },
        });
      });
    }

    return this.tenantDb.run(scope, async (tx) => {
      await tx.csvImport.updateMany({
        where: { id: importId, storeId, status: 'VALIDATED' },
        data: { status: 'COMMITTED', committedAt: new Date() },
      });
      const done = await this.load(tx, storeId, importId);
      await this.audit.record(
        {
          action: 'catalog.import.committed',
          outcome: 'success',
          actorUserId: principal.userId,
          metadata: { storeId, importId, createdProducts: done.createdProducts },
        },
        tx,
      );
      return this.report(done);
    });
  }

  private async createProduct(
    tx: TenantTx,
    userId: string,
    storeId: string,
    rows: RowRecord[],
  ): Promise<string> {
    const parsed = rows.map(
      (r) => r.parsed as unknown as { product: ParsedProduct | null; variant: ParsedVariant },
    );
    const product = parsed[0]?.product;
    if (!product) throw new Error('Import group without its product row');
    const id = await newId(tx);
    await tx.product.create({
      data: {
        id,
        storeId,
        productType: product.productType,
        titleEn: product.titleEn,
        titleUr: product.titleUr,
        descriptionEn: product.descriptionEn,
        descriptionUr: product.descriptionUr,
        categoryId: product.categoryId,
        tags: product.tags,
        createdBy: userId,
        updatedBy: userId,
      },
    });
    if (product.productType === 'FINE_JEWELLERY') {
      await tx.productJewelleryDetails.create({
        data: { productId: id, storeId, ...product.jewellery },
      });
    } else if (product.productType === 'ARTIFICIAL_JEWELLERY') {
      await tx.productArtificialDetails.create({
        data: { productId: id, storeId, ...product.artificial },
      });
    } else {
      await tx.productArtifactDetails.create({
        data: { productId: id, storeId, ...product.artifact },
      });
    }

    for (const [position, { variant }] of parsed.entries()) {
      const variantId = await newId(tx);
      await tx.productVariant.create({
        data: {
          id: variantId,
          productId: id,
          storeId,
          position,
          label: variant.label,
          sku: variant.sku,
          priceMinor: BigInt(variant.priceMinor),
          size: variant.size,
          grossWeightMg: variant.grossWeightMg,
          netWeightMg: variant.netWeightMg,
        },
      });
      const isLow = variant.lowThreshold !== null && variant.stock <= variant.lowThreshold;
      // An opening balance is not a dip: no low-stock email for it.
      await tx.inventoryLevel.create({
        data: { variantId, storeId, lowThreshold: variant.lowThreshold, lowAlerted: isLow },
      });
      if (variant.stock > 0) {
        await tx.inventoryMovement.create({
          data: {
            id: await newId(tx),
            variantId,
            storeId,
            delta: variant.stock,
            reason: 'RECEIVED',
            note: 'Opening stock from CSV import',
            onHandAfter: variant.stock,
            actorUserId: userId,
          },
        });
        await tx.inventoryLevel.updateMany({
          where: { variantId, storeId },
          data: { onHand: variant.stock },
        });
      }
    }
    await this.audit.record(
      {
        action: 'catalog.product.create',
        outcome: 'success',
        actorUserId: userId,
        metadata: { storeId, productId: id, productType: product.productType, source: 'csv' },
      },
      tx,
    );
    return id;
  }

  /** The rows that could not be imported, with the reason, for fixing in a spreadsheet. */
  async errorFile(principal: Principal, access: StoreAccess, importId: string): Promise<string> {
    const { storeId } = access;
    const record = await this.tenantDb.run({ userId: principal.userId, storeId }, (tx) =>
      this.load(tx, storeId, importId),
    );
    const columns = [...IMPORT_COLUMNS];
    const rows = record.rows
      .filter((r) => r.status === 'INVALID' || r.status === 'SKIPPED')
      .map((r) => {
        const raw = r.raw as Record<string, string>;
        const errors = (r.errors as unknown as ImportError[]).map(
          (e) => `${e.column ? `${e.column}: ` : ''}${IMPORT_ERROR_TEXT[e.code]}`,
        );
        if (r.status === 'SKIPPED')
          errors.push('sku: Added to your catalog before this import was saved');
        return [String(r.rowNumber), errors.join('; '), ...columns.map((c) => raw[c] ?? '')];
      });
    return toCsv([['row', 'errors', ...columns], ...rows]);
  }

  private async load(tx: TenantTx, storeId: string, importId: string): Promise<ImportRecord> {
    const record = await tx.csvImport.findFirst({
      where: { id: importId, storeId },
      include: { rows: { orderBy: { rowNumber: 'asc' } } },
    });
    if (!record) throw notFound();
    return record;
  }

  private report(record: ImportRecord): ImportReport {
    const counts = Object.fromEntries(CSV_ROW_STATUSES.map((s) => [s, 0])) as Record<
      CsvRowStatus,
      number
    >;
    const titles = new Map<string, string>();
    for (const row of record.rows) {
      counts[row.status] += 1;
      const title = (row.raw as Record<string, string>)['title_en'];
      if (title && !titles.has(row.productRef)) titles.set(row.productRef, title);
    }
    const toCreate = new Set(
      record.rows.filter((r) => r.status === 'VALID').map((r) => r.productRef),
    );
    return {
      id: record.id,
      fileName: record.fileName,
      status: record.status,
      totalRows: record.totalRows,
      counts,
      productsToCreate: toCreate.size,
      createdProducts: record.createdProducts,
      rows: record.rows.map((row) => ({
        rowNumber: row.rowNumber,
        productRef: row.productRef,
        sku: row.sku,
        title: titles.get(row.productRef) ?? null,
        status: row.status,
        errors: row.errors as unknown as ImportError[],
        productId: row.productId,
      })),
      createdAt: record.createdAt.toISOString(),
      committedAt: record.committedAt?.toISOString() ?? null,
    };
  }
}
