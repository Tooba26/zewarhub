import { getQueueToken } from '@nestjs/bullmq';
import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { QUEUE_NAMES, QueueName } from '@zewarhub/contracts';
import type { Queue } from 'bullmq';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { withTimeout } from '../timeout.js';

const MAX_BACKOFF_MS = 5 * 60 * 1000;
export const PUBLISH_TIMEOUT_MS = 3000;
const CLAIM_LEASE_SECONDS = 60;

interface ClaimedEvent {
  id: string;
  type: string;
  queue: string;
  payload: unknown;
  attempts: number;
}

export function nextBackoffMs(attempts: number): number {
  return Math.min(1000 * 2 ** attempts, MAX_BACKOFF_MS);
}

/**
 * Moves committed outbox rows into BullMQ. Runs in the worker process only.
 *
 * Rows are claimed in a short transaction and published outside it, so a queue outage can never
 * hold a database transaction open. Claiming pushes `next_attempt_at` forward as a lease: other
 * relays skip the row, and if this process crashes the row becomes available again. A crash can
 * therefore republish an event, which is harmless: the event ID doubles as the BullMQ job ID, and
 * handlers are idempotent through `processed_events`.
 */
@Injectable()
export class OutboxRelayService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(OutboxRelayService.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<unknown> | undefined;
  private stopped = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly moduleRef: ModuleRef,
    @InjectEnv() private readonly env: Env,
  ) {}

  onApplicationBootstrap(): void {
    this.schedule();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    await this.running;
  }

  /** Publishes one batch and returns how many events were claimed. */
  async publishBatch(): Promise<number> {
    const events = await this.claimBatch();
    await Promise.all(events.map((event) => this.publish(event)));
    return events.length;
  }

  private claimBatch(): Promise<ClaimedEvent[]> {
    return this.prisma.$queryRaw<ClaimedEvent[]>`
      UPDATE outbox_events
      SET next_attempt_at = now() + make_interval(secs => ${CLAIM_LEASE_SECONDS})
      WHERE id IN (
        SELECT id FROM outbox_events
        WHERE published_at IS NULL AND next_attempt_at <= now()
        ORDER BY created_at
        LIMIT ${this.env.OUTBOX_BATCH_SIZE}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, type, queue, payload, attempts
    `;
  }

  private async publish(event: ClaimedEvent): Promise<void> {
    try {
      await withTimeout(
        this.queueFor(event.queue).add(event.type, event.payload, { jobId: event.id }),
        PUBLISH_TIMEOUT_MS,
      );
      await this.prisma.outboxEvent.update({
        where: { id: event.id },
        data: { publishedAt: new Date(), lastError: null },
      });
    } catch (error) {
      const attempts = event.attempts + 1;
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn({ eventId: event.id, attempts, err: error }, 'Outbox publish failed');
      await this.prisma.outboxEvent.update({
        where: { id: event.id },
        data: {
          attempts,
          lastError: message.slice(0, 1000),
          nextAttemptAt: new Date(Date.now() + nextBackoffMs(attempts)),
        },
      });
    }
  }

  private queueFor(name: string): Queue {
    if (!QUEUE_NAMES.includes(name as QueueName)) {
      throw new Error(`Unknown queue: ${name}`);
    }
    return this.moduleRef.get<Queue>(getQueueToken(name), { strict: false });
  }

  private schedule(): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.running = this.tick();
    }, this.env.OUTBOX_POLL_INTERVAL_MS);
  }

  private async tick(): Promise<void> {
    try {
      // Keep draining while full batches arrive, so a backlog does not wait for the poll interval.
      let claimed: number;
      do {
        claimed = await this.publishBatch();
      } while (!this.stopped && claimed === this.env.OUTBOX_BATCH_SIZE);
    } catch (error) {
      this.logger.error({ err: error }, 'Outbox relay cycle failed');
    } finally {
      this.schedule();
    }
  }
}
