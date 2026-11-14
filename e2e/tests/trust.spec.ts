import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { staffMember } from './accounts.js';
import { seededStore } from './demo-store.js';

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ') ?? ''}`)).toEqual([]);
}

test('an admin enters a gold rate and a seller prices a ring from it', async ({
  page,
  browser,
}) => {
  const context = await browser.newContext();
  const admin = await context.newPage();
  await staffMember(admin, 'rates-admin', 'ADMIN');
  await admin.goto('/en/admin/rates');
  await expect(admin.getByRole('heading', { level: 1, name: 'Metal rates' })).toBeVisible();
  await admin.getByLabel('Metal').selectOption('GOLD');
  await admin.getByLabel('Entered as').selectOption('TOLA');
  await admin.getByLabel(/^Price in rupees/).fill('291,600');
  await admin.getByRole('button', { name: 'Save rate' }).click();
  await expect(admin.getByText('Rate saved.', { exact: false })).toBeVisible();
  await expectAccessible(admin);
  await context.close();

  const { storeId } = await seededStore(page, 'pricing');
  await page.goto(`/en/seller/stores/${storeId}/products`);
  await page.getByRole('link', { name: 'Polki ring' }).first().click();
  await page.waitForURL(/\/products\/[0-9a-f-]{36}/);
  const url = page.url().split('?')[0] ?? '';
  await page.goto(`${url}?step=variants`);
  await expect(page.getByRole('heading', { name: 'Price from the metal rate' })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Work out this price from the metal rate' }).check();
  await page.getByLabel('Making charge (Rs)').fill('5000');
  await page.getByLabel('Markup (%)').fill('5');
  await page.getByRole('button', { name: 'Save and calculate' }).click();
  // 10 g × 0.916 × Rs 25,000 = Rs 229,000; + Rs 5,000; + 5% = Rs 245,700.
  await expect(page.getByText("Price follows today's rate")).toBeVisible();
  await expect(page.getByText(/Rs\s?245,700/).first()).toBeVisible();
  await expectAccessible(page);

  // A certificate without a document is declared by the seller.
  await page.goto(`${url}?step=details`);
  await page.getByLabel('Type').selectOption('CERTIFICATE');
  await page.getByLabel(/^Issued by/).fill('PGTL Lahore');
  await page.getByLabel(/^Number/).fill('C-2231');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('Declared by seller')).toBeVisible();
});

test('a seller publishes policies and sees the trust score rise', async ({ page }) => {
  const { storeId } = await seededStore(page, 'trust-profile');
  await page.goto(`/en/seller/stores/${storeId}/profile`);
  await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
  await expect(page.getByText('Your score starts once the store is approved.')).toBeVisible();
  await page
    .getByLabel('Returns and exchanges (English)')
    .fill('Returns within 7 days in original condition, with the receipt and certificate.');
  await page
    .getByLabel('Delivery (English)')
    .fill('Insured delivery across Pakistan in 3 to 5 working days, tracked by courier.');
  await page.getByRole('button', { name: 'Save policies' }).click();
  await expect(page.getByText('Policies saved.')).toBeVisible();
  const policies = page
    .getByRole('listitem')
    .filter({ hasText: 'Returns and delivery policies published' });
  await expect(policies.getByText('Met', { exact: false })).toBeVisible();
  await expectAccessible(page);

  await page.goto(`/ur/seller/stores/${storeId}/profile`);
  await expect(page.getByRole('heading', { level: 1, name: 'پروفائل' })).toBeVisible();
  await expectAccessible(page);
});
