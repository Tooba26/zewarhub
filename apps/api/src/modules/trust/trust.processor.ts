import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { METALS, repricePayloadSchema, type Metal } from '@zewarhub/contracts';
import { Job, Queue } from 'bullmq';
import { InjectEnv } from '../../platform/config/config.module.js';
import type { Env } from '../../platform/config/env.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { TenantDb } from '../../platform/tenancy/tenant-db.js';
import { isStale, quoteContext, requote } from './pricing.js';
import { refreshTrust } from './trust-score.js';

const HOUR_MS = 3_600_000;
/** Stores handled per transaction when refreshing trust scores. */
const TRUST_BATCH = 100;

/**
 * Pricing and trust housekeeping on the `trust` queue. Each store is handled in its own scope, so
 * one store's data never travels with another's, and work is batched so memory stays flat.
 */
@Processor('trust', { concurrency: 1 })
export class TrustProcessor extends WorkerHost implements OnApplicationBootstrap {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly outbox: OutboxService,
    @InjectQueue('trust') private readonly queue: Queue,
    @InjectEnv() private readonly env: Env,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.upsertJobScheduler(
      'pricing-stale-check',
      { every: HOUR_MS },
      { name: 'pricing.stale-check', data: {} },
    );
    await this.queue.upsertJobScheduler(
      'trust-refresh-all',
      { every: HOUR_MS },
      { name: 'trust.refresh-all', data: {} },
    );
  }

  async process(job: Job): Promise<unknown> {
    if (job.name === 'pricing.reprice')
      return this.reprice(repricePayloadSchema.parse(job.data).metal);
    if (job.name === 'pricing.stale-check') return this.staleCheck();
    if (job.name === 'trust.refresh-all') return this.refreshAll();
    throw new Error(`Unsupported job: ${job.name}`);
  }

  /** Stores with prices that follow a metal. A read across stores, on the audited path. */
  private storesFollowing(metal: Metal): Promise<string[]> {
    return this.tenantDb.system(`pricing.stores-following ${metal}`, async (tx) =>
      (
        await tx.$queryRaw<{ store_id: string }[]>`
          SELECT DISTINCT r.store_id
            FROM pricing_rules r
            JOIN product_variants v ON v.id = r.variant_id AND v.store_id = r.store_id
            JOIN product_jewellery_details j ON j.product_id = v.product_id
           WHERE r.enabled AND j.metal = ${metal}::"Metal"
           ORDER BY r.store_id`
      ).map((r) => r.store_id),
    );
  }

  async reprice(metal: Metal): Promise<{ stores: number; applied: number; frozen: number }> {
    const totals = { stores: 0, applied: 0, frozen: 0 };
    for (const storeId of await this.storesFollowing(metal)) {
      const result = await this.tenantDb.run({ storeId }, async (tx) =>
        requote(tx, storeId, { metal }, await quoteContext(tx)),
      );
      totals.stores += 1;
      totals.applied += result.applied;
      totals.frozen += result.frozen;
    }
    return totals;
  }

  /**
   * When a metal's newest rate goes out of date, prices that follow it are recorded as frozen and
   * each store's owners and managers hear about it once for that rate.
   */
  async staleCheck(): Promise<{ alerted: number }> {
    let alerted = 0;
    for (const metal of METALS) {
      const stores = await this.storesFollowing(metal);
      if (stores.length === 0) continue;
      for (const storeId of stores) {
        alerted += await this.tenantDb.run({ storeId }, async (tx) => {
          const ctx = await quoteContext(tx);
          const rate = ctx.rates.get(metal);
          if (!rate || !isStale(rate, ctx.settings, ctx.now)) return 0;
          const result = await requote(tx, storeId, { metal }, ctx);
          const already = await tx.rateStaleAlert.findUnique({
            where: { storeId_rateId: { storeId, rateId: rate.id } },
          });
          if (already) return 0;
          await tx.rateStaleAlert.create({ data: { storeId, rateId: rate.id } });
          const held = result.frozen + result.unchanged;
          if (held === 0) return 0;
          const store = await tx.store.findUniqueOrThrow({
            where: { id: storeId },
            select: {
              name: true,
              memberships: {
                where: { role: { in: ['OWNER', 'MANAGER'] } },
                select: { user: { select: { name: true, email: true, locale: true } } },
              },
            },
          });
          for (const { user } of store.memberships) {
            const locale = user.locale === 'ur' ? 'ur' : 'en';
            await this.outbox.enqueue(tx, 'pricing.rates-stale', {
              to: user.email,
              name: user.name,
              locale,
              storeName: store.name,
              metal,
              rateDate: rate.effectiveAt.toISOString(),
              variants: held,
              url: `${this.env.WEB_ORIGIN}/${locale}/seller/stores/${storeId}/products`,
            });
          }
          return 1;
        });
      }
    }
    return { alerted };
  }

  /** Recomputes every approved store's score in batches, keeping a snapshot only on change. */
  async refreshAll(): Promise<{ stores: number }> {
    let after = '00000000-0000-0000-0000-000000000000';
    let count = 0;
    for (;;) {
      const batch = await this.tenantDb.system('trust.refresh-all', async (tx) => {
        const ids = (
          await tx.store.findMany({
            where: { status: 'APPROVED', id: { gt: after } },
            orderBy: { id: 'asc' },
            take: TRUST_BATCH,
            select: { id: true },
          })
        ).map((s) => s.id);
        for (const id of ids) await refreshTrust(tx, id);
        return ids;
      });
      count += batch.length;
      const last = batch.at(-1);
      if (!last || batch.length < TRUST_BATCH) return { stores: count };
      after = last;
    }
  }
}
