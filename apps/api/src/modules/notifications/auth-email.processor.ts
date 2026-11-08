import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { authEmailPayloadSchema } from '@zewarhub/contracts';
import { Job } from 'bullmq';
import { PrismaService } from '../../platform/database/prisma.service.js';
import { renderAuthEmail, type AuthEmailKind } from './auth-email.js';
import { MailerService } from './mailer.service.js';

const HANDLER = 'notifications.auth-email.v1';
const KINDS = new Set<string>(['auth.verify-email', 'auth.reset-password']);

/**
 * Delivery is at-least-once. An event already recorded as sent is skipped, so a redelivered job
 * does not send a second email. A crash between sending and recording can still send twice, which
 * is the safer failure for a one-time link.
 */
@Processor('notifications')
export class AuthEmailProcessor extends WorkerHost {
  private readonly logger = new Logger(AuthEmailProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: MailerService,
  ) {
    super();
  }

  async process(job: Job): Promise<{ sent: boolean }> {
    const eventId = job.id;
    if (!eventId || !KINDS.has(job.name)) throw new Error(`Unsupported job: ${job.name}`);
    const payload = authEmailPayloadSchema.parse(job.data);

    const already = await this.prisma.processedEvent.findUnique({
      where: { eventId_handler: { eventId, handler: HANDLER } },
    });
    if (already) return { sent: false };

    await this.mailer.send(payload.to, renderAuthEmail(job.name as AuthEmailKind, payload));
    await this.prisma.processedEvent.createMany({
      data: [{ eventId, handler: HANDLER }],
      skipDuplicates: true,
    });
    // The address is personal data, so only the event and kind are logged.
    this.logger.log({ eventId, kind: job.name }, 'Sent auth email');
    return { sent: true };
  }
}
