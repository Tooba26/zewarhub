import type { RenderedEmail } from '../../platform/mail/mailer.service.js';

export type { RenderedEmail };

/** Values from users reach HTML only through this. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Line breaks or control characters in a name could forge extra lines in the plain-text part. */
export function cleanText(value: string): string {
  return (
    value
      .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
      .trim()
      .slice(0, 100) || '—'
  );
}

/**
 * One layout for every email, in both languages. Urdu is right to left, while the link stays left
 * to right so it can be read and copied.
 */
export function emailLayout(input: {
  locale: 'en' | 'ur';
  subject: string;
  greeting?: string;
  paragraphs: string[];
  action: string;
  url: string;
  footnote: string;
}): RenderedEmail {
  const brand = input.locale === 'ur' ? 'زیور ہب' : 'ZewarHub';
  const dir = input.locale === 'ur' ? 'rtl' : 'ltr';
  const font =
    input.locale === 'ur' ? "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif" : 'Georgia, serif';

  const text = [
    ...(input.greeting ? [input.greeting, ''] : []),
    ...input.paragraphs,
    '',
    `${input.action}: ${input.url}`,
    '',
    input.footnote,
    '',
    brand,
  ].join('\n');

  const paragraphs = [...(input.greeting ? [input.greeting] : []), ...input.paragraphs]
    .map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`)
    .join('\n      ');

  const html = `<!doctype html>
<html lang="${input.locale}" dir="${dir}">
<body style="margin:0;padding:24px;background:#f8f4ec;color:#241728;font-family:${font};line-height:1.7">
  <table role="presentation" width="100%" style="max-width:520px;margin:0 auto;background:#fffdf8;border:1px solid #ddd3c2;border-radius:12px">
    <tr><td style="padding:28px">
      <p style="margin:0 0 4px;color:#6f520e;font-weight:600">${brand}</p>
      ${paragraphs}
      <p style="margin:24px 0">
        <a href="${escapeHtml(input.url)}" style="display:inline-block;padding:12px 24px;border-radius:999px;background:#cfa64f;color:#241509;text-decoration:none;font-weight:600">${escapeHtml(input.action)}</a>
      </p>
      <p style="font-size:14px;color:#5e5163">${escapeHtml(input.footnote)}</p>
      <p dir="ltr" style="font-size:12px;color:#5e5163;word-break:break-all">${escapeHtml(input.url)}</p>
    </td></tr>
  </table>
</body>
</html>`;

  return { subject: input.subject, text, html };
}
