import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { latestMessage, signIn, signUpAndVerify, staffMember, uniqueEmail } from './accounts.js';
import { fillByApi, PDF, sellerWithStore } from './stores-api.js';

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ') ?? ''}`)).toEqual([]);
}

async function uploadInWizard(page: Page, name: string) {
  await page.waitForLoadState('networkidle');
  await page.locator('input[type="file"]').setInputFiles({
    name,
    mimeType: 'application/pdf',
    buffer: PDF,
  });
  const card = page.getByRole('listitem').filter({ hasText: name });
  await expect(card.getByText('Ready', { exact: true })).toBeVisible({ timeout: 30_000 });
}

async function newContext(browser: Browser) {
  const context = await browser.newContext();
  return { context, page: await context.newPage() };
}

/** The status badge beside the case's title, not the older entries in its history. */
const statusBadge = (page: Page, text: string) =>
  page.getByRole('heading', { level: 1 }).locator('xpath=..').getByText(text, { exact: true });

async function decide(
  page: Page,
  action: string,
  confirm: string,
  reason: string,
  label = 'Reason',
) {
  await page.getByRole('button', { name: action, exact: true }).click();
  // Required fields carry a hidden asterisk in their label.
  await page.getByLabel(new RegExp(`^${label}\\s*\\*?$`)).fill(reason);
  await page.getByRole('button', { name: confirm, exact: true }).click();
}

