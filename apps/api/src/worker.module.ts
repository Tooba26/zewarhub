import { Module } from '@nestjs/common';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { SystemPingProcessor } from './modules/system/system-ping.processor.js';
import { ConfigModule } from './platform/config/config.module.js';
import { DatabaseModule } from './platform/database/database.module.js';
import { ReadinessModule } from './platform/health/readiness.module.js';
import { WorkerHealthServer } from './platform/health/worker-health.server.js';
import { LoggingModule } from './platform/logging/logging.module.js';
import { OutboxRelayService } from './platform/outbox/outbox-relay.service.js';
import { OutboxModule } from './platform/outbox/outbox.module.js';
import { QueueModule } from './platform/queue/queue.module.js';

@Module({
  imports: [
    ConfigModule,
    LoggingModule,
    DatabaseModule,
    QueueModule,
    OutboxModule,
    ReadinessModule,
    NotificationsModule,
  ],
  providers: [OutboxRelayService, WorkerHealthServer, SystemPingProcessor],
})
export class WorkerModule {}
