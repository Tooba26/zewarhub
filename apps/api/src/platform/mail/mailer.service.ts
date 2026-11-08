import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

/**
 * Sends through any SMTP server, so the platform is not tied to one email provider. Locally this
 * is Mailpit, which keeps every message for inspection and delivers nothing.
 */
@Injectable()
export class MailerService implements OnModuleDestroy {
  private readonly transport: Transporter;

  constructor(@InjectEnv() private readonly env: Env) {
    const url = new URL(env.SMTP_URL);
    const secure = url.protocol === 'smtps:';
    this.transport = createTransport({
      host: url.hostname,
      port: url.port ? Number(url.port) : secure ? 465 : 587,
      secure,
      ...(url.username
        ? {
            auth: {
              user: decodeURIComponent(url.username),
              pass: decodeURIComponent(url.password),
            },
          }
        : {}),
      // A stuck mail server must not hold a worker slot indefinitely.
      connectionTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }

  async send(to: string, email: RenderedEmail): Promise<void> {
    await this.transport.sendMail({
      from: this.env.EMAIL_FROM,
      to,
      subject: email.subject,
      text: email.text,
      html: email.html,
    });
  }

  onModuleDestroy(): void {
    this.transport.close();
  }
}
