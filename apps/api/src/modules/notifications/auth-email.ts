import type { AuthEmailPayload } from '@zewarhub/contracts';
import { cleanText, emailLayout, type RenderedEmail } from './email-layout.js';

export type { RenderedEmail };

export type AuthEmailKind = 'auth.verify-email' | 'auth.reset-password';

const COPY = {
  en: {
    'auth.verify-email': {
      subject: 'Confirm your email address',
      greeting: (name: string) => `Hello ${name},`,
      body: 'Confirm your email address to finish creating your ZewarHub account.',
      action: 'Confirm email address',
      expiry: 'This link expires in 24 hours.',
      ignore: 'If you did not create an account, you can ignore this email.',
    },
    'auth.reset-password': {
      subject: 'Reset your password',
      greeting: (name: string) => `Hello ${name},`,
      body: 'Someone asked to reset the password for your ZewarHub account.',
      action: 'Choose a new password',
      expiry: 'This link expires in 30 minutes and can be used once.',
      ignore: 'If this was not you, ignore this email. Your password has not changed.',
    },
  },
  ur: {
    'auth.verify-email': {
      subject: 'اپنا ای میل پتا تصدیق کریں',
      greeting: (name: string) => `${name}، السلام علیکم،`,
      body: 'زیور ہب اکاؤنٹ مکمل کرنے کے لیے اپنا ای میل پتا تصدیق کریں۔',
      action: 'ای میل پتا تصدیق کریں',
      expiry: 'یہ لنک 24 گھنٹے میں ختم ہو جائے گا۔',
      ignore: 'اگر آپ نے اکاؤنٹ نہیں بنایا تو اس ای میل کو نظر انداز کر دیں۔',
    },
    'auth.reset-password': {
      subject: 'اپنا پاس ورڈ دوبارہ ترتیب دیں',
      greeting: (name: string) => `${name}، السلام علیکم،`,
      body: 'کسی نے آپ کے زیور ہب اکاؤنٹ کا پاس ورڈ دوبارہ ترتیب دینے کی درخواست کی ہے۔',
      action: 'نیا پاس ورڈ منتخب کریں',
      expiry: 'یہ لنک 30 منٹ میں ختم ہو جائے گا اور صرف ایک بار استعمال ہو سکتا ہے۔',
      ignore: 'اگر یہ آپ نہیں تھے تو اس ای میل کو نظر انداز کر دیں۔ آپ کا پاس ورڈ نہیں بدلا۔',
    },
  },
} as const;

export function renderAuthEmail(kind: AuthEmailKind, payload: AuthEmailPayload): RenderedEmail {
  const copy = COPY[payload.locale][kind];
  return emailLayout({
    locale: payload.locale,
    subject: copy.subject,
    greeting: copy.greeting(cleanText(payload.name)),
    paragraphs: [copy.body],
    action: copy.action,
    url: payload.url,
    footnote: `${copy.expiry} ${copy.ignore}`,
  });
}
