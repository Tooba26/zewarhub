import { Module } from '@nestjs/common';
import { DocumentsModule } from '../documents/documents.module.js';
import { AdminTrustController, StoreTrustController } from './trust.controller.js';
import { TrustProcessor } from './trust.processor.js';
import { TrustService } from './trust.service.js';

/** Settings, metal rates, rule pricing, policies, verification records and the trust score. */
@Module({
  imports: [DocumentsModule],
  controllers: [StoreTrustController, AdminTrustController],
  providers: [TrustService],
})
export class TrustModule {}

/** Repricing, stale-rate alerts and score refreshes, in the worker only. */
@Module({
  providers: [TrustProcessor],
})
export class TrustWorkerModule {}
