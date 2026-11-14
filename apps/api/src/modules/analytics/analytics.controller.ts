import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  analyticsRangeSchema,
  FORECAST_DAYS,
  RANGE_PRESETS,
  type Forecast,
  type RangePreset,
  exportRequestSchema,
  type AnalyticsSummary,
  type DownloadLink,
  type ExportRequest,
  type ReportExport,
} from '@zewarhub/contracts';
import { z } from 'zod';
import {
  CurrentPrincipal,
  CurrentStore,
  RequirePermission,
  type AuthenticatedRequest,
  type Principal,
  type StoreAccess,
} from '../../platform/auth/access.decorators.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { AnalyticsService } from './analytics.service.js';

const uuidParam = z.uuid();
const dayParam = z.iso.date().optional();

@ApiTags('Analytics')
@Controller({ path: 'stores/:storeId/analytics', version: '1' })
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @RequirePermission('analytics.read')
  @Get()
  @ApiOperation({
    summary:
      'Sales and demand figures for a range of the store’s own days, or a preset ending today ' +
      '(default: the last 30 days). ' +
      'Real sales are shown when there are any; otherwise demo data, labelled as such.',
  })
  summary(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Query('from', { schema: dayParam }) from?: string,
    @Query('to', { schema: dayParam }) to?: string,
    @Query('preset', { schema: z.enum(RANGE_PRESETS).optional() }) preset?: RangePreset,
  ): Promise<AnalyticsSummary> {
    if (from === undefined && to === undefined) {
      return this.analytics.summary(principal, access, preset ?? '30d');
    }
    const range = analyticsRangeSchema.safeParse({ from, to });
    if (!range.success) {
      throw new AppException(
        'VALIDATION_FAILED',
        400,
        'Validation failed',
        undefined,
        range.error.issues.map((issue) => ({
          path: issue.path.join('.') || 'from',
          message: issue.message,
        })),
      );
    }
    return this.analytics.summary(principal, access, range.data);
  }

  @RequirePermission('analytics.read')
  @Get('forecast')
  @ApiOperation({
    summary:
      'A forecast from the average of each weekday over the last four weeks. Worked out in code, ' +
      'not by AI, so the same history always gives the same result.',
  })
  forecast(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Query('metric', { schema: z.enum(['revenue', 'orders']).default('revenue') })
    metric: 'revenue' | 'orders',
    @Query('days', {
      schema: z.coerce
        .number()
        .refine((d): d is (typeof FORECAST_DAYS)[number] =>
          (FORECAST_DAYS as readonly number[]).includes(d),
        )
        .default(14),
    })
    days: (typeof FORECAST_DAYS)[number],
  ): Promise<Forecast> {
    return this.analytics.forecast(principal, access, metric, days);
  }

  @RequirePermission('analytics.read')
  @Post('exports')
  @HttpCode(202)
  @ApiOperation({
    summary: 'Ask for a CSV or PDF export. It is built in the background and expires later.',
  })
  requestExport(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Body({ schema: exportRequestSchema }) input: ExportRequest,
  ): Promise<ReportExport> {
    return this.analytics.requestExport(principal, access, input);
  }

  @RequirePermission('analytics.read')
  @Get('exports')
  @ApiOperation({ summary: 'The store’s most recent exports, newest first' })
  listExports(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
  ): Promise<ReportExport[]> {
    return this.analytics.listExports(principal, access);
  }

  @RequirePermission('analytics.read')
  @Get('exports/:exportId')
  @ApiOperation({ summary: 'One export and its status' })
  getExport(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('exportId', { schema: uuidParam }) exportId: string,
  ): Promise<ReportExport> {
    return this.analytics.getExport(principal, access, exportId);
  }

  @RequirePermission('analytics.read')
  @Post('exports/:exportId/link')
  @HttpCode(200)
  @ApiOperation({ summary: 'A download link that works for two minutes. Every request is logged.' })
  link(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('exportId', { schema: uuidParam }) exportId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<DownloadLink> {
    return this.analytics.link(principal, access, exportId, request.ip);
  }
}
