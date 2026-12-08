/* eslint-disable no-console -- a command-line tool that reports to the person running it */
import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { OUTBOX_EVENTS } from '@zewarhub/contracts';
import { z } from 'zod';
import { PrismaClient } from '../generated/prisma/client.js';
import { loadEnv } from '../platform/config/config.module.js';

/**
 * Queues style profile drafts for published products: those with no profile yet, or every one with
 * --all (after a change to the rules or the model). Products already drafted from the same details
 * and photos are skipped by the worker, so --all costs model calls only where something changed.
 *
 *   pnpm --filter @zewarhub/api profiles:backfill [--store=<id>] [--all] [--apply]
 *
 * Without --apply it only reports how many it would queue. Drafts go through the AI queue two at a
 * time, so a large backfill spreads out on its own.
 */
const parsed = z
  .object({
    store: z.uuid().optional(),
    all: z.literal('true').optional(),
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
  console.error('Usage: profiles:backfill [--store=<id>] [--all] [--apply]');
  process.exit(2);
}
const { store, all, apply } = parsed.data;
const BATCH = 500;

const env = loadEnv();
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) });

try {
  let after: string | undefined;
  let queued = 0;
  for (;;) {
    // Keyset paging over the published-feed index keeps each batch cheap on a large catalogue.
    const products = await prisma.product.findMany({
      where: {
        status: 'PUBLISHED',
        ...(store ? { storeId: store } : {}),
        ...(all ? {} : { style: { is: null } }),
        ...(after ? { id: { lt: after } } : {}),
      },
      orderBy: { id: 'desc' },
      take: BATCH,
      select: { id: true, storeId: true },
    });
    if (products.length === 0) break;
    after = products.at(-1)?.id;
    if (apply) {
      const definition = OUTBOX_EVENTS['ai.style-profile'];
      await prisma.outboxEvent.createMany({
        data: products.map((p) => ({
          id: randomUUID(),
          type: 'ai.style-profile',
          queue: definition.queue,
          payload: definition.payload.parse({ storeId: p.storeId, productId: p.id, force: false }),
        })),
      });
    }
    queued += products.length;
  }
  if (apply) {
    await prisma.auditLog.create({
      data: {
        action: 'style_profiles.backfilled',
        outcome: 'success',
        actorUserId: null,
        metadata: { store: store ?? null, all: Boolean(all), queued, via: 'cli' },
      },
    });
    console.log(`Queued ${String(queued)} style profile drafts.`);
  } else {
    console.log(`${String(queued)} products would be queued. Add --apply to queue them.`);
  }
} finally {
  await prisma.$disconnect();
}
