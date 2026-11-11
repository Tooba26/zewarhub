import { Body, Controller, Get, Header, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { importFileNameSchema, type ImportReport } from '@zewarhub/contracts';
import { z } from 'zod';
import {
  CurrentPrincipal,
  CurrentStore,
  RequirePermission,
  type Principal,
  type StoreAccess,
} from '../../platform/auth/access.decorators.js';
import { ImportsService } from './imports.service.js';

const uuidParam = z.uuid();

@ApiTags('Catalog')
@Controller({ path: 'stores/:storeId/imports', version: '1' })
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @RequirePermission('catalog.write')
  @Post()
  @ApiConsumes('text/csv')
  @ApiOperation({
    summary: 'Check a CSV file (sent as text/csv) and report every row. Nothing is saved yet.',
  })
  check(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Query('fileName', { schema: importFileNameSchema.default('products.csv') }) fileName: string,
    @Body({ schema: z.string() }) body: string,
  ): Promise<ImportReport> {
    return this.imports.check(principal, access, fileName, body);
  }

  @RequirePermission('store.read')
  @Get(':importId')
  @ApiOperation({ summary: 'The row-by-row report of an import' })
  get(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('importId', { schema: uuidParam }) importId: string,
  ): Promise<ImportReport> {
    return this.imports.get(principal, access, importId);
  }

  @RequirePermission('catalog.write')
  @Post(':importId/commit')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Create the valid products as drafts. Safe to repeat: existing SKUs are skipped.',
  })
  commit(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('importId', { schema: uuidParam }) importId: string,
  ): Promise<ImportReport> {
    return this.imports.commit(principal, access, importId);
  }

  @RequirePermission('store.read')
  @Get(':importId/errors.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="import-errors.csv"')
  @ApiOperation({ summary: 'The rows that were not imported, with reasons, as CSV' })
  errors(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('importId', { schema: uuidParam }) importId: string,
  ): Promise<string> {
    return this.imports.errorFile(principal, access, importId);
  }
}
