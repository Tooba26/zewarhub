import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { OUTBOX_EVENTS, OutboxEventType, OutboxPayload } from '@zewarhub/contracts';
import type { Prisma } from '../../generated/prisma/client.js';

type OutboxWriter = Pick<Prisma.TransactionClient, 'outboxEvent'>;

@Injectable()
export class OutboxService {
  /**
   * Records an event using the caller's transaction, so the event commits or rolls back with the
   * change it announces. Pass the transaction client, not the root client, inside a transaction.
   */
  async enqueue<T extends OutboxEventType>(
    db: OutboxWriter,
    type: T,
    payload: OutboxPayload<T>,
  ): Promise<string> {
    const definition = OUTBOX_EVENTS[type];
    const id = randomUUID();
    await db.outboxEvent.create({
      data: {
        id,
        type,
        queue: definition.queue,
        payload: definition.payload.parse(payload),
      },
    });
    return id;
  }
}
