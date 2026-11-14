import { createHmac } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { AUTH_VALKEY } from '../../platform/auth/auth.tokens.js';
import { InjectEnv } from '../../platform/config/config.module.js';
import type { Env } from '../../platform/config/env.js';

/** Pending counts, one hash field per store, product, local day and kind. */
export const PENDING_KEY = 'demand:pending';
/** Each flush renames the pending hash to one of these first, so no count is lost or doubled. */
export const FLUSHING_PREFIX = 'demand:flushing:';
/** Two days, so a view near midnight is still recognised the next morning. */
const SEEN_SECONDS = 2 * 86_400;

export type DemandKind = 'VIEW' | 'ENQUIRY';

export const fieldOf = (storeId: string, productId: string, day: string, kind: DemandKind) =>
  `${storeId}|${productId}|${day}|${kind}`;

export function parseField(field: string) {
  const [storeId, productId, day, kind] = field.split('|');
  if (!storeId || !productId || !day || (kind !== 'VIEW' && kind !== 'ENQUIRY')) return null;
  return { storeId, productId, day, kind: kind };
}

/**
 * Counts views and enquiries in Valkey instead of writing a row per page view. A worker job moves
 * the counts into `demand_events` every few minutes and rebuilds only the days it touched, so a
 * busy product page costs two Valkey commands, not a database write.
 *
 * A visitor is counted once per product per day. Visitors are recognised by a keyed hash of their
 * address and browser, kept for two days; the address itself is never stored.
 */
@Injectable()
export class DemandCounter {
  constructor(
    @Inject(AUTH_VALKEY) private readonly valkey: Redis,
    @InjectEnv() private readonly env: Env,
  ) {}

  private visitor(ip: string | undefined, agent: string | undefined): string {
    return createHmac('sha256', this.env.BETTER_AUTH_SECRET)
      .update(`${ip ?? 'unknown'}|${agent ?? ''}`)
      .digest('base64url')
      .slice(0, 22);
  }

  async view(
    storeId: string,
    productId: string,
    day: string,
    ip: string | undefined,
    agent: string | undefined,
  ): Promise<boolean> {
    const seen = await this.valkey.set(
      `demand:seen:${productId}:${day}:${this.visitor(ip, agent)}`,
      '1',
      'EX',
      SEEN_SECONDS,
      'NX',
    );
    if (seen !== 'OK') return false;
    await this.valkey.hincrby(PENDING_KEY, fieldOf(storeId, productId, day, 'VIEW'), 1);
    return true;
  }

  async enquiry(storeId: string, productId: string, day: string): Promise<void> {
    await this.valkey.hincrby(PENDING_KEY, fieldOf(storeId, productId, day, 'ENQUIRY'), 1);
  }
}
