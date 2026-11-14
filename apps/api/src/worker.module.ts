import { Module } from '@nestjs/common';
import { TrustWorkerModule } from './modules/trust/trust.module.js';
import { AiWorkerModule } from './modules/ai/ai.module.js';
import { AnalyticsWorkerModule } from './modules/analytics/analytics.module.js';
import { FileScanModule } from './modules/documents/file-scan.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { ScreeningCoreModule } from './modules/screening/screening.module.js';
import { ScreeningProcessor } from './modules/screening/screening.processor.js';
import { SystemPingProcessor } from './modules/system/system-ping.processor.js';
import { ConfigModule } from './platform/config/config.module.js';
import { DatabaseModule } from './platform/database/database.module.js';
import { ReadinessModule } from './platform/health/readiness.module.js';
import { WorkerHealthServer } from './platform/health/worker-health.server.js';
import { LoggingModule } from './platform/logging/logging.module.js';
import { OutboxRelayService } from './platform/outbox/outbox-relay.service.js';
import { OutboxModule } from './platform/outbox/outbox.module.js';
import { QueueModule } from './platform/queue/queue.module.js';
import { TenancyModule } from './platform/tenancy/tenancy.module.js';

@Module({
  imports: [
    ConfigModule,
    LoggingModule,
    DatabaseModule,
    QueueModule,
    OutboxModule,
    TenancyModule,
    ReadinessModule,
    NotificationsModule,
    FileScanModule,
    ScreeningCoreModule,
    AnalyticsWorkerModule,
    AiWorkerModule,
    TrustWorkerModule,
  ],
  providers: [OutboxRelayService, WorkerHealthServer, SystemPingProcessor, ScreeningProcessor],
})
export class WorkerModule {}
