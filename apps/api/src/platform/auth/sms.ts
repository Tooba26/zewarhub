import type { MailerService } from '../mail/mailer.service.js';

/**
 * Sends text messages. Real delivery needs an SMS provider account and API key, which the platform
 * does not have yet, so only the development mailbox exists. A production adapter implements this
 * same interface.
 */
export interface SmsSender {
  readonly available: boolean;
  send(to: string, text: string): Promise<void>;
}

/** Development only: each message arrives in Mailpit as an email, so codes can be read locally. */
export class DevMailboxSms implements SmsSender {
  readonly available = true;

  constructor(private readonly mailer: MailerService) {}

  async send(to: string, text: string): Promise<void> {
    const digits = to.replace(/\D/g, '');
    await this.mailer.send(`sms+${digits}@sms.zewarhub.local`, {
      subject: `SMS to ${to}`,
      text,
      html: `<pre>${text.replaceAll('<', '&lt;')}</pre>`,
    });
  }
}

/** Phone verification is switched off until a provider is configured. */
export class UnavailableSms implements SmsSender {
  readonly available = false;

  send(): Promise<void> {
    return Promise.reject(new Error('No SMS provider is configured'));
  }
}

/** Pakistani mobile numbers in international form, for example +923001234567. */
export const PAKISTAN_MOBILE = /^\+923\d{9}$/;
