import { describe, expect, it } from 'vitest';
import { renderAuthEmail } from './auth-email.js';

const base = { to: 'a@example.com', url: 'http://localhost:3000/en/verify-email?token=abc' };

describe('auth emails', () => {
  it('writes English emails left to right, with the link in both parts', () => {
    const email = renderAuthEmail('auth.verify-email', { ...base, name: 'Ayesha', locale: 'en' });
    expect(email.subject).toBe('Confirm your email address');
    expect(email.html).toContain('lang="en" dir="ltr"');
    expect(email.html).toContain(base.url);
    expect(email.text).toContain(base.url);
  });

  it('writes Urdu emails right to left, keeping the link left to right', () => {
    const email = renderAuthEmail('auth.reset-password', { ...base, name: 'عائشہ', locale: 'ur' });
    expect(email.html).toContain('lang="ur" dir="rtl"');
    expect(email.html).toContain('<p dir="ltr"');
    expect(email.subject).toMatch(/[؀-ۿ]/);
  });

  it('escapes names so they cannot inject HTML', () => {
    const email = renderAuthEmail('auth.verify-email', {
      ...base,
      name: '<img src=x onerror=alert(1)>',
      locale: 'en',
    });
    expect(email.html).not.toContain('<img');
    expect(email.html).toContain('&lt;img');
  });

  it('removes line breaks from names so they cannot forge text', () => {
    const email = renderAuthEmail('auth.verify-email', {
      ...base,
      name: 'Ayesha\nClick here: http://evil.example',
      locale: 'en',
    });
    expect(email.text.split('\n')[0]).toBe('Hello Ayesha Click here: http://evil.example,');
  });
});
