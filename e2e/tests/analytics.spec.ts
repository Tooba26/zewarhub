import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ORIGIN, sellerWithStore } from './stores-api.js';

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ') ?? ''}`)).toEqual([]);
}

const CSV = [
  'product_ref,type,title_en,title_ur,sku,price,metal,purity',
  'ring,fine,Polki ring,پولکی انگوٹھی,AN-RING-1,85000,GOLD,22K',
  'set,fine,Bridal set,دلہن سیٹ,AN-SET-1,450000,GOLD,22K',
  'studs,fine,Silver studs,,AN-STUD-1,6500,SILVER,925',
].join('\r\n');

/** Products through the CSV import API, then demo sales through the seed command. */
async function seededStore(page: Page, label: string) {
  const seller = await sellerWithStore(page, label, 'Noor Analytics');
  const checked = await page.request.post(`/api/v1/stores/${seller.storeId}/imports`, {
    data: CSV,
    headers: { origin: ORIGIN, 'content-type': 'text/csv' },
  });
  expect(checked.status()).toBe(201);
  const { id } = (await checked.json()) as { id: string };
  const committed = await page.request.post(
    `/api/v1/stores/${seller.storeId}/imports/${id}/commit`,
    { headers: { origin: ORIGIN } },
  );
  expect(committed.status()).toBe(200);
  execFileSync(
    'docker',
    [
      'compose',
      'exec',
      '-T',
      'api',
      'node',
      'dist/scripts/seed-demo.js',
      seller.storeId,
      '--days=120',
      '--seed=0.3',
    ],
    { cwd: REPO_ROOT, stdio: 'pipe' },
  );
  return seller;
}

test('a seller reads demo analytics, changes the range and downloads an export', async ({
  page,
}) => {
  const { storeId } = await seededStore(page, 'analytics');
  await page.goto(`/en/seller/stores/${storeId}/analytics`);

  await expect(page.getByRole('heading', { level: 1, name: 'Analytics' })).toBeVisible();
  await expect(page.getByText('Demo data', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: '30 days' })).toHaveAttribute('aria-current', 'true');
  await expect(page.getByText('Revenue', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Revenue over time' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Best sellers' })).toBeVisible();
  await expectAccessible(page);

  // The chart's values are also a table.
  await page
    .getByRole('heading', { name: 'Revenue over time' })
    .locator('..')
    .getByRole('button', { name: 'Show table' })
    .click();
  await expect(page.getByRole('table', { name: 'Revenue over time' })).toBeVisible();

  await page.getByRole('link', { name: '12 months' }).click();
  await expect(page).toHaveURL(/preset=12m/);
  await expect(page.getByRole('heading', { name: 'Orders over time' })).toBeVisible();

  await page.getByRole('radio', { name: 'Daily totals (CSV)' }).check();
  await page.getByRole('button', { name: 'Prepare export' }).click();
  const row = page.getByRole('listitem').filter({ hasText: 'Daily totals (CSV)' }).first();
  await expect(row.getByText('Ready')).toBeVisible({ timeout: 30_000 });
  await expect(row).toContainText('demo data');
  const download = page.waitForEvent('download');
  await row.getByRole('button', { name: /Download/ }).click();
  expect((await download).suggestedFilename()).toMatch(/^daily-totals-.*-demo\.csv$/);
});

test('the Urdu analytics page reads right to left and offers an Urdu PDF', async ({ page }) => {
  const { storeId } = await seededStore(page, 'analytics-ur');
  await page.goto(`/ur/seller/stores/${storeId}/analytics?preset=90d`);

  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { level: 1, name: 'تجزیہ' })).toBeVisible();
  await expect(page.getByText('نمونہ ڈیٹا', { exact: true })).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('radio', { name: 'خلاصہ رپورٹ (PDF)' }).check();
  await expect(page.getByRole('radio', { name: 'اردو' })).toBeChecked();
  await page.getByRole('button', { name: 'ایکسپورٹ تیار کریں' }).click();
  const row = page.getByRole('listitem').filter({ hasText: 'خلاصہ رپورٹ (PDF)' }).first();
  await expect(row.getByText('تیار', { exact: true })).toBeVisible({ timeout: 30_000 });
  const download = page.waitForEvent('download');
  await row.getByRole('button', { name: /ڈاؤن لوڈ/ }).click();
  expect((await download).suggestedFilename()).toMatch(/^sales-summary-.*-demo-ur\.pdf$/);
});
