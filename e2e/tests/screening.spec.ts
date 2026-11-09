import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { latestMessage, staffMember } from './accounts.js';
import { fillByApi, moveByApi, sellerWithStore, submitByApi, uniqueCnic } from './stores-api.js';

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ') ?? ''}`)).toEqual([]);
}

async function newPage(browser: Browser) {
  const context = await browser.newContext();
  return { context, page: await context.newPage() };
}

const statusBadge = (page: Page, text: string) =>
  page.getByRole('heading', { level: 1 }).locator('xpath=..').getByText(text, { exact: true });

/** A seller whose application is filled and submitted through the API. */
async function submittedStore(page: Page, label: string, name: string, cnic = uniqueCnic()) {
  const seller = await sellerWithStore(page, label, name);
  const { version } = await fillByApi(page.request, seller.storeId, { cnic });
  await submitByApi(page.request, seller.storeId, version);
  return seller;
}

test.describe('screening', () => {
  test('shows reviewers why a store was flagged, and the score decides nothing', async ({
    page,
    browser,
  }) => {
    test.setTimeout(240_000);
    const stamp = String(Date.now()).slice(-6);
    const cnic = uniqueCnic();
    const first = await newPage(browser);
    const firstName = `Original Gold ${stamp}`;
    await submittedStore(first.page, 'screen-first', firstName, cnic);
    const copyName = `Copycat Gold ${stamp}`;
    const copy = await submittedStore(page, 'screen-copy', copyName, cnic);

    const admin = await newPage(browser);
    await staffMember(admin.page, 'screen-admin', 'ADMIN');
    // Screening runs in the background after submission; the queue shows it once it is done.
    const card = admin.page.getByRole('listitem').filter({ hasText: copyName });
    await expect(async () => {
      await admin.page.goto('/en/admin/review?status=SUBMITTED');
      await expect(card.getByText('High risk · 40')).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 30_000 });

    await card.getByRole('link', { name: `Open case: ${copyName}` }).click();
    await expect(
      admin.page.getByText('Identity document or CNIC already used by another store'),
    ).toBeVisible();
    await expect(admin.page.getByRole('link', { name: firstName }).first()).toBeVisible();
    await expect(admin.page.getByText('CNIC', { exact: true }).first()).toBeVisible();
    await expect(admin.page.getByText(/never change a store's status/)).toBeVisible();
    // The finding changed nothing: the store is still waiting for a person.
    await expect(statusBadge(admin.page, 'Submitted')).toBeVisible();
    await expectAccessible(admin.page);

    await admin.page.getByRole('button', { name: 'Run screening again' }).click();
    await expect(admin.page.getByText('Run 2')).toBeVisible();
    await expect(statusBadge(admin.page, 'Submitted')).toBeVisible();

    // The seller never sees findings.
    await page.goto(`/en/seller/stores/${copy.storeId}/application`);
    await expect(page.getByText(/already used by another store/)).toHaveCount(0);
    await first.context.close();
    await admin.context.close();
  });

  test('lets a seller prove their website is theirs', async ({ page }) => {
    const seller = await sellerWithStore(
      page,
      'domain-proof',
      `Proven Shop ${String(Date.now()).slice(-6)}`,
    );
    await fillByApi(page.request, seller.storeId, { website: 'https://proven-shop.example' });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Prove the website is yours' })).toBeVisible();
    await expect(page.getByText('_zewarhub.proven-shop.example')).toBeVisible();
    await page.getByRole('button', { name: 'Check now' }).click();
    await expect(page.getByText('Your website is confirmed as yours.')).toBeVisible();
  });
});

test.describe('reports, suspension and appeals', () => {
  test('a public report reaches staff, who suspend; the seller appeals and is reinstated', async ({
    page,
    browser,
  }) => {
    test.setTimeout(300_000);
    const name = `Bright Bangles ${String(Date.now()).slice(-6)}`;
    const seller = await submittedStore(page, 'reported', name);
    const admin = await newPage(browser);
    await staffMember(admin.page, 'report-admin', 'ADMIN');
    await moveByApi(admin.page.request, seller.storeId, { to: 'UNDER_REVIEW' });
    await moveByApi(admin.page.request, seller.storeId, {
      to: 'APPROVED',
      reason: 'Documents verified.',
    });

    // Anyone can report a public store.
    const visitor = await newPage(browser);
    await visitor.page.goto(`/en/stores/${seller.storeId}`);
    await expect(visitor.page.getByRole('heading', { name })).toBeVisible();
    await visitor.page.getByRole('link', { name: 'Report this store' }).click();
    await expect(visitor.page.getByRole('heading', { name: 'Report a store' })).toBeVisible();
    await visitor.page.getByRole('button', { name: 'Send report' }).click();
    await expect(visitor.page.getByText('Choose what the problem is.')).toBeVisible();
    await visitor.page.getByRole('radio', { name: 'Counterfeit or fake' }).check();
    await visitor.page
      .getByLabel(/What happened/)
      .fill('The 22K bangles I bought tested as plated brass at a jeweller in Saddar.');
    await visitor.page.getByLabel('I am a person (development check)').check();
    await expectAccessible(visitor.page);
    await visitor.page.getByRole('button', { name: 'Send report' }).click();
    await expect(visitor.page.getByRole('heading', { name: 'Thank you' })).toBeVisible();

    // The report reaches staff, and the store is untouched until a person acts.
    await admin.page.goto('/en/admin/reports');
    const report = admin.page.getByRole('listitem').filter({ hasText: name });
    await expect(report.getByText('plated brass')).toBeVisible();
    await expect(report.getByText('Approved', { exact: true })).toBeVisible();
    await expectAccessible(admin.page);
    await report.getByRole('link', { name: `Open case: ${name}` }).click();
    await admin.page.getByRole('button', { name: 'Suspend', exact: true }).click();
    await admin.page.getByLabel('Report this suspension follows').selectOption({ index: 1 });
    await admin.page.getByLabel(/^Reason\s*\*?$/).fill('Counterfeit report under investigation.');
    await admin.page.getByRole('button', { name: 'Suspend the store' }).click();
    await expect(statusBadge(admin.page, 'Suspended')).toBeVisible();
    await expect(admin.page.getByText('Actioned', { exact: true }).first()).toBeVisible();

    // The public sees no accusation, only that the store is unavailable.
    await visitor.page.goto(`/en/stores/${seller.storeId}`);
    await expect(visitor.page.getByText('This store is currently unavailable.')).toBeVisible();
    await expect(visitor.page.getByText(/counterfeit/i)).toHaveCount(0);

    // The seller appeals; an admin grants it, which reopens the review.
    await page.goto(`/en/seller/stores/${seller.storeId}/application`);
    await expect(page.getByRole('heading', { name: 'Your store is suspended' })).toBeVisible();
    await page
      .getByLabel(/Why should we look again/)
      .fill('Our bangles carry an assay certificate from the Karachi lab; we can send it.');
    await page.getByRole('button', { name: 'Send appeal' }).click();
    await expect(page.getByRole('heading', { name: 'Your appeal is with ZewarHub' })).toBeVisible();

    await admin.page.goto('/en/admin/appeals');
    const appeal = admin.page.getByRole('listitem').filter({ hasText: name });
    await expect(appeal.getByText('assay certificate')).toBeVisible();
    await expect(appeal.getByText('Counterfeit report under investigation.')).toBeVisible();
    await appeal.getByLabel(/Response to the seller/).fill('We will review the certificate.');
    await appeal.getByRole('button', { name: 'Grant and reopen review' }).click();
    await expect(admin.page.getByRole('listitem').filter({ hasText: name })).toHaveCount(0);

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Your appeal was granted' })).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'A reviewer is checking your application' }),
    ).toBeVisible();
    await latestMessage(seller.email, /Appeal granted for/);

    await visitor.context.close();
    await admin.context.close();
  });

  test('the public report form works right to left in Urdu', async ({ page, browser }) => {
    test.setTimeout(240_000);
    const name = `Zewar Ghar ${String(Date.now()).slice(-6)}`;
    const seller = await submittedStore(page, 'reported-ur', name);
    const admin = await newPage(browser);
    await staffMember(admin.page, 'report-admin-ur', 'ADMIN');
    await moveByApi(admin.page.request, seller.storeId, { to: 'UNDER_REVIEW' });
    await moveByApi(admin.page.request, seller.storeId, { to: 'APPROVED', reason: 'درست ہے۔' });

    const visitor = await newPage(browser);
    await visitor.page.goto(`/ur/stores/${seller.storeId}/report`);
    await expect(visitor.page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(visitor.page.getByRole('heading', { name: 'اسٹور کی شکایت' })).toBeVisible();
    await visitor.page.getByRole('radio', { name: 'رقم دی مگر چیز نہیں ملی' }).check();
    await visitor.page
      .getByLabel(/کیا ہوا/)
      .fill('میں نے دو ہفتے پہلے ادائیگی کی مگر انگوٹھی ابھی تک نہیں ملی۔');
    await visitor.page.getByLabel('میں انسان ہوں (ڈیولپمنٹ جانچ)').check();
    await expectAccessible(visitor.page);
    await visitor.page.getByRole('button', { name: 'شکایت بھیجیں' }).click();
    await expect(visitor.page.getByRole('heading', { name: 'شکریہ' })).toBeVisible();

    await admin.page.goto('/ur/admin/reports');
    await expect(admin.page.locator('html')).toHaveAttribute('dir', 'rtl');
    const report = admin.page.getByRole('listitem').filter({ hasText: name });
    await expect(report.getByText('رقم دی مگر چیز نہیں ملی')).toBeVisible();
    await expectAccessible(admin.page);
    await visitor.context.close();
    await admin.context.close();
  });
});
