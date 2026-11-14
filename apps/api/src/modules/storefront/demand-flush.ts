import type { Redis } from 'ioredis';
import type { TenantDb } from '../../platform/tenancy/tenant-db.js';
import { rebuildRollups } from '../analytics/rollups.js';
import { FLUSHING_PREFIX, parseField, PENDING_KEY } from './demand-counter.js';

/**
 * Moves the counted views and enquiries into `demand_events`, then rebuilds the daily totals of
 * just the store-days it touched. The pending hash is renamed before it is read, so counts that
 * arrive meanwhile start a fresh hash; a flush that fails leaves its renamed hash for the next run.
 * Each renamed hash is one transaction on the platform path, so one audit entry per flush.
 */
export async function flushDemand(valkey: Redis, tenantDb: TenantDb): Promise<{ events: number }> {
  try {
    await valkey.rename(PENDING_KEY, `${FLUSHING_PREFIX}${String(Date.now())}`);
  } catch {
    // Nothing pending.
  }
  let events = 0;
  let cursor = '0';
  const keys: string[] = [];
  do {
    const [next, found] = await valkey.scan(cursor, 'MATCH', `${FLUSHING_PREFIX}*`, 'COUNT', 100);
    cursor = next;
    keys.push(...found);
  } while (cursor !== '0');

  for (const key of keys.sort()) {
    const counts = await valkey.hgetall(key);
    const rows = Object.entries(counts).flatMap(([field, value]) => {
      const parsed = parseField(field);
      const n = Number(value);
      return parsed && Number.isInteger(n) && n > 0 ? [{ ...parsed, n }] : [];
    });
    if (rows.length > 0) {
      await tenantDb.system('analytics.demand-flush', async (tx) => {
        for (const r of rows) {
          // Counted per day, so each event is placed at noon of that day in the store's time.
          await tx.$executeRaw`
            INSERT INTO demand_events (store_id, product_id, kind, data_source, occurred_at)
            SELECT s.id, ${r.productId}::uuid, ${r.kind}::"DemandKind", 'CHECKOUT',
                   (${r.day}::date + time '12:00')::timestamp AT TIME ZONE s.timezone
              FROM stores s, generate_series(1, ${r.n}::int)
             WHERE s.id = ${r.storeId}::uuid`;
          events += r.n;
        }
        const days = new Set(rows.map((r) => `${r.storeId}|${r.day}`));
        for (const pair of days) {
          const [storeId, day] = pair.split('|') as [string, string];
          await rebuildRollups(tx, storeId, day, day);
        }
      });
    }
    await valkey.del(key);
  }
  return { events };
}
