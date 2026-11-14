/* eslint-disable no-console -- a command-line tool that reports to the person running it */
import { PrismaPg } from '@prisma/adapter-pg';
import { z } from 'zod';
import { PrismaClient } from '../generated/prisma/client.js';
import { loadEnv } from '../platform/config/config.module.js';

/**
 * Sends background jobs again after Valkey lost data (deployment guide, "Backup and restore").
 * Events published since `--since` are marked unpublished, and the outbox relay queues them again
 * within a second. Jobs are safe to repeat: emails are skipped if already sent (processed_events),
 * and the other jobs check the state of what they work on before acting.
 *
 *   pnpm --filter @zewarhub/api outbox:replay --since=2026-11-17T08:00:00Z [--type=store.screen] [--apply]
 *
 * Without --apply it only reports what it would replay. Every applied replay is audited.
 */
const parsed = z
  .object({
    since: z.iso.datetime({ offset: true }),
    type: z.string().min(1).optional(),
    apply: z.literal('true').optional(),
  })
  .safeParse(
    Object.fromEntries(
      process.argv.slice(2).map((arg) => {
        const match = /^--([a-z]+)(?:=(.*))?$/.exec(arg);
        return match ? [match[1], match[2] ?? 'true'] : ['invalid', arg];
      }),
    ),
  );
if (!parsed.success) {
  console.error('Usage: outbox:replay --since=<ISO time> [--type=<event type>] [--apply]');
  process.exit(2);
}
const { since, type, apply } = parsed.data;

const env = loadEnv();
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) });

try {
  const where = {
    publishedAt: { gte: new Date(since) },
    ...(type ? { type } : {}),
  };
  const counts = await prisma.outboxEvent.groupBy({ by: ['type'], where, _count: { _all: true } });
  if (counts.length === 0) {
    console.log('No published events in that window.');
  } else {
    for (const c of counts) console.log(`${c.type}: ${String(c._count._all)}`);
  }
  if (apply && counts.length > 0) {
    const [updated] = await prisma.$transaction([
      prisma.outboxEvent.updateMany({
        where,
        data: { publishedAt: null, attempts: 0, nextAttemptAt: new Date(), lastError: null },
      }),
      prisma.auditLog.create({
        data: {
          action: 'outbox.replayed',
          outcome: 'success',
          actorUserId: null,
          metadata: { since, type: type ?? null, via: 'cli' },
        },
      }),
    ]);
    console.log(
      `Marked ${String(updated.count)} events for replay. The relay queues them shortly.`,
    );
  } else if (counts.length > 0) {
    console.log('Dry run. Add --apply to replay these events.');
  }
} finally {
  await prisma.$disconnect();
}
