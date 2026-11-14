import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import {
  appealEmailPayloadSchema,
  authEmailPayloadSchema,
  enquiryEmailPayloadSchema,
  lowStockEmailPayloadSchema,
  ratesStaleEmailPayloadSchema,
  staffInvitationPayloadSchema,
  storeStatusEmailPayloadSchema,
} from '@zewarhub/contracts';
import { Job } from 'bullmq';
import { PrismaService } from '../../platform/database/prisma.service.js';
import { renderAuthEmail, type AuthEmailKind } from './auth-email.js';
import type { RenderedEmail } from './email-layout.js';
import { renderInvitationEmail } from './invitation-email.js';
import { renderLowStockEmail } from './low-stock-email.js';
import { renderRatesStaleEmail } from './rates-stale-email.js';
import { renderEnquiryEmail } from './enquiry-email.js';
import { renderAppealEmail } from './appeal-email.js';
import { renderStatusEmail } from './status-email.js';
import { MailerService } from '../../platform/mail/mailer.service.js';

const HANDLER = 'notifications.email.v1';
const AUTH_KINDS = new Set<string>(['auth.verify-email', 'auth.reset-password']);

/** Validates the payload for its kind and renders it, or refuses kinds this worker does not send. */
function render(kind: string, data: unknown): { to: string; email: RenderedEmail } {
  if (AUTH_KINDS.has(kind)) {
    const payload = authEmailPayloadSchema.parse(data);
    return { to: payload.to, email: renderAuthEmail(kind as AuthEmailKind, payload) };
  }
  if (kind === 'store.staff-invitation') {
    const payload = staffInvitationPayloadSchema.parse(data);
    return { to: payload.to, email: renderInvitationEmail(payload) };
  }
  if (kind === 'store.status-email') {
    const payload = storeStatusEmailPayloadSchema.parse(data);
    return { to: payload.to, email: renderStatusEmail(payload) };
  }
  if (kind === 'store.appeal-email') {
    const payload = appealEmailPayloadSchema.parse(data);
    return { to: payload.to, email: renderAppealEmail(payload) };
  }
  if (kind === 'inventory.low-stock') {
    const payload = lowStockEmailPayloadSchema.parse(data);
    return { to: payload.to, email: renderLowStockEmail(payload) };
  }
  if (kind === 'store.enquiry') {
    const payload = enquiryEmailPayloadSchema.parse(data);
    return { to: payload.to, email: renderEnquiryEmail(payload) };
  }
  if (kind === 'pricing.rates-stale') {
    const payload = ratesStaleEmailPayloadSchema.parse(data);
    return { to: payload.to, email: renderRatesStaleEmail(payload) };
  }
  throw new Error(`Unsupported job: ${kind}`);
}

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
    if (!eventId) throw new Error('Job without an ID');
    const { to, email } = render(job.name, job.data);

    const already = await this.prisma.processedEvent.findUnique({
      where: { eventId_handler: { eventId, handler: HANDLER } },
    });
    if (already) return { sent: false };

    await this.mailer.send(to, email);
    await this.prisma.processedEvent.createMany({
      data: [{ eventId, handler: HANDLER }],
      skipDuplicates: true,
    });
    // The address is personal data, so only the event and kind are logged.
    this.logger.log({ eventId, kind: job.name }, 'Sent email');
    return { sent: true };
  }
}
