import type { StoreStatusEmailPayload } from '@zewarhub/contracts';
import { cleanText, emailLayout, type RenderedEmail } from './email-layout.js';

/** A reviewer's reason: kept whole, but on one line so it cannot forge lines in the text part. */
function cleanReason(value: string): string {
  return value
    .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 2000);
}

type Copy = { subject: string; body: string; action: string };
type Status = StoreStatusEmailPayload['status'];

const COPY: Record<'en' | 'ur', Record<Status | 'REOPENED', (store: string) => Copy>> = {
  en: {
    SUBMITTED: (store) => ({
      subject: `We received the application for ${store}`,
      body: `Thank you. The application for ${store} is in the review queue. We will email you when a reviewer picks it up.`,
      action: 'View application',
    }),
    UNDER_REVIEW: (store) => ({
      subject: `${store} is being reviewed`,
      body: `A reviewer has started checking the application for ${store}. There is nothing you need to do for now.`,
      action: 'View application',
    }),
    REOPENED: (store) => ({
      subject: `${store} is being reviewed again`,
      body: `ZewarHub has reopened the review of ${store}.`,
      action: 'View application',
    }),
    MORE_INFO_REQUIRED: (store) => ({
      subject: `More information needed for ${store}`,
      body: `Our reviewer needs a little more from you before ${store} can be approved. Open the application to see what to update, then submit it again.`,
      action: 'Update application',
    }),
    APPROVED: (store) => ({
      subject: `${store} is approved`,
      body: `Congratulations: ${store} is approved on ZewarHub. You can start setting up your catalogue.`,
      action: 'Open your store',
    }),
    REJECTED: (store) => ({
      subject: `Decision on ${store}`,
      body: `We are sorry: the application for ${store} was not approved.`,
      action: 'View application',
    }),
    SUSPENDED: (store) => ({
      subject: `${store} is suspended`,
      body: `${store} is suspended, so its listings are hidden. You can still see your own data.`,
      action: 'View store',
    }),
  },
  ur: {
    SUBMITTED: (store) => ({
      subject: `${store} کی درخواست موصول ہو گئی`,
      body: `شکریہ۔ ${store} کی درخواست جائزے کی قطار میں ہے۔ جب کوئی جائزہ کار اسے دیکھنا شروع کرے گا تو ہم آپ کو ای میل کریں گے۔`,
      action: 'درخواست دیکھیں',
    }),
    UNDER_REVIEW: (store) => ({
      subject: `${store} کا جائزہ لیا جا رہا ہے`,
      body: `ایک جائزہ کار نے ${store} کی درخواست کی جانچ شروع کر دی ہے۔ ابھی آپ کو کچھ کرنے کی ضرورت نہیں۔`,
      action: 'درخواست دیکھیں',
    }),
    REOPENED: (store) => ({
      subject: `${store} کا دوبارہ جائزہ لیا جا رہا ہے`,
      body: `زیور ہب نے ${store} کا جائزہ دوبارہ کھول دیا ہے۔`,
      action: 'درخواست دیکھیں',
    }),
    MORE_INFO_REQUIRED: (store) => ({
      subject: `${store} کے لیے مزید معلومات درکار ہیں`,
      body: `${store} کی منظوری سے پہلے ہمارے جائزہ کار کو آپ سے کچھ مزید معلومات چاہییں۔ درخواست کھول کر دیکھیں کیا اپ ڈیٹ کرنا ہے، پھر دوبارہ جمع کرائیں۔`,
      action: 'درخواست اپ ڈیٹ کریں',
    }),
    APPROVED: (store) => ({
      subject: `${store} منظور ہو گیا`,
      body: `مبارک ہو: ${store} زیور ہب پر منظور ہو گیا ہے۔ اب آپ اپنا کیٹلاگ تیار کر سکتے ہیں۔`,
      action: 'اپنا اسٹور کھولیں',
    }),
    REJECTED: (store) => ({
      subject: `${store} کے بارے میں فیصلہ`,
      body: `معذرت: ${store} کی درخواست منظور نہیں ہوئی۔`,
      action: 'درخواست دیکھیں',
    }),
    SUSPENDED: (store) => ({
      subject: `${store} معطل کر دیا گیا`,
      body: `${store} معطل ہے، اس لیے اس کی فہرستیں چھپا دی گئی ہیں۔ آپ اپنا ڈیٹا اب بھی دیکھ سکتے ہیں۔`,
      action: 'اسٹور دیکھیں',
    }),
  },
};

const REASON_LABEL = { en: 'Reason', ur: 'وجہ' } as const;
const GREETING = {
  en: (name: string) => `Hello ${name},`,
  ur: (name: string) => `${name}، السلام علیکم،`,
};
const FOOTNOTE = {
  en: 'You are receiving this because you own this store on ZewarHub.',
  ur: 'آپ کو یہ ای میل اس لیے ملی کیونکہ آپ زیور ہب پر اس اسٹور کے مالک ہیں۔',
};

export function renderStatusEmail(payload: StoreStatusEmailPayload): RenderedEmail {
  const store = cleanText(payload.storeName);
  const key = payload.reopened ? 'REOPENED' : payload.status;
  const copy = COPY[payload.locale][key](store);
  const reason = payload.reason ? cleanReason(payload.reason) : '';
  return emailLayout({
    locale: payload.locale,
    subject: copy.subject,
    greeting: GREETING[payload.locale](cleanText(payload.name)),
    paragraphs: reason ? [copy.body, `${REASON_LABEL[payload.locale]}: ${reason}`] : [copy.body],
    action: copy.action,
    url: payload.url,
    footnote: FOOTNOTE[payload.locale],
  });
}
