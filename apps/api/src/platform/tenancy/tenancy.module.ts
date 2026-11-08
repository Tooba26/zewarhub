import { Global, Module } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { FieldCrypto } from '../crypto/field-crypto.js';
import { StorageService } from '../storage/storage.service.js';
import { TenantDb } from './tenant-db.js';

/** Shared by the API and the worker: scoped database access, the audit log, file storage and field encryption. */
@Global()
@Module({
  providers: [AuditService, TenantDb, StorageService, FieldCrypto],
  exports: [AuditService, TenantDb, StorageService, FieldCrypto],
})
export class TenancyModule {}
