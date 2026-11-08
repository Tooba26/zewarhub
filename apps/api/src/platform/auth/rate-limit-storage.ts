import type { Redis } from 'ioredis';

/**
 * Fixed-window counter in Valkey. Incrementing and setting the expiry happen in one script, so
 * concurrent requests across API instances cannot both slip under the limit.
 */
const CONSUME = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
return { count, redis.call('PTTL', KEYS[1]) }
`;

export interface RateLimitRule {
  window: number;
  max: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  retryAfter: number | null;
}

export async function consumeRateLimit(
  valkey: Redis,
  key: string,
  rule: RateLimitRule,
): Promise<RateLimitDecision> {
  const [count, ttlMs] = (await valkey.eval(CONSUME, 1, key, String(rule.window * 1000))) as [
    number,
    number,
  ];
  if (count <= rule.max) return { allowed: true, retryAfter: null };
  return { allowed: false, retryAfter: Math.max(1, Math.ceil(ttlMs / 1000)) };
}

/** The storage shape Better Auth expects. Keys are namespaced so they never collide. */
export function valkeyRateLimitStorage(valkey: Redis) {
  return {
    consume: (key: string, rule: RateLimitRule) =>
      consumeRateLimit(valkey, `ratelimit:auth:${key}`, rule),
  };
}
