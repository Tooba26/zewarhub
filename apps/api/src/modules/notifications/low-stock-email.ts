import type { LowStockEmailPayload } from '@zewarhub/contracts';
import { cleanText, emailLayout, type RenderedEmail } from './email-layout.js';

/** Sent once when a variant falls to its low-stock level, not again until it recovers. */
export function renderLowStockEmail(payload: LowStockEmailPayload): RenderedEmail {
  const store = cleanText(payload.storeName);
  const name = cleanText(payload.name);
  const product = cleanText(payload.productTitle);
  const variant = cleanText(payload.variant);
  const item = variant ? `${product} (${variant})` : product;
  const onHand = String(payload.onHand);
  const threshold = String(payload.lowThreshold);
  const copy =
    payload.locale === 'ur'
      ? {
          subject: `${store}: ${product} کا اسٹاک کم ہے`,
          greeting: `${name}، السلام علیکم،`,
          body: `${item} کا اسٹاک ${onHand} رہ گیا ہے، جو آپ کی مقرر کردہ حد ${threshold} کے برابر یا اس سے کم ہے۔`,
          next: 'اسٹاک بڑھنے کے بعد دوبارہ کم ہونے پر ہی اگلی اطلاع آئے گی۔',
          action: 'پروڈکٹ دیکھیں',
          footnote: `آپ کو یہ ای میل اس لیے ملی کیونکہ آپ ${store} کا انتظام کرتے ہیں۔`,
        }
      : {
          subject: `${store}: low stock for ${product}`,
          greeting: `Hello ${name},`,
          body: `${item} is down to ${onHand} in stock, at or below your low-stock level of ${threshold}.`,
          next: 'You will hear again only after stock recovers and falls back to this level.',
          action: 'View product',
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
