import type { RatesStaleEmailPayload } from '@zewarhub/contracts';
import { cleanText, emailLayout, type RenderedEmail } from './email-layout.js';

const METAL_NAMES = {
  en: { GOLD: 'gold', SILVER: 'silver', PLATINUM: 'platinum', PALLADIUM: 'palladium' },
  ur: { GOLD: 'سونے', SILVER: 'چاندی', PLATINUM: 'پلاٹینم', PALLADIUM: 'پیلیڈیم' },
} as const;

/** Sent once per store for each rate that went out of date while formula prices depended on it. */
export function renderRatesStaleEmail(payload: RatesStaleEmailPayload): RenderedEmail {
  const store = cleanText(payload.storeName);
  const name = cleanText(payload.name);
  const count = String(payload.variants);
  const date = payload.rateDate.slice(0, 10);
  const copy =
    payload.locale === 'ur'
      ? {
          subject: `${store}: ${METAL_NAMES.ur[payload.metal]} کی قیمتیں روک دی گئی ہیں`,
          greeting: `${name}، السلام علیکم،`,
          body: `${METAL_NAMES.ur[payload.metal]} کا تازہ ترین ریٹ ${date} کا ہے اور اب پرانا ہو چکا ہے۔ اس لیے ریٹ سے بننے والی ${count} قیمتیں پچھلی قیمت پر روک دی گئی ہیں۔`,
          next: 'نیا ریٹ آتے ہی یہ قیمتیں خود بخود دوبارہ حساب ہو جائیں گی۔ چاہیں تو ان ویریئنٹس کی قیمت خود مقرر کر سکتے ہیں۔',
          action: 'پروڈکٹس دیکھیں',
          footnote: `آپ کو یہ ای میل اس لیے ملی کیونکہ آپ ${store} کا انتظام کرتے ہیں۔`,
        }
      : {
          subject: `${store}: ${METAL_NAMES.en[payload.metal]} prices are on hold`,
          greeting: `Hello ${name},`,
          body: `The latest ${METAL_NAMES.en[payload.metal]} rate is from ${date} and is now out of date, so ${count} prices worked out from it are held at their last value instead of being recalculated.`,
          next: 'They update by themselves as soon as a new rate is entered. You can also set those prices yourself.',
          action: 'View products',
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
