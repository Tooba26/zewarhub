import { Module } from '@nestjs/common';
import { APP_ENV } from '../../platform/config/config.module.js';
import type { Env } from '../../platform/config/env.js';
import { DomainVerificationService } from './domain-verification.service.js';
import { AdminScreeningController, DomainVerificationController } from './screening.controller.js';
import { ScreeningService } from './screening.service.js';
import { FixtureWebsiteProbe, LiveWebsiteProbe, WEBSITE_PROBE } from './website-probe.js';

const probe = {
  provide: WEBSITE_PROBE,
  inject: [APP_ENV],
  useFactory: (env: Env) =>
    env.WEBSITE_CHECKS === 'live' ? new LiveWebsiteProbe() : new FixtureWebsiteProbe(),
};

/** Shared by the API and the worker. It never imports the status workflow. */
@Module({
  providers: [probe, ScreeningService],
  exports: [probe, ScreeningService],
})
export class ScreeningCoreModule {}

@Module({
  imports: [ScreeningCoreModule],
  controllers: [DomainVerificationController, AdminScreeningController],
  providers: [DomainVerificationService],
})
export class ScreeningModule {}
