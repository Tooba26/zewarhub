import { Module } from '@nestjs/common';
import { APP_ENV } from '../../platform/config/config.module.js';
import type { Env } from '../../platform/config/env.js';
import { CAPTCHA, MockCaptcha, TurnstileCaptcha } from './captcha.js';
import { AdminReportsController, PublicStoresController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

@Module({
  controllers: [PublicStoresController, AdminReportsController],
  providers: [
    ReportsService,
    {
      provide: CAPTCHA,
      inject: [APP_ENV],
      useFactory: (env: Env) =>
        env.CAPTCHA_PROVIDER === 'turnstile' && env.TURNSTILE_SECRET_KEY
          ? new TurnstileCaptcha(env.TURNSTILE_SECRET_KEY)
          : new MockCaptcha(),
    },
  ],
  exports: [CAPTCHA],
})
export class ReportsModule {}
