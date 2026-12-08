import { fileURLToPath } from 'node:url';
import { expect, type Browser, type Locator, type Page } from '@playwright/test';
import { staffMember } from './accounts.js';
import { fillByApi, moveByApi, sellerWithStore, submitByApi } from './stores-api.js';

const RING = fileURLToPath(new URL('../fixtures/ring.jpg', import.meta.url));

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A field by its exact label. Required fields end in an asterisk, which this allows for. */
export const field = (scope: Page | Locator, label: string) =>
  scope.getByLabel(new RegExp(`^${escape(label)}\\s*\\*?$`));

/** A seller whose store went through review and was approved by an admin. */
export async function approvedSeller(page: Page, browser: Browser, label: string, name: string) {
  const seller = await sellerWithStore(page, label, name);
  const { version } = await fillByApi(page.request, seller.storeId);
  await submitByApi(page.request, seller.storeId, version);
  const context = await browser.newContext();
  const admin = await context.newPage();
  await staffMember(admin, `${label}-admin`, 'ADMIN');
  await moveByApi(admin.request, seller.storeId, { to: 'UNDER_REVIEW' });
  await moveByApi(admin.request, seller.storeId, { to: 'APPROVED', reason: 'Documents verified.' });
  await context.close();
  return seller;
}

export async function startProduct(page: Page, storeId: string, name: string) {
  await page.goto(`/en/seller/stores/${storeId}/products`);
  await page.getByRole('button', { name: 'New product' }).click();
  const dialog = page.getByRole('dialog', { name: 'New product' });
  // The store sells one type, so it is already chosen.
  await expect(dialog.getByRole('radio', { name: 'Fine jewellery' })).toBeChecked();
  await field(dialog, 'Name in English').fill(name);
  await dialog.getByRole('button', { name: 'Start draft' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

/** Fills every step that publishing needs, through the editor's own forms. */
export async function completeProduct(page: Page, sku: string) {
  await field(page, 'Name in Urdu').fill('پولکی جھمکے');
  await field(page, 'Description in English').fill(
    'Hand-set polki jhumkay in 22K gold, finished in our Lahore workshop.',
  );
  await field(page, 'Category').selectOption({ label: 'Earrings and jhumkay' });
  await field(page, 'Tags').fill('bridal, mehndi');
  await page.getByRole('button', { name: 'Next' }).click();

  // A photo, with the AI question answered first.
  await expect(page.getByRole('heading', { name: 'Photos and videos' })).toBeFocused();
  await page.getByRole('radio', { name: /^No AI/ }).check();
  // Photos come first on this step; the try-on image has its own picker below.
  await page.locator('input[type="file"]').first().setInputFiles(RING);
  await expect(page.getByText('Cover', { exact: true })).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Next' }).click();

  await expect(page.getByRole('heading', { name: 'What it is made of' })).toBeFocused();
  await field(page, 'Metal').selectOption({ label: 'Gold' });
  await page.getByRole('button', { name: /22K/ }).click();
  await expect(field(page, 'Purity (parts per 1000)')).toHaveValue('916');
  await page.getByRole('button', { name: 'Next' }).click();

  await field(page, 'Variant name').fill('Pair');
  await field(page, 'SKU').fill(sku);
  await field(page, 'Price in rupees').fill('186500');
  await field(page, 'Gross weight (g)').fill('12.4');
  await field(page, 'Net metal weight (g)').fill('11.664');
  await expect(page.getByText('About 1 tola')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible({
    timeout: 15_000,
  });
}
