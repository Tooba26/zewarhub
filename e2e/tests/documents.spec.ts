import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signIn, signUpAndVerify, uniqueEmail } from './accounts.js';

const PDF = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\ntrailer\n%%EOF\n');

/** Built at run time, so this test file is not itself flagged by antivirus. */
const EICAR = Buffer.from(
  [
    'X5O!P%@AP[4',
    String.fromCharCode(92),
    'PZX54(P^)7CC)7}$',
    'EICAR-STANDARD-',
    'ANTIVIRUS-TEST-FILE!$H+H*',
  ].join(''),
);

async function ownerWithStore(page: Page, label: string) {
  const email = uniqueEmail(label);
  await signUpAndVerify(page, email, 'Doc Owner');
  await signIn(page, email);
  await expect(page).toHaveURL(/\/en\/seller$/);
  await page.getByLabel('Store name').fill('Paper Trail Jewels');
  await page.getByRole('button', { name: 'Start store' }).click();
  await page.getByRole('link', { name: /Documents/ }).click();
  await expect(page.getByRole('heading', { name: 'Verification documents' })).toBeVisible();
  return email;
}

async function choose(page: Page, name: string, mimeType: string, buffer: Buffer) {
  await page.waitForLoadState('networkidle');
  await page.locator('input[type="file"]').setInputFiles({ name, mimeType, buffer });
}

test.describe('verification documents', () => {
  test('a clean PDF is checked, then downloads as an attachment', async ({ page }) => {
    await ownerWithStore(page, 'docs-clean');
    await choose(page, 'cnic-front.pdf', 'application/pdf', PDF);

    const card = page.getByRole('listitem').filter({ hasText: 'cnic-front.pdf' });
    await expect(card.getByText('Ready', { exact: true })).toBeVisible({ timeout: 30_000 });

    const download = page.waitForEvent('download');
    await card.getByRole('button', { name: 'Download cnic-front.pdf' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('cnic-front.pdf');

    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(violations.map((v) => v.id)).toEqual([]);
  });

  test('a document can be removed with the small red cross, after confirming', async ({ page }) => {
    await ownerWithStore(page, 'docs-remove');
    await choose(page, 'old-bill.pdf', 'application/pdf', PDF);
    const card = page.getByRole('listitem').filter({ hasText: 'old-bill.pdf' });
    await expect(card.getByText('Ready', { exact: true })).toBeVisible({ timeout: 30_000 });

    const cross = card.getByRole('button', { name: 'Remove old-bill.pdf' });
    await expect(cross).toBeVisible();
    await cross.click();
    // Nothing is removed until the person confirms; "Keep" backs out.
    await card.getByRole('button', { name: 'Keep' }).click();
    await expect(card).toBeVisible();

    await cross.click();
    await card.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.getByRole('listitem').filter({ hasText: 'old-bill.pdf' })).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('old-bill.pdf')).toHaveCount(0);
  });

  test('the EICAR test file is rejected as malware and cannot be downloaded', async ({ page }) => {
    await ownerWithStore(page, 'docs-eicar');
    await choose(page, 'invoice.pdf', 'application/pdf', EICAR);

    const card = page.getByRole('listitem').filter({ hasText: 'invoice.pdf' });
    await expect(card.getByText('Rejected', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(card.getByText('It contains malware and was deleted.')).toBeVisible();
    await expect(card.getByRole('button', { name: /Download/ })).toHaveCount(0);
  });

  test('a file pretending to be a PDF is rejected', async ({ page }) => {
    await ownerWithStore(page, 'docs-fake');
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
    await choose(page, 'statement.pdf', 'application/pdf', png);
    const card = page.getByRole('listitem').filter({ hasText: 'statement.pdf' });
    await expect(card.getByText('Its contents do not match its file type.')).toBeVisible({
      timeout: 30_000,
    });
  });

  test('other kinds of file are refused before upload', async ({ page }) => {
    await ownerWithStore(page, 'docs-exe');
    await choose(page, 'setup.exe', 'application/x-msdownload', Buffer.from('MZ'));
    await expect(page.getByText('Choose a PDF, JPG, PNG or WebP file.')).toBeVisible();
  });

  test('the documents page is for owners only', async ({ page, browser }) => {
    await ownerWithStore(page, 'docs-private');
    const documentsPath = new URL(page.url()).pathname;

    const otherContext = await browser.newContext();
    const other = await otherContext.newPage();
    const otherEmail = uniqueEmail('docs-nosy');
    await signUpAndVerify(other, otherEmail);
    await signIn(other, otherEmail);
    await expect(other).toHaveURL(/\/en\/seller$/);
    const response = await other.goto(documentsPath);
    expect(response?.status()).toBe(404);
    await otherContext.close();
  });
});
