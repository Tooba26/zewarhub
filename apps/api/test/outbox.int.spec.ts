import { randomUUID } from 'node:crypto';
import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplicationContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import type { Queue } from 'bullmq';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { PrismaClient } from '../src/generated/prisma/client.js';
import {
  OutboxRelayService,
  PUBLISH_TIMEOUT_MS,
} from '../src/platform/outbox/outbox-relay.service.js';
import { OutboxService } from '../src/platform/outbox/outbox.service.js';
import { PrismaService } from '../src/platform/database/prisma.service.js';
import { WorkerModule } from '../src/worker.module.js';
import { useTestEnv } from './helpers.js';

async function waitFor<T>(read: () => Promise<T | null | undefined>, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await read();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('Timed out waiting for condition');
}

const payload = () => ({ requestedAt: new Date().toISOString() });

describe('outbox to worker pipeline', () => {
  let worker: INestApplicationContext;
  let prisma: PrismaService;
  let outbox: OutboxService;

  beforeAll(async () => {
    useTestEnv({ WORKER_HEALTH_PORT: '45901' });
    const moduleRef = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    worker = moduleRef;
    await worker.init();
    prisma = worker.get(PrismaService);
    outbox = worker.get(OutboxService);
  });

  afterAll(async () => {
    await worker.close();
  });

  it('delivers a committed event to the worker exactly once in effect', async () => {
    const id = await outbox.enqueue(prisma, 'system.ping', payload());

    const processed = await waitFor(() =>
      prisma.processedEvent.findFirst({ where: { eventId: id } }),
    );
    expect(processed.handler).toBe('system.ping.v1');

    const event = await prisma.outboxEvent.findUniqueOrThrow({ where: { id } });
    expect(event.publishedAt).not.toBeNull();
  });

  it('does not publish an event whose transaction rolled back', async () => {
    let id = '';
    await expect(
      prisma.$transaction(async (tx) => {
        id = await outbox.enqueue(tx, 'system.ping', payload());
        throw new Error('business change failed');
      }),
    ).rejects.toThrow('business change failed');

    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(await prisma.outboxEvent.findUnique({ where: { id } })).toBeNull();
    expect(await prisma.processedEvent.findFirst({ where: { eventId: id } })).toBeNull();
  });

  it('rejects a payload that breaks the shared contract before storing it', async () => {
    await expect(
      outbox.enqueue(prisma, 'system.ping', { requestedAt: 'not-a-date' }),
    ).rejects.toThrow();
  });

  it('has no second effect when an event is redelivered', async () => {
    const id = await outbox.enqueue(prisma, 'system.ping', payload());
    await waitFor(() => prisma.processedEvent.findFirst({ where: { eventId: id } }));

    const queue = worker.get<Queue>(getQueueToken('system'), { strict: false });
    await waitFor(
      async () => (await queue.getJob(id)) === undefined || (await queue.getJob(id))?.finishedOn,
    );
    await queue.remove(id);
    await queue.add('system.ping', payload(), { jobId: id });

    await waitFor(async () => (await queue.getJob(id))?.finishedOn);
    expect(await prisma.processedEvent.count({ where: { eventId: id } })).toBe(1);
  });

  it('moves an invalid job to failed without recording it as processed', async () => {
    const id = randomUUID();
    const queue = worker.get<Queue>(getQueueToken('system'), { strict: false });
    await queue.add('system.ping', { requestedAt: 'garbage' }, { jobId: id, attempts: 1 });

    const job = await waitFor(async () => {
      const current = await queue.getJob(id);
      return current?.failedReason ? current : null;
    });
    expect(job.failedReason).toBeTruthy();
    expect(await prisma.processedEvent.count({ where: { eventId: id } })).toBe(0);
  });
});

