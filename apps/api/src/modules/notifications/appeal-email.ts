import type { AppealEmailPayload } from '@zewarhub/contracts';
import { cleanText, emailLayout, type RenderedEmail } from './email-layout.js';

const oneLine = (value: string) =>
  value
    .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 2000);

export function renderAppealEmail(payload: AppealEmailPayload): RenderedEmail {
  const store = cleanText(payload.storeName);
  const name = cleanText(payload.name);
  const response = oneLine(payload.response);
  const granted = payload.outcome === 'GRANTED';
  const copy =
    payload.locale === 'ur'
      ? {
          subject: granted ? `${store} کی اپیل منظور ہو گئی` : `${store} کی اپیل کا فیصلہ`,
          greeting: `${name}، السلام علیکم،`,
          body: granted
            ? `آپ کی اپیل منظور ہو گئی ہے، اور ${store} کا دوبارہ جائزہ لیا جا رہا ہے۔`
            : `ہم نے ${store} کی اپیل پر غور کیا، مگر فیصلہ برقرار ہے۔`,
          responseLabel: 'زیور ہب کا جواب',
          action: 'درخواست دیکھیں',
          footnote: 'آپ کو یہ ای میل اس لیے ملی کیونکہ آپ نے زیور ہب پر اپیل کی تھی۔',
        }
      : {
          subject: granted ? `Appeal granted for ${store}` : `Decision on the appeal for ${store}`,
          greeting: `Hello ${name},`,
          body: granted
            ? `Your appeal was granted, and ${store} is being reviewed again.`
            : `We considered the appeal for ${store}, but the decision stands.`,
          responseLabel: 'ZewarHub response',
          action: 'View application',
          footnote: 'You are receiving this because you appealed a decision on ZewarHub.',
        };
  return emailLayout({
    locale: payload.locale,
    subject: copy.subject,
    greeting: copy.greeting,
    paragraphs: [copy.body, `${copy.responseLabel}: ${response}`],
    action: copy.action,
    url: payload.url,
    footnote: copy.footnote,
  });
}
