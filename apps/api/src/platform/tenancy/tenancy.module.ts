import { Global, Module } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { StorageService } from '../storage/storage.service.js';
import { TenantDb } from './tenant-db.js';

/** Shared by the API and the worker: scoped database access, the audit log and file storage. */
@Global()
@Module({
  providers: [AuditService, TenantDb, StorageService],
  exports: [AuditService, TenantDb, StorageService],
})
export class TenancyModule {}
