import type { EnquiryEmailPayload } from '@zewarhub/contracts';
import { cleanText, emailLayout, type RenderedEmail } from './email-layout.js';

/**
 * Tells owners and managers that a customer asked about a product. The customer's contact details
 * and message stay in the dashboard, so they are not copied into mailboxes.
 */
export function renderEnquiryEmail(payload: EnquiryEmailPayload): RenderedEmail {
  const store = cleanText(payload.storeName);
  const name = cleanText(payload.name);
  const product = cleanText(payload.productTitle);
  const copy =
    payload.locale === 'ur'
      ? {
          subject: `${store}: ${product} کے بارے میں نیا سوال`,
          greeting: `${name}، السلام علیکم،`,
          body: `ایک گاہک نے ${product} کے بارے میں پوچھا ہے۔`,
          next: 'پیغام اور رابطے کی تفصیلات ڈیش بورڈ میں موجود ہیں۔ جلد جواب دینے سے گاہک کا اعتماد بڑھتا ہے۔',
          action: 'سوال دیکھیں',
          footnote: `آپ کو یہ ای میل اس لیے ملی کیونکہ آپ ${store} کا انتظام کرتے ہیں۔`,
        }
      : {
          subject: `${store}: a new enquiry about ${product}`,
          greeting: `Hello ${name},`,
          body: `A customer has asked about ${product}.`,
          next: 'Their message and contact details are in your dashboard. A quick reply goes a long way.',
          action: 'View enquiry',
          footnote: `You are receiving this because you manage ${store} on ZewarHub.`,
        };
  return emailLayout({
    locale: payload.locale,
    subject: copy.subject,
    greeting: copy.greeting,
    paragraphs: [copy.body, copy.next],
    action: copy.action,
    url: payload.url,
    footnote: copy.footnote,
  });
}