test.describe('store application and review', () => {
  test('goes through every status, with sellers, reviewers and admins each doing their part', async ({
    page,
    browser,
  }) => {
    test.setTimeout(300_000);
    const storeName = `Noor Jewellers ${String(Date.now()).slice(-6)}`;
    const seller = await sellerWithStore(page, 'apply-en', storeName);

    // ---- The seller fills the application, one step at a time ----
    await page.getByLabel('Registered business name').fill('Noor Jewellers (Pvt) Ltd');
    await page.getByLabel('Type of business').selectOption('COMPANY');
    await page
      .getByLabel('About your business')
      .fill('Family goldsmiths in Lahore since 1987, making bridal sets to order.');
    await page.getByRole('button', { name: 'Save and continue' }).click();

    await expect(page.getByRole('heading', { name: 'Where customers can find you' })).toBeVisible();
    await page.getByLabel('Province or territory').selectOption('PUNJAB');
    await page.getByLabel('City').fill('Lahore');
    await page.getByLabel('Shop or business address').fill('Shop 12, Anarkali Bazaar');
    await page.getByRole('radio', { name: 'Yes' }).check();
    // A bad number is caught before saving, and explained.
    await page.getByLabel('Business phone').fill('12345');
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await expect(page.getByLabel('Business phone')).toHaveAttribute('aria-invalid', 'true');
    await page.getByLabel('Business phone').fill('0300 1234567');
    await page.getByLabel('Business email').fill('shop@noor.example');
    await page.getByRole('button', { name: 'Save and continue' }).click();

    // Online presence is optional.
    await expect(page.getByRole('heading', { name: 'Your shop online' })).toBeVisible();
    await page.getByRole('button', { name: 'Save and continue' }).click();

    await page.getByLabel("Owner's CNIC number").fill('35202-1234567-1');
    await page.getByRole('button', { name: 'Save and continue' }).click();

    await expect(page.getByRole('heading', { name: 'Verification documents' })).toBeVisible();
    for (const name of ['cnic-front.pdf', 'cnic-back.pdf', 'utility-bill.pdf']) {
      await uploadInWizard(page, name);
    }
    await page.getByLabel('CNIC, front').selectOption({ label: 'cnic-front.pdf' });
    await page.getByLabel('CNIC, back').selectOption({ label: 'cnic-back.pdf' });
    await page.getByLabel('Proof of business address').selectOption({ label: 'utility-bill.pdf' });
    await page.getByRole('button', { name: 'Save and continue' }).click();

    await expect(page.getByText('Everything is ready')).toBeVisible();
    // The full CNIC never comes back to the browser.
    await expect(page.getByText('ending in 5671')).toBeVisible();
    await expect(page.getByText('35202-1234567-1')).toHaveCount(0);
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Submit for review' }).click();
    await expect(page.getByText('Tick the box to confirm.')).toBeVisible();
    await page.getByLabel(/I confirm these details are true/).check();
    await page.getByRole('button', { name: 'Submit for review' }).click();
    await expect(
      page.getByRole('heading', { name: 'Submitted: waiting for a reviewer' }),
    ).toBeVisible();
    await latestMessage(seller.email, /We received the application/);

    // ---- A reviewer claims it and asks for a clearer CNIC ----
    const reviewer = await newContext(browser);
    await staffMember(reviewer.page, 'reviewer', 'REVIEWER');
    await reviewer.page.goto('/en/admin/review');
    await expect(reviewer.page.getByRole('heading', { name: 'Review queue' })).toBeVisible();
    await expectAccessible(reviewer.page);
    await reviewer.page.getByRole('link', { name: `Open case: ${storeName}` }).click();
    await reviewer.page.getByRole('button', { name: 'Claim and start review' }).click();
    await expect(statusBadge(reviewer.page, 'Under review')).toBeVisible();
    // Reviewers do not decide: only admins see approve and reject.
    await expect(reviewer.page.getByRole('button', { name: 'Approve', exact: true })).toHaveCount(
      0,
    );
    await expectAccessible(reviewer.page);

    await reviewer.page.getByRole('button', { name: 'Request information', exact: true }).click();
    await reviewer.page
      .getByLabel('Message to the seller')
      .fill('The CNIC photo is blurred. Please upload a clearer one.');
    await reviewer.page.getByRole('checkbox', { name: 'CNIC, front' }).check();
    await reviewer.page.getByRole('button', { name: 'Send the request' }).click();
    await expect(statusBadge(reviewer.page, 'More information required')).toBeVisible();
    await reviewer.page.getByLabel('New note').fill('Shop sign matches the registered name.');
    await reviewer.page.getByRole('button', { name: 'Add note' }).click();
    await expect(reviewer.page.getByText('Shop sign matches the registered name.')).toBeVisible();

    // ---- The seller sees exactly what is needed, fixes it and submits again ----
    await page.reload();
    await expect(page.getByRole('heading', { name: 'What the reviewer needs' })).toBeVisible();
    await expect(page.getByRole('blockquote')).toContainText('The CNIC photo is blurred.');
    await expect(page.getByText('Shop sign matches')).toHaveCount(0);
    await latestMessage(seller.email, /More information needed/);
    // The form opens at the step the reviewer asked about.
    await expect(page.getByRole('heading', { name: 'Verification documents' })).toBeVisible();
    await page.getByText('Upload files').click();
    await uploadInWizard(page, 'cnic-front-clear.pdf');
    await page.getByLabel('CNIC, front').selectOption({ label: 'cnic-front-clear.pdf' });
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await page.getByLabel(/I confirm these details are true/).check();
    await page.getByRole('button', { name: 'Submit for review' }).click();
    await expect(
      page.getByRole('heading', { name: 'Submitted: waiting for a reviewer' }),
    ).toBeVisible();

    await reviewer.page.reload();
    await reviewer.page.getByRole('button', { name: 'Claim and start review' }).click();
    await expect(statusBadge(reviewer.page, 'Under review')).toBeVisible();

    // ---- An admin decides, then suspends, reopens, rejects and reopens again ----
    const admin = await newContext(browser);
    await staffMember(admin.page, 'admin', 'ADMIN');
    await admin.page.goto(`/en/admin/review/${seller.storeId}`);
    await expect(admin.page.getByRole('heading', { name: storeName })).toBeVisible();
    await expect(admin.page.getByText('Submission 2')).toBeVisible();

    await decide(
      admin.page,
      'Approve',
      'Approve the store',
      'Identity and address documents match.',
    );
    await expect(statusBadge(admin.page, 'Approved')).toBeVisible();
    await decide(admin.page, 'Suspend', 'Suspend the store', 'Reports of counterfeit hallmarks.');
    await expect(statusBadge(admin.page, 'Suspended')).toBeVisible();
    await decide(admin.page, 'Reopen review', 'Yes, reopen the review', 'Reinstatement review.');
    await expect(statusBadge(admin.page, 'Under review')).toBeVisible();
    await decide(
      admin.page,
      'Reject',
      'Reject the application',
      'Hallmarks could not be verified.',
    );
    await expect(statusBadge(admin.page, 'Rejected')).toBeVisible();

    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'Your application was not approved' }),
    ).toBeVisible();
    await expect(page.getByText('Hallmarks could not be verified.').first()).toBeVisible();
    await latestMessage(seller.email, /is approved/);
    await latestMessage(seller.email, /is suspended/);

    await decide(
      admin.page,
      'Reopen review',
      'Yes, reopen the review',
      'New evidence from the seller.',
    );
    await expect(statusBadge(admin.page, 'Under review')).toBeVisible();
    await latestMessage(seller.email, /is being reviewed again/);

    // Documents in an application under review cannot be removed.
    await page.goto(`/en/seller/stores/${seller.storeId}/documents`);
    const card = page.getByRole('listitem').filter({ hasText: 'cnic-front-clear.pdf' });
    await expect(card.getByText('In review')).toBeVisible();
    await expect(card.getByRole('button', { name: /Remove/ })).toHaveCount(0);

    await reviewer.context.close();
    await admin.context.close();
  });

  test('keeps sellers out of the staff area', async ({ page }) => {
    const email = uniqueEmail('not-staff');
    await signUpAndVerify(page, email);
    await signIn(page, email);
    await expect(page).toHaveURL(/\/en\/seller$/);
    const response = await page.goto('/en/admin/review');
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('link', { name: 'Review queue' })).toHaveCount(0);
  });
});

