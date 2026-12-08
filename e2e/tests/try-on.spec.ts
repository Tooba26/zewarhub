import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { approvedSeller, completeProduct, field, startProduct } from './catalog-kit.js';

const EARRING = fileURLToPath(new URL('../fixtures/earring.png', import.meta.url));
const DRESS = fileURLToPath(new URL('../fixtures/dress.jpg', import.meta.url));

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ') ?? ''}`)).toEqual([]);
}

test.describe('try-on', () => {
  test('a seller cuts a piece out of a photo, and a customer tries it on', async ({
    page,
    browser,
  }) => {
    test.setTimeout(360_000);
    const stamp = String(Date.now()).slice(-6);
    const seller = await approvedSeller(page, browser, 'tryon', `Jhumka Ghar ${stamp}`);
    await startProduct(page, seller.storeId, `Emerald drop ${stamp}`);
    await completeProduct(page, `DRP-${stamp}`);
    const productId = /products\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? '';
    const editor = `/en/seller/stores/${seller.storeId}/products/${productId}`;

    // The seller's tool: the background goes, the seller gives the real size, then it is checked.
    await page.goto(`${editor}?step=media`);
    await expect(page.getByRole('heading', { name: 'Try-on image' })).toBeVisible();
    await expect(page.getByText('This piece has no try-on image yet.')).toBeVisible();
    await page.locator('input[type="file"]').nth(1).setInputFiles(EARRING);
    await expect(page.getByRole('img', { name: /^The cut-out/ })).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Save try-on image' }).click();
    await expect(
      page.getByText('Enter a whole number of millimetres between 3 and 600.'),
    ).toBeVisible();
    await field(page, 'Longest side, in mm').fill('40');
    await page.getByRole('button', { name: 'Save try-on image' }).click();
    await expect(page.getByText('Ready', { exact: true })).toBeVisible({ timeout: 60_000 });
    // The margin was trimmed, so the 200 by 400 pixel drop is 20 by 40 mm.
    await expect(page.getByText('20 × 40 mm')).toBeVisible();
    await expectAccessible(page);

    // Stock it and publish it.
    await page.goto(`${editor}?step=stock`);
    await field(page, 'How many').fill('3');
    await page.getByRole('button', { name: 'Record' }).click();
    await expect(page.getByText('Stock updated.')).toBeVisible();
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Publish now' }).click();
    await expect(
      page.getByRole('heading', { level: 1 }).locator('xpath=..').getByText('Published'),
    ).toBeVisible();

    // A customer, in a browser with no account.
    const context = await browser.newContext();
    const shopper = await context.newPage();
    await shopper.goto(`/en/stores/${seller.storeId}/products/${productId}`);
    // Elsewhere on the site the camera is off.
    const [opened] = await Promise.all([
      shopper.waitForResponse((r) => r.url().includes('/en/try-on') && r.status() === 200),
      shopper.getByRole('link', { name: 'Try it on' }).click(),
    ]);
    expect(opened.headers()['permissions-policy']).toContain('camera=(self)');
    await expect(shopper.getByRole('heading', { level: 1, name: 'Try it on' })).toBeVisible();
    await expect(shopper.getByText('Earring · 20 × 40 mm')).toBeVisible();
    await expect(shopper.getByText('Nothing is uploaded.', { exact: false })).toBeVisible();
    await expectAccessible(shopper);

    // A photo with no face in it: the model runs in the browser and says so, and the piece can
    // still be moved by hand.
    const picker = shopper.locator('input[type="file"]');
    await picker.setInputFiles(DRESS);
    await expect(shopper.getByText('No face found. Drag the pieces into place.')).toBeVisible({
      timeout: 90_000,
    });
    await expect(
      shopper.getByRole('img', { name: 'Preview of the pieces on your picture' }),
    ).toBeVisible();
    await expect(
      shopper.getByText('Approximate preview: size and colour may differ.'),
    ).toBeVisible();
    await shopper.getByRole('button', { name: 'Move down' }).click();
    await shopper.getByLabel(/^Size:/).fill('150');
    await expect(shopper.getByText('Size: 150%')).toBeVisible();
    await expectAccessible(shopper);

    // Beside the dress, at true scale, and saved as a picture.
    await shopper.getByRole('button', { name: 'Beside your dress' }).click();
    await picker.setInputFiles(DRESS);
    await expect(shopper.getByText('Every piece is drawn at the same scale.')).toBeVisible();
    const [download] = await Promise.all([
      shopper.waitForEvent('download'),
      shopper.getByRole('button', { name: 'Save image' }).click(),
    ]);
    expect(download.suggestedFilename()).toBe('zewarhub-try-on.png');

    // The same page in Urdu, right to left.
    await shopper.goto(`/ur/try-on?items=${seller.storeId}:${productId}`);
    await expect(shopper.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(shopper.getByRole('heading', { level: 1, name: 'پہن کر دیکھیں' })).toBeVisible();
    await expectAccessible(shopper);

    // A link with nothing that can be tried on says so.
    await shopper.goto('/en/try-on?items=not-a-piece');
    await expect(shopper.getByText('Nothing to try on')).toBeVisible();
    await context.close();
  });
});
