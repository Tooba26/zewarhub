import type { StaffInvitationPayload } from '@zewarhub/contracts';
import { cleanText, emailLayout, type RenderedEmail } from './email-layout.js';

const ROLE_NAMES = {
  en: { MANAGER: 'Manager', CATALOG_STAFF: 'Catalog staff', ANALYST: 'Analyst' },
  ur: { MANAGER: 'منیجر', CATALOG_STAFF: 'کیٹلاگ عملہ', ANALYST: 'تجزیہ کار' },
} as const;

export function renderInvitationEmail(payload: StaffInvitationPayload): RenderedEmail {
  const inviter = cleanText(payload.inviterName);
  const store = cleanText(payload.storeName);
  const roles = ROLE_NAMES[payload.locale] as Record<string, string>;
  const role = roles[payload.role] ?? payload.role;

  const copy =
    payload.locale === 'ur'
      ? {
          subject: `${store} کی ٹیم میں شامل ہونے کی دعوت`,
          body: `${inviter} نے آپ کو زیور ہب پر ${store} کی ٹیم میں بطور ${role} شامل ہونے کی دعوت دی ہے۔`,
          action: 'دعوت قبول کریں',
          expiry:
            'یہ دعوت 7 دن میں ختم ہو جائے گی۔ اسی ای میل پتے سے سائن ان کریں جس پر یہ بھیجی گئی ہے۔',
        }
      : {
          subject: `Join the ${store} team on ZewarHub`,
          body: `${inviter} has invited you to join ${store} on ZewarHub as ${role}.`,
          action: 'Accept invitation',
          expiry: 'This invitation expires in 7 days. Sign in with the address it was sent to.',
        };

  return emailLayout({
    locale: payload.locale,
    subject: copy.subject,
    paragraphs: [copy.body],
    action: copy.action,
    url: payload.url,
    footnote: copy.expiry,
  });
}
