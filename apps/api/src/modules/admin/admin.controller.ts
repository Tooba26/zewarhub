import { Controller, Get, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { StoreStatus, StoreType } from '@zewarhub/contracts';
import {
  CurrentPrincipal,
  RequirePlatformRole,
  type AuthenticatedRequest,
  type Principal,
} from '../../platform/auth/access.decorators.js';
import { TenantDb } from '../../platform/tenancy/tenant-db.js';

interface AdminStoreRow {
  id: string;
  name: string;
  storeType: StoreType;
  status: StoreStatus;
  createdAt: string;
}

/** Platform staff tools. The full review queue arrives in M4; this proves the audited path. */
@ApiTags('Admin')
@Controller({ path: 'admin', version: '1' })
export class AdminController {
  constructor(private readonly tenantDb: TenantDb) {}

  @RequirePlatformRole('REVIEWER')
  @Get('stores')
  @ApiOperation({ summary: 'All stores, for platform staff' })
  async stores(
    @CurrentPrincipal() principal: Principal,
    @Req() request: AuthenticatedRequest,
  ): Promise<AdminStoreRow[]> {
    const rows = await this.tenantDb.platform(
      {
        userId: principal.userId,
        reason: 'admin.stores.list',
        requestId: typeof request.id === 'string' ? request.id : undefined,
      },
      (tx) => tx.store.findMany({ orderBy: { createdAt: 'desc' }, take: 200 }),
    );
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      storeType: row.storeType,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
    }));
  }
}
