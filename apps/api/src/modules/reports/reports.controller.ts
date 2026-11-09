import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  createReportSchema,
  REPORT_STATUSES,
  resolveReportSchema,
  type CreateReport,
  type PublicStore,
  type ReportStatus,
  type ResolveReport,
  type StoreReport,
} from '@zewarhub/contracts';
import { z } from 'zod';
import {
  CurrentPrincipal,
  Public,
  RequirePlatformRole,
  type AuthenticatedRequest,
  type Principal,
} from '../../platform/auth/access.decorators.js';
import { ReportsService } from './reports.service.js';

const uuidParam = z.uuid();
const requestIdOf = (request: AuthenticatedRequest) =>
  typeof request.id === 'string' ? request.id : undefined;

@ApiTags('Public')
@Controller({ path: 'public/stores/:storeId', version: '1' })
export class PublicStoresController {
  constructor(private readonly reports: ReportsService) {}

  @Public()
  @Get()
  @ApiOperation({
    summary: 'A public store. Only approved stores, and suspended ones as unavailable.',
  })
  get(@Param('storeId', { schema: uuidParam }) storeId: string): Promise<PublicStore> {
    return this.reports.publicStore(storeId);
  }

  @Public()
  @Post('reports')
  @HttpCode(202)
  @ApiOperation({ summary: 'Report a store to ZewarHub. Rate-limited, with a CAPTCHA.' })
  async report(
    @Param('storeId', { schema: uuidParam }) storeId: string,
    @Body({ schema: createReportSchema }) body: CreateReport,
    @Req() request: AuthenticatedRequest,
  ): Promise<{ received: true }> {
    await this.reports.create(storeId, body, request.ip);
    return { received: true };
  }
}

@ApiTags('Admin')
@Controller({ path: 'admin/reports', version: '1' })
export class AdminReportsController {
  constructor(private readonly reports: ReportsService) {}

  @RequirePlatformRole('REVIEWER')
  @Get()
  @ApiOperation({ summary: 'Reports from the public, by status' })
  list(
    @CurrentPrincipal() principal: Principal,
    @Query('status', { schema: z.enum(REPORT_STATUSES).default('OPEN') }) status: ReportStatus,
    @Req() request: AuthenticatedRequest,
  ): Promise<{ items: StoreReport[]; open: number }> {
    return this.reports.list(principal, status, requestIdOf(request));
  }

  @RequirePlatformRole('REVIEWER')
  @Post(':reportId/resolve')
  @HttpCode(200)
  @ApiOperation({ summary: 'Close a report as actioned or dismissed, with a note' })
  resolve(
    @CurrentPrincipal() principal: Principal,
    @Param('reportId', { schema: uuidParam }) reportId: string,
    @Body({ schema: resolveReportSchema }) body: ResolveReport,
    @Req() request: AuthenticatedRequest,
  ): Promise<StoreReport> {
    return this.reports.resolve(principal, reportId, body, requestIdOf(request));
  }
}