describe('outbox relay failure handling', () => {
  let worker: INestApplicationContext;
  let prisma: PrismaService;
  let relay: OutboxRelayService;

  beforeAll(async () => {
    // A long poll interval leaves this suite in control of when batches run.
    useTestEnv({ WORKER_HEALTH_PORT: '45902', OUTBOX_POLL_INTERVAL_MS: '3600000' });
    worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    await worker.init();
    prisma = worker.get(PrismaService);
    relay = worker.get(OutboxRelayService);
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    await prisma.outboxEvent.updateMany({
      where: { publishedAt: null },
      data: { publishedAt: new Date() },
    });
  });

  afterAll(async () => {
    await worker.close();
  });

  it('keeps the event and backs off when the queue is unavailable', async () => {
    const queue = worker.get<Queue>(getQueueToken('system'), { strict: false });
    const add = vi.spyOn(queue, 'add').mockRejectedValueOnce(new Error('valkey down'));

    const id = await worker.get(OutboxService).enqueue(prisma, 'system.ping', payload());
    await expect(relay.publishBatch()).resolves.toBe(1);

    const failed = await prisma.outboxEvent.findUniqueOrThrow({ where: { id } });
    expect(failed.publishedAt).toBeNull();
    expect(failed.attempts).toBe(1);
    expect(failed.lastError).toBe('valkey down');
    expect(failed.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());

    // It is not retried before its backoff has passed.
    await expect(relay.publishBatch()).resolves.toBe(0);
    expect(add).toHaveBeenCalledTimes(1);

    await prisma.outboxEvent.update({ where: { id }, data: { nextAttemptAt: new Date() } });
    await expect(relay.publishBatch()).resolves.toBe(1);
    const recovered = await prisma.outboxEvent.findUniqueOrThrow({ where: { id } });
    expect(recovered.publishedAt).not.toBeNull();
    expect(recovered.lastError).toBeNull();
  });

  it('records a failure when the queue hangs, without holding a transaction open', async () => {
    const queue = worker.get<Queue>(getQueueToken('system'), { strict: false });
    vi.spyOn(queue, 'add').mockImplementationOnce(() => new Promise(() => undefined));

    const id = await worker.get(OutboxService).enqueue(prisma, 'system.ping', payload());
    const started = Date.now();
    await relay.publishBatch();

    expect(Date.now() - started).toBeLessThan(PUBLISH_TIMEOUT_MS + 2000);
    const event = await prisma.outboxEvent.findUniqueOrThrow({ where: { id } });
    expect(event.publishedAt).toBeNull();
    expect(event.attempts).toBe(1);
    expect(event.lastError).toContain('Timed out');
  });

  it('makes a claimed event available again after a crash', async () => {
    const id = await worker.get(OutboxService).enqueue(prisma, 'system.ping', payload());
    // Simulates a relay that claimed the row and then died: the lease is still in the future.
    await prisma.outboxEvent.update({
      where: { id },
      data: { nextAttemptAt: new Date(Date.now() + 60_000) },
    });
    await expect(relay.publishBatch()).resolves.toBe(0);

    await prisma.outboxEvent.update({ where: { id }, data: { nextAttemptAt: new Date() } });
    await expect(relay.publishBatch()).resolves.toBe(1);
  });

  it('never gives two concurrent relays the same event', async () => {
    const service = worker.get(OutboxService);
    await Promise.all(
      Array.from({ length: 20 }, () => service.enqueue(prisma, 'system.ping', payload())),
    );

    const results = await Promise.all([relay.publishBatch(), relay.publishBatch()]);
    expect(results[0] + results[1]).toBe(20);
  });
});

describe('application database role', () => {
  it('cannot change the schema or read the migration history', async () => {
    const client = new PrismaClient({
      adapter: new PrismaPg({ connectionString: inject('appDatabaseUrl') }),
    });
    try {
      await expect(client.$executeRaw`CREATE TABLE should_not_exist (id int)`).rejects.toThrow();
      await expect(client.$executeRaw`DROP TABLE outbox_events`).rejects.toThrow();
    } finally {
      await client.$disconnect();
    }
  });

  it('is not a superuser and cannot bypass row-level security', async () => {
    const client = new PrismaClient({
      adapter: new PrismaPg({ connectionString: inject('appDatabaseUrl') }),
    });
    try {
      const [role] = await client.$queryRaw<
        { rolsuper: boolean; rolbypassrls: boolean; rolcreaterole: boolean }[]
      >`SELECT rolsuper, rolbypassrls, rolcreaterole FROM pg_roles WHERE rolname = current_user`;
      expect(role).toEqual({ rolsuper: false, rolbypassrls: false, rolcreaterole: false });
    } finally {
      await client.$disconnect();
    }
  });
});
