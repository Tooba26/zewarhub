import { BullModule } from '@nestjs/bullmq';
import { Global, Module } from '@nestjs/common';
import { QUEUE_NAMES } from '@zewarhub/contracts';
import { APP_ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { parseValkeyUrl } from './connection.js';

const DAY_SECONDS = 86_400;

const queueRegistrations = BullModule.registerQueue(...QUEUE_NAMES.map((name) => ({ name })));

@Global()
@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [APP_ENV],
      useFactory: (env: Env) => ({
        connection: parseValkeyUrl(env.VALKEY_URL),
        defaultJobOptions: {
          attempts: 5,
          backoff: { type: 'exponential', delay: 2000 },
          removeOnComplete: { age: DAY_SECONDS, count: 1000 },
          // Failed jobs are retained so they can be inspected and replayed.
          removeOnFail: { age: 14 * DAY_SECONDS },
        },
      }),
    }),
    queueRegistrations,
  ],
  exports: [queueRegistrations],
})
export class QueueModule {}
