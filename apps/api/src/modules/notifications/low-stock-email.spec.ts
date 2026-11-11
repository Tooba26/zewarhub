import type { LowStockEmailPayload } from '@zewarhub/contracts';
import { describe, expect, it } from 'vitest';
import { renderLowStockEmail } from './low-stock-email.js';

const base: LowStockEmailPayload = {
  to: 'owner@example.com',
  name: 'Ayesha',
  locale: 'en',
  storeName: 'Noor Jewellers',
  productTitle: 'Polki jhumka',
  variant: 'Large · JHM-12',
  onHand: 2,
  lowThreshold: 3,
  url: 'http://localhost:3000/en/seller/stores/x/products/y',
};

describe('low-stock emails', () => {
  it('name the piece, the count and the level, with a link', () => {
    const email = renderLowStockEmail(base);
    expect(email.subject).toBe('Noor Jewellers: low stock for Polki jhumka');
    expect(email.text).toContain('Polki jhumka (Large · JHM-12) is down to 2 in stock');
    expect(email.text).toContain('low-stock level of 3');
    expect(email.text).toContain(base.url);
  });

  it('are written in Urdu for Urdu speakers', () => {
    const email = renderLowStockEmail({ ...base, locale: 'ur', productTitle: 'پولکی جھمکے' });
    expect(email.subject).toContain('اسٹاک کم ہے');
    expect(email.html).toContain('dir="rtl"');
  });

  it('do not let a product title inject markup', () => {
    const email = renderLowStockEmail({ ...base, productTitle: '<img src=x onerror=alert(1)>' });
    expect(email.html).not.toContain('<img src=x');
  });
});
