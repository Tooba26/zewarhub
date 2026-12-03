import { describe, expect, it } from 'vitest';
import { portalOf } from './auth.js';

describe('portalOf', () => {
  const link = (callback: string) =>
    `http://localhost:4000/v1/auth/verify-email?token=t&callbackURL=${encodeURIComponent(callback)}`;

  it('sends sellers back to the seller sign-in', () => {
    expect(portalOf(link('/en/sell/sign-in'))).toBe('seller');
    expect(portalOf(link('http://localhost:3000/ur/reset-password?portal=seller'))).toBe('seller');
  });

  it('treats everything else as a customer', () => {
    expect(portalOf(link('/en/sign-in'))).toBe('customer');
    expect(portalOf(link('http://localhost:3000/en/reset-password'))).toBe('customer');
    expect(portalOf(link('/en/sign-in?portal=sellers'))).toBe('customer');
    expect(portalOf(undefined)).toBe('customer');
    expect(portalOf('not a url at all %%%')).toBe('customer');
  });
});
