/* eslint-disable no-console -- a command-line tool that reports to the person running it */
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { z } from 'zod';
import { SeedRefused, seedDemoData } from '../modules/analytics/demo-seed.js';
import { APP_ENV, ConfigModule } from '../platform/config/config.module.js';
import type { Env } from '../platform/config/env.js';
import { DatabaseModule } from '../platform/database/database.module.js';
import { LoggingModule } from '../platform/logging/logging.module.js';
import { TenancyModule } from '../platform/tenancy/tenancy.module.js';
import { TenantDb } from '../platform/tenancy/tenant-db.js';

/**
 * Fills a store with demo sales and demand so reports have something to show. Refused in
 * production. Running it again replaces the store's earlier demo data; real data is never touched.
 *
 *   pnpm --filter @zewarhub/api seed:demo <storeId> [--days=180] [--seed=0.42] [--until=YYYY-MM-DD]
 */
const args = z
  .object({
    storeId: z.uuid(),
    days: z.coerce.number().int().min(1).max(730).default(180),
    seed: z.coerce.number().min(-1).max(1).default(0.42),
    until: z.iso.date().optional(),
  })
  .safeParse(
    Object.fromEntries(
      process.argv.slice(2).map((arg, i) => {
        const match = /^--([a-z]+)=(.*)$/.exec(arg);
        return match ? [match[1], match[2]] : [i === 0 ? 'storeId' : `extra${String(i)}`, arg];
      }),
    ),
  );
if (!args.success) {
  console.error('Usage: seed:demo <storeId> [--days=180] [--seed=0.42] [--until=YYYY-MM-DD]');
  process.exit(2);
}

@Module({ imports: [ConfigModule, LoggingModule, DatabaseModule, TenancyModule] })
class SeedModule {}

const app = await NestFactory.createApplicationContext(SeedModule, { logger: ['error'] });
try {
  const env = app.get<Env>(APP_ENV);
  const result = await seedDemoData(app.get(TenantDb), args.data, env.NODE_ENV === 'production');
  console.log(
    `Demo data for ${result.from} to ${result.to}: ${String(result.orders)} orders, ` +
      `${String(result.items)} items, ${String(result.customers)} customers, ` +
      `${String(result.refunds)} refunds, ${String(result.demandEvents)} views, wishlists and enquiries.`,
  );
} catch (error) {
  if (error instanceof SeedRefused) {
    console.error(error.message);
    process.exitCode = 1;
  } else {
    throw error;
  }
} finally {
  await app.close();
}
