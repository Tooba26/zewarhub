import { Module } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller.js';
import { AnalyticsService } from './analytics.service.js';
import { ExportsProcessor } from './exports.processor.js';

/** Dashboard figures and export requests, in the API. */
@Module({
  controllers: [AnalyticsController],
  providers: [AnalyticsService],
})
export class AnalyticsModule {}

/** Builds and expires exports, in the worker only. */
@Module({
  providers: [ExportsProcessor],
})
export class AnalyticsWorkerModule {}
