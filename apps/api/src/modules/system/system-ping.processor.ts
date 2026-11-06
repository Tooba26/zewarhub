import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { OUTBOX_EVENTS, type OutboxEventType } from '@zewarhub/contracts';
import { Job } from 'bullmq';
import { PrismaService } from '../../platform/database/prisma.service.js';

const HANDLER = 'system.ping.v1';

/**
 * Proves the pipeline from outbox to queue to worker, and sets the pattern for real handlers:
 * validate the payload, then do the work and record it in a single transaction.
 */
@Processor('system')
export class SystemPingProcessor extends WorkerHost {
  private readonly logger = new Logger(SystemPingProcessor.name);

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async process(job: Job): Promise<{ duplicate: boolean }> {
    const type = job.name as OutboxEventType;
    const eventId = job.id;
    if (!eventId || !(type in OUTBOX_EVENTS)) {
      throw new Error(`Unsupported job: ${job.name}`);
    }
    OUTBOX_EVENTS[type].payload.parse(job.data);

    const { count } = await this.prisma.processedEvent.createMany({
      data: [{ eventId, handler: HANDLER }],
      skipDuplicates: true,
    });
    const duplicate = count === 0;
    this.logger.log({ eventId, duplicate }, 'Processed system.ping');
    return { duplicate };
  }
}
