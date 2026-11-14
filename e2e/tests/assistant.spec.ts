import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { seededStore } from './demo-store.js';

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ') ?? ''}`)).toEqual([]);
}

test('a seller asks the assistant and sees checked figures', async ({ page }) => {
  const { storeId } = await seededStore(page, 'assistant');
  await page.goto(`/en/seller/stores/${storeId}/assistant`);
  await expect(page.getByRole('heading', { level: 1, name: 'Assistant' })).toBeVisible();
  await expect(page.getByText('0 of 40 AI requests used today')).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('button', { name: 'How did my store do in the last 30 days?' }).click();
  await expect(page.getByText('Every figure checked against your data')).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText(/revenue was Rs [\d,]+ from [\d,]+ orders/)).toBeVisible();
  await expect(page.getByRole('table', { name: /Sales summary/ })).toBeVisible();
  await expect(page.getByText('Demo data, not real sales').first()).toBeVisible();

  // A follow-up in the same conversation.
  await page.getByLabel('Your question').fill('What is running low on stock?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByText('Nothing is running low.').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('2 of 40 AI requests used today')).toBeVisible();
  await expectAccessible(page);
});

test('the analytics page writes a checked summary and shows a labelled forecast', async ({
  page,
}) => {
  const { storeId } = await seededStore(page, 'ai-summary');
  await page.goto(`/en/seller/stores/${storeId}/analytics`);
  await expect(page.getByRole('heading', { name: 'Next 14 days (forecast)' })).toBeVisible();
  await expect(page.getByText(/Worked out in code, not by AI/)).toBeVisible();

  await page.getByRole('button', { name: 'Write summary' }).click();
  await expect(page.getByText('Every figure checked against your data')).toBeVisible({
    timeout: 30_000,
  });
  await expectAccessible(page);
});

test('a seller drafts a title with AI and uses it in the editor', async ({ page }) => {
  const { storeId } = await seededStore(page, 'ai-suggest');
  await page.goto(`/en/seller/stores/${storeId}/products`);
  await page.getByRole('link', { name: 'Polki ring' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Polki ring' })).toBeVisible();

  await page.getByRole('button', { name: 'Suggest text with AI' }).click();
  await page.getByRole('checkbox', { name: 'Description in English' }).uncheck();
  await page.getByRole('button', { name: 'Draft suggestions' }).click();
  await expect(page.getByText('Polki ring – handcrafted')).toBeVisible({ timeout: 30_000 });
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Use this' }).click();
  await expect(page.getByRole('textbox', { name: /^Name in English/ })).toHaveValue(
    'Polki ring – handcrafted',
  );
  await page.getByRole('button', { name: 'Done with suggestions' }).click();
  await expect(page.getByText('You used this draft.')).toBeVisible();
});

test('the Urdu assistant page reads right to left', async ({ page }) => {
  const { storeId } = await seededStore(page, 'assistant-ur');
  await page.goto(`/ur/seller/stores/${storeId}/assistant`);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { level: 1, name: 'اسسٹنٹ' })).toBeVisible();
  await page.getByRole('button', { name: 'کس چیز کا اسٹاک کم ہو رہا ہے؟' }).click();
  await expect(page.getByText('ہر عدد کی آپ کے ڈیٹا سے تصدیق ہو گئی')).toBeVisible({
    timeout: 30_000,
  });
  await expectAccessible(page);
});
