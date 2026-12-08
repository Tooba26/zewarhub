import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { staffMember } from './accounts.js';
import { sellerWithStore, write } from './stores-api.js';

const RING = fileURLToPath(new URL('../fixtures/ring.jpg', import.meta.url));
const AI_RING = fileURLToPath(new URL('../fixtures/ring-ai.jpg', import.meta.url));

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ') ?? ''}`)).toEqual([]);
}

async function draft(page: Page, storeId: string, titleEn: string): Promise<string> {
  const response = await write(page.request, 'post', `/v1/stores/${storeId}/products`, {
    productType: 'FINE_JEWELLERY',
    titleEn,
  });
  expect(response.status()).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

test.describe('product media', () => {
  test('photos need an AI answer first; AI signs warn the seller and go to staff', async ({
    page,
    browser,
  }) => {
    test.setTimeout(240_000);
    const stamp = String(Date.now()).slice(-6);
    const seller = await sellerWithStore(page, 'media', `Noor Jewellers ${stamp}`);
    const title = `Ruby ring ${stamp}`;
    const productId = await draft(page, seller.storeId, title);
    await page.goto(`/en/seller/stores/${seller.storeId}/products/${productId}?step=media`);
    await expect(page.getByRole('heading', { name: 'Photos and videos' })).toBeVisible();

    // Nothing is chosen in advance, and nothing uploads until there is an answer.
    for (const name of [/^No AI/, /^Edited with AI/, /^Made with AI/]) {
      await expect(page.getByRole('radio', { name })).not.toBeChecked();
    }
    // Photos come first on this step; the try-on image has its own picker below.
    const files = page.locator('input[type="file"]').first();
    await files.setInputFiles(RING);
    await expect(page.getByText('Choose an answer about AI first.')).toBeVisible();
    await expect(page.getByText('No photos yet. Publishing needs at least one.')).toBeVisible();

    // A photo whose metadata says it was generated, declared as not AI.
    await page.getByRole('radio', { name: /^No AI/ }).check();
    await files.setInputFiles(AI_RING);
    await expect(page.getByText('Cover', { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText('This file has signs of AI use')).toBeVisible();
    await expectAccessible(page);

    // Staff see it with the signs, decide, and give a reason.
    const context = await browser.newContext();
    const admin = await context.newPage();
    await staffMember(admin, 'media-admin', 'ADMIN');
    await admin.goto('/en/admin/disputes');
    const dispute = admin.getByRole('listitem').filter({ hasText: title });
    await expect(dispute.getByText('Metadata AI source: trainedAlgorithmicMedia')).toBeVisible();
    await expect(dispute.getByText('Detection is not proof.', { exact: false })).toBeVisible();
    await expectAccessible(admin);
    await dispute
      .getByLabel('If upheld, the answer becomes')
      .selectOption({ label: 'Made with AI' });
    await dispute.getByLabel(/^Reason/).fill('IPTC metadata names a generative model.');
    await dispute.getByRole('button', { name: 'Uphold and correct' }).click();
    await expect(dispute).toHaveCount(0);
    await admin.goto('/en/admin/disputes?status=UPHELD');
    await expect(admin.getByRole('listitem').filter({ hasText: title })).toContainText(
      'IPTC metadata names a generative model.',
    );
    await context.close();

    // The seller sees the outcome, and the corrected answer.
    await page.reload();
    await expect(page.getByText('Staff reviewed the AI answer and corrected it')).toBeVisible();
    await expect(page.getByLabel('AI use')).toHaveValue('AI_GENERATED');
  });

  test('a CSV import reports every problem before anything is saved', async ({ page }) => {
    test.setTimeout(180_000);
    const stamp = String(Date.now()).slice(-6);
    const seller = await sellerWithStore(page, 'import', `Kangan Ghar ${stamp}`);
    await page.goto(`/en/seller/stores/${seller.storeId}/products`);
    await page.getByRole('link', { name: 'Import CSV' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Import products from CSV' }),
    ).toBeVisible();
    await expectAccessible(page);

    const csv = [
      'product_ref,type,title_en,title_ur,category,sku,price,stock,metal,purity,net_weight_g',
      `bangle,fine,Gold bangle ${stamp},سونے کا کنگن,bangles-bracelets,BG-${stamp}-S,95000,4,gold,22k,8.5`,
      `bangle,,,,,BG-${stamp}-M,99000,2,,,8.9`,
      `,fine,Broken ring ${stamp},,rings,BR-${stamp},not-a-price,1,gold,22k,3`,
    ].join('\n');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'bangles.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv),
    });
    await expect(page.getByRole('heading', { name: 'Check results' })).toBeVisible();
    await expect(page.getByText('Some rows need fixing')).toBeVisible();
    const broken = page.getByRole('row').filter({ hasText: `BR-${stamp}` });
    await expect(broken).toContainText('Needs fixing');
    await expect(broken).toContainText('price');
    await expect(page.getByRole('link', { name: 'Download rows with problems' })).toBeVisible();
    await expectAccessible(page);

    await page.getByRole('button', { name: 'Create 1 product' }).click();
    await expect(page.getByText('1 product was created as drafts.')).toBeVisible();
    await page.getByRole('link', { name: 'See your drafts' }).click();
    await expect(page.getByText(`Gold bangle ${stamp}`)).toBeVisible();
    await expect(page.getByText(`Broken ring ${stamp}`)).toHaveCount(0);
  });
});