test.describe('store application in Urdu', () => {
  test('works right to left for the seller and for staff, through every status', async ({
    page,
    browser,
  }) => {
    test.setTimeout(300_000);
    const storeName = `Zarqa ${String(Date.now()).slice(-6)}`;
    const seller = await sellerWithStore(page, 'apply-ur', storeName);
    await fillByApi(page.request, seller.storeId);

    await page.goto(`/ur/seller/stores/${seller.storeId}/application`);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { name: 'اسٹور کی درخواست' })).toBeVisible();
    await page.getByRole('button', { name: 'جائزہ', exact: true }).click();
    await expect(page.getByText('سب تیار ہے')).toBeVisible();
    await expectAccessible(page);
    await page.getByLabel(/میں تصدیق کرتا/).check();
    await page.getByRole('button', { name: 'جائزے کے لیے جمع کرائیں' }).click();
    await expect(
      page.getByRole('heading', { name: 'جمع ہو گئی: جائزہ کار کا انتظار' }),
    ).toBeVisible();

    const admin = await newContext(browser);
    await staffMember(admin.page, 'admin-ur', 'ADMIN');
    await admin.page.goto('/ur/admin/review');
    await expect(admin.page.locator('html')).toHaveAttribute('dir', 'rtl');
    await admin.page.getByRole('link', { name: `کیس کھولیں: ${storeName}` }).click();
    await admin.page.getByRole('button', { name: 'لیں اور جائزہ شروع کریں' }).click();
    await expect(statusBadge(admin.page, 'زیر جائزہ')).toBeVisible();
    await expectAccessible(admin.page);

    await admin.page.getByRole('button', { name: 'معلومات مانگیں', exact: true }).click();
    await admin.page.getByLabel('فروخت کنندہ کے لیے پیغام').fill('براہِ کرم پتے کا نیا ثبوت دیں۔');
    await admin.page.getByRole('checkbox', { name: 'کاروباری پتے کا ثبوت' }).check();
    await admin.page.getByRole('button', { name: 'درخواست بھیجیں' }).click();
    await expect(statusBadge(admin.page, 'مزید معلومات درکار')).toBeVisible();

    await page.reload();
    await expect(page.getByRole('heading', { name: 'جائزہ کار کو کیا چاہیے' })).toBeVisible();
    await expect(page.getByRole('blockquote')).toHaveText('براہِ کرم پتے کا نیا ثبوت دیں۔');
    await page.getByRole('button', { name: 'جائزہ', exact: true }).click();
    await page.getByLabel(/میں تصدیق کرتا/).check();
    await page.getByRole('button', { name: 'جائزے کے لیے جمع کرائیں' }).click();
    await expect(
      page.getByRole('heading', { name: 'جمع ہو گئی: جائزہ کار کا انتظار' }),
    ).toBeVisible();

    await admin.page.reload();
    await admin.page.getByRole('button', { name: 'لیں اور جائزہ شروع کریں' }).click();
    await decide(admin.page, 'منظور کریں', 'اسٹور منظور کریں', 'دستاویزات درست ہیں۔', 'وجہ');
    await expect(statusBadge(admin.page, 'منظور شدہ')).toBeVisible();
    await decide(admin.page, 'معطل کریں', 'اسٹور معطل کریں', 'جعلی ہال مارک کی شکایات۔', 'وجہ');
    await expect(statusBadge(admin.page, 'معطل')).toBeVisible();
    await decide(
      admin.page,
      'جائزہ دوبارہ کھولیں',
      'ہاں، جائزہ دوبارہ کھولیں',
      'بحالی کا جائزہ۔',
      'وجہ',
    );
    await decide(
      admin.page,
      'مسترد کریں',
      'درخواست مسترد کریں',
      'ہال مارک کی تصدیق نہیں ہو سکی۔',
      'وجہ',
    );
    await expect(statusBadge(admin.page, 'مسترد')).toBeVisible();
    await decide(
      admin.page,
      'جائزہ دوبارہ کھولیں',
      'ہاں، جائزہ دوبارہ کھولیں',
      'نئے شواہد موصول ہوئے۔',
      'وجہ',
    );
    await expect(statusBadge(admin.page, 'زیر جائزہ')).toBeVisible();

    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'ایک جائزہ کار آپ کی درخواست دیکھ رہا ہے' }),
    ).toBeVisible();
    await expectAccessible(page);
    await admin.context.close();
  });
});
