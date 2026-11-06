/* eslint-disable no-console -- command-line output */
import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { loadEnv } from '../platform/config/config.module.js';

const TIMEOUT_MS = 30_000;

/** Sends a job through the real pipeline and waits for the running worker to process it. */
const env = loadEnv();
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: env.DATABASE_URL }),
});

const id = randomUUID();
await prisma.outboxEvent.create({
  data: {
    id,
    type: 'system.ping',
    queue: 'system',
    payload: { requestedAt: new Date().toISOString(), note: 'job:ping' },
  },
});
console.log(`Queued event ${id}. Waiting for the worker...`);

const deadline = Date.now() + TIMEOUT_MS;
let processed = null;
while (!processed && Date.now() < deadline) {
  processed = await prisma.processedEvent.findFirst({ where: { eventId: id } });
  if (!processed) await new Promise((resolve) => setTimeout(resolve, 250));
}
await prisma.$disconnect();

if (!processed) {
  console.error(`Not processed within ${TIMEOUT_MS / 1000}s. Is the worker running?`);
  process.exit(1);
}
console.log(`Processed by ${processed.handler} at ${processed.processedAt.toISOString()}`);
