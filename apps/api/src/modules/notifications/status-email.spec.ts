import type { StoreStatusEmailPayload } from '@zewarhub/contracts';
import { describe, expect, it } from 'vitest';
import { renderStatusEmail } from './status-email.js';

const base: StoreStatusEmailPayload = {
  to: 'owner@example.com',
  name: 'Ayesha',
  locale: 'en',
  storeName: 'Noor Jewellers',
  status: 'SUBMITTED',
  reopened: false,
  reason: null,
  url: 'http://localhost:3000/en/seller/stores/x/application',
};

describe('status emails', () => {
  it('has a message for every status in both languages', () => {
    for (const locale of ['en', 'ur'] as const) {
      for (const status of [
        'SUBMITTED',
        'UNDER_REVIEW',
        'MORE_INFO_REQUIRED',
        'APPROVED',
        'REJECTED',
        'SUSPENDED',
      ] as const) {
        const email = renderStatusEmail({ ...base, locale, status });
        expect(email.subject).toContain('Noor Jewellers');
        expect(email.text).toContain(base.url);
      }
    }
  });

  it('includes the reason, escaped and on one line', () => {
    const email = renderStatusEmail({
      ...base,
      status: 'MORE_INFO_REQUIRED',
      reason: 'Please upload a clearer CNIC.\nLink: <script>x</script>',
    });
    expect(email.text).toContain('Reason: Please upload a clearer CNIC. Link: <script>x</script>');
    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('&lt;script&gt;');
  });

  it('says when a review is reopened', () => {
    expect(renderStatusEmail({ ...base, status: 'UNDER_REVIEW', reopened: true }).subject).toBe(
      'Noor Jewellers is being reviewed again',
    );
  });

  it('writes Urdu right to left', () => {
    const email = renderStatusEmail({ ...base, locale: 'ur', status: 'APPROVED' });
    expect(email.html).toContain('dir="rtl"');
    expect(email.subject).toMatch(/[؀-ۿ]/);
  });
});
