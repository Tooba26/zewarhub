import { Module } from '@nestjs/common';
import { AuthEmailProcessor } from './auth-email.processor.js';
import { MailerService } from '../../platform/mail/mailer.service.js';

/** Runs in the worker only. The API writes emails to the outbox and never sends them itself. */
@Module({ providers: [MailerService, AuthEmailProcessor] })
export class NotificationsModule {}
