import type { AuthEmailPayload } from '@zewarhub/contracts';

export type AuthEmailKind = 'auth.verify-email' | 'auth.reset-password';

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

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

/** Names come from users, so every value is escaped before it reaches HTML. */
function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Line breaks or control characters in a name could forge extra lines in the plain-text part. */
function cleanName(name: string): string {
  return (
    name
      .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
      .trim()
      .slice(0, 100) || '—'
  );
}

export function renderAuthEmail(kind: AuthEmailKind, payload: AuthEmailPayload): RenderedEmail {
  const copy = COPY[payload.locale][kind];
  const name = cleanName(payload.name);
  const dir = payload.locale === 'ur' ? 'rtl' : 'ltr';
  const font =
    payload.locale === 'ur' ? "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif" : 'Georgia, serif';

  const text = [
    copy.greeting(name),
    '',
    copy.body,
    '',
    `${copy.action}: ${payload.url}`,
    '',
    copy.expiry,
    copy.ignore,
    '',
    payload.locale === 'ur' ? 'زیور ہب' : 'ZewarHub',
  ].join('\n');

  const html = `<!doctype html>
<html lang="${payload.locale}" dir="${dir}">
<body style="margin:0;padding:24px;background:#f8f4ec;color:#241728;font-family:${font};line-height:1.7">
  <table role="presentation" width="100%" style="max-width:520px;margin:0 auto;background:#fffdf8;border:1px solid #ddd3c2;border-radius:12px">
    <tr><td style="padding:28px">
      <p style="margin:0 0 4px;color:#6f520e;font-weight:600">${payload.locale === 'ur' ? 'زیور ہب' : 'ZewarHub'}</p>
      <p>${escapeHtml(copy.greeting(name))}</p>
      <p>${escapeHtml(copy.body)}</p>
      <p style="margin:24px 0">
        <a href="${escapeHtml(payload.url)}" style="display:inline-block;padding:12px 24px;border-radius:999px;background:#cfa64f;color:#241509;text-decoration:none;font-weight:600">${escapeHtml(copy.action)}</a>
      </p>
      <p style="font-size:14px;color:#5e5163">${escapeHtml(copy.expiry)}<br>${escapeHtml(copy.ignore)}</p>
      <p dir="ltr" style="font-size:12px;color:#5e5163;word-break:break-all">${escapeHtml(payload.url)}</p>
    </td></tr>
  </table>
</body>
</html>`;

  return { subject: copy.subject, text, html };
}
