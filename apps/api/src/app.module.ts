import { Module } from '@nestjs/common';
import { StorefrontModule } from './modules/storefront/storefront.module.js';
import { TrustModule } from './modules/trust/trust.module.js';
import { AiModule } from './modules/ai/ai.module.js';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import { AdminModule } from './modules/admin/admin.module.js';
import { AnalyticsModule } from './modules/analytics/analytics.module.js';
import { ApplicationsModule } from './modules/applications/applications.module.js';
import { CatalogModule } from './modules/catalog/catalog.module.js';
import { DocumentsModule } from './modules/documents/documents.module.js';
import { IdentityModule } from './modules/identity/identity.module.js';
import { OutfitsModule } from './modules/outfits/outfits.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { ScreeningModule } from './modules/screening/screening.module.js';
import { StoresModule } from './modules/stores/stores.module.js';
import { StyleModule } from './modules/style/style.module.js';
import { SystemModule } from './modules/system/system.module.js';
import { AuthModule } from './platform/auth/auth.module.js';
import { TenancyModule } from './platform/tenancy/tenancy.module.js';
import { DenyByDefaultGuard } from './platform/auth/deny-by-default.guard.js';
import { ConfigModule } from './platform/config/config.module.js';
import { DatabaseModule } from './platform/database/database.module.js';
import { ProblemFilter } from './platform/errors/problem.filter.js';
import { HealthModule } from './platform/health/health.module.js';
import { LoggingModule } from './platform/logging/logging.module.js';
import { OutboxModule } from './platform/outbox/outbox.module.js';

@Module({
  imports: [
    ConfigModule,
    LoggingModule,
    DatabaseModule,
    OutboxModule,
    TenancyModule,
    AuthModule,
    HealthModule,
    SystemModule,
    IdentityModule,
    StoresModule,
    DocumentsModule,
    AdminModule,
    ApplicationsModule,
    CatalogModule,
    StyleModule,
    OutfitsModule,
    ScreeningModule,
    ReportsModule,
    AnalyticsModule,
    AiModule,
    TrustModule,
    StorefrontModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: ProblemFilter },
    { provide: APP_GUARD, useClass: DenyByDefaultGuard },
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
  ],
})
export class AppModule {}
