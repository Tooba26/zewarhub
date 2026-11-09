import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { DomainVerification } from '@zewarhub/contracts';
import { z } from 'zod';
import {
  CurrentPrincipal,
  CurrentStore,
  RequirePermission,
  RequirePlatformRole,
  type Principal,
  type StoreAccess,
} from '../../platform/auth/access.decorators.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { DomainVerificationService } from './domain-verification.service.js';
import { ScreeningService } from './screening.service.js';

@ApiTags('Application')
@Controller({ path: 'stores/:storeId/domain-verification', version: '1' })
export class DomainVerificationController {
  constructor(private readonly domains: DomainVerificationService) {}

  @RequirePermission('application.read')
  @Get()
  @ApiOperation({ summary: 'How to prove control of the submitted website. Null without one.' })
  get(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
  ): Promise<DomainVerification | null> {
    return this.domains.get(principal, access);
  }

  @RequirePermission('application.manage')
  @Post('check')
  @HttpCode(200)
  @ApiOperation({ summary: 'Look for the DNS record or file now' })
  check(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
  ): Promise<DomainVerification> {
    return this.domains.check(principal, access);
  }
}

@ApiTags('Admin')
@Controller({ path: 'admin/stores/:storeId/screening', version: '1' })
export class AdminScreeningController {
  constructor(private readonly screening: ScreeningService) {}

  @RequirePlatformRole('REVIEWER')
  @Post()
  @HttpCode(200)
  @ApiOperation({ summary: 'Run screening again now. Adds a new assessment version.' })
  async rerun(
    @CurrentPrincipal() principal: Principal,
    @Param('storeId', { schema: z.uuid() }) storeId: string,
  ): Promise<{ version: number; score: number }> {
    const result = await this.screening.screen(storeId, `staff:${principal.userId}`);
    if (!result) throw new AppException('NOT_FOUND', 404, 'Not found');
    return result;
  }
}
