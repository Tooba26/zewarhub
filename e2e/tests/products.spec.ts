import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { latestMessage, linkFrom, PASSWORD, signIn, staffMember, uniqueEmail } from './accounts.js';
import { fillByApi, moveByApi, sellerWithStore, submitByApi } from './stores-api.js';

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ') ?? ''}`)).toEqual([]);
}

const RING = fileURLToPath(new URL('../fixtures/ring.jpg', import.meta.url));

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A field by its exact label. Required fields end in an asterisk, which this allows for. */
const field = (scope: Page | Locator, label: string) =>
  scope.getByLabel(new RegExp(`^${escape(label)}\\s*\\*?$`));

/** A seller whose store went through review and was approved by an admin. */
async function approvedSeller(page: Page, browser: Browser, label: string, name: string) {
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

async function startProduct(page: Page, storeId: string, name: string) {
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
async function completeProduct(page: Page, sku: string) {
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
  await page.locator('input[type="file"]').setInputFiles(RING);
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

test.describe('products', () => {
  test('a seller creates a product, stocks it and publishes it once approved', async ({
    page,
    browser,
  }) => {
    test.setTimeout(240_000);
    const stamp = String(Date.now()).slice(-6);
    const seller = await approvedSeller(page, browser, 'catalog', `Polki House ${stamp}`);

    await page.goto(`/en/seller/stores/${seller.storeId}/application`);
    await page.getByRole('link', { name: 'Products' }).click();
    await expect(page.getByText('No products yet', { exact: true })).toBeVisible();
    await expectAccessible(page);

    await startProduct(page, seller.storeId, `Polki jhumka ${stamp}`);
    await completeProduct(page, `JHM-${stamp}`);
    await expectAccessible(page);

    // Stock: received in, then a sale takes it to the low-stock level.
    await page.getByRole('button', { name: 'Next' }).click();
    await field(page, 'How many').fill('5');
    await page.getByRole('button', { name: 'Record' }).click();
    await expect(page.getByText('Stock updated.')).toBeVisible();
    await field(page, 'Low-stock level').fill('2');
    await page.getByRole('button', { name: 'Save level' }).click();
    await expect(page.getByText('Low-stock level saved.')).toBeVisible();
    await field(page, 'What happened').selectOption({ label: 'Sold' });
    await field(page, 'How many').fill('3');
    await page.getByRole('button', { name: 'Record' }).click();
    await expect(page.getByText('Low stock', { exact: true })).toBeVisible();
    await expect(page.getByRole('table')).toContainText('Sold');
    await expectAccessible(page);
    await latestMessage(seller.email, /low stock for Polki jhumka/);

    // Publish: every check is met, so the button works.
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText('ZewarHub has approved your store')).toBeVisible();
    await expect(page.getByText('(missing)')).toHaveCount(0);
    await page.getByRole('button', { name: 'Publish now' }).click();
    await expect(
      page.getByRole('heading', { level: 1 }).locator('xpath=..').getByText('Published'),
    ).toBeVisible();
    await expectAccessible(page);
    const productId = /products\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? '';

    // Publishing drafts a style profile from the details; the seller corrects one field.
    await page.goto(`/en/seller/stores/${seller.storeId}/products/${productId}?step=details`);
    const style = page
      .locator('.case')
      .filter({ has: page.getByRole('heading', { name: 'Style profile' }) });
    await expect(style.getByRole('button', { name: 'Polki', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
      { timeout: 30_000 },
    );
    await expect(style.getByRole('button', { name: 'Jhumkay', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(style.getByText('From your details').first()).toBeVisible();
    await style.getByRole('button', { name: 'Eid', exact: true }).click();
    await style.getByRole('button', { name: 'Save changes' }).click();
    await expect(style.getByText('Set by you')).toBeVisible();
    await expectAccessible(page);
    await page.reload();
    await expect(style.getByRole('button', { name: 'Eid', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // The list shows it live, with the low-stock warning at the top.
    await page.getByRole('link', { name: 'All products' }).click();
    await expect(page.getByRole('heading', { name: 'Running low' })).toBeVisible();
    const card = page
      .getByRole('listitem')
      .filter({ hasText: `Polki jhumka ${stamp}` })
      .last();
    await expect(card.getByText('Published')).toBeVisible();
    await expect(card.getByText('2 in stock')).toBeVisible();
    await page
      .getByRole('link', { name: /Published/ })
      .first()
      .click();
    await expect(page).toHaveURL(/status=PUBLISHED/);
    await expect(page.getByText(`Polki jhumka ${stamp}`).first()).toBeVisible();

    // The public store page lists it, and its page takes an enquiry.
    await page.goto(`/en/stores/${seller.storeId}`);
    await expect(page.getByRole('heading', { name: 'Trust score' })).toBeVisible();
    await page.getByRole('link', { name: new RegExp(`Polki jhumka ${stamp}`) }).click();
    await expect(page).toHaveURL(new RegExp(`/stores/${seller.storeId}/products/${productId}`));
    await expect(
      page.getByRole('heading', { level: 1, name: `Polki jhumka ${stamp}` }),
    ).toBeVisible();
    await expect(page.getByText('In stock')).toBeVisible();
    await expectAccessible(page);
    await page.getByLabel('Your name').fill('Sana');
    await page.getByLabel('Email').fill('sana@example.com');
    await page
      .getByLabel('Your question')
      .fill('Do these come in a lighter weight for daily wear?');
    await page.getByLabel('I am not a robot (test check)').check();
    await page.getByRole('button', { name: 'Send question' }).click();
    await expect(page.getByText('Your question has been sent')).toBeVisible();

    // A new visitor browses from the shop, presses Buy now, creates an account on the way,
    // and ends up in their cart with the piece in it.
    const shopperContext = await browser.newContext();
    const shopper = await shopperContext.newPage();
    const shopperEmail = uniqueEmail('buyer');
    await shopper.goto('/en');
    await shopper.getByRole('link', { name: new RegExp(`Polki jhumka ${stamp}`) }).click();
    await expect(shopper).toHaveURL(
      new RegExp(`/en/stores/${seller.storeId}/products/${productId}$`),
    );
    await shopper.getByRole('button', { name: 'Buy now' }).click();
    await expect(shopper).toHaveURL(/\/en\/sign-in\?next=.*intent%3Dbuy/);
    await shopper.getByRole('link', { name: 'Create an account' }).click();
    await expect(shopper).toHaveURL(/\/en\/sign-up\?next=/);
    await shopper.getByLabel('Full name').fill('Hina Saleem');
    await shopper.getByLabel('Email address').fill(shopperEmail);
    await shopper.getByLabel('Password').fill(PASSWORD);
    await shopper.getByRole('button', { name: 'Create account' }).click();
    await expect(shopper.getByRole('heading', { name: 'Check your email' })).toBeVisible();
    await shopper.goto(await linkFrom(shopperEmail, /Confirm your email/));
    await expect(shopper).toHaveURL(/\/en\/sign-in\?verified=1$/);
    await signIn(shopper, shopperEmail);
    await expect(shopper).toHaveURL(/\/en\/account\/cart$/);
    await expect(
      shopper.getByRole('link', { name: new RegExp(`Polki jhumka ${stamp}`) }),
    ).toBeVisible();
    await expect(shopper.getByText('Checkout opens soon')).toBeVisible();
    await expectAccessible(shopper);

    // Back on the piece, signed in: Add to cart and Save work straight away.
    await shopper.goto(`/en/stores/${seller.storeId}/products/${productId}`);
    await shopper.getByRole('button', { name: 'Add to cart' }).click();
    await expect(shopper.getByText('Added to your cart.')).toBeVisible();
    await shopper.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(shopper.getByRole('button', { name: 'Saved' })).toBeDisabled();
    await shopper.getByRole('link', { name: 'View cart' }).click();
    await expect(shopper.getByLabel('Quantity')).toHaveValue('2');
    await shopperContext.close();

    await page.goto(`/ur/stores/${seller.storeId}/products/${productId}`);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectAccessible(page);

    await page.goto(`/en/seller/stores/${seller.storeId}/enquiries`);
    await expect(page.getByText('Do these come in a lighter weight for daily wear?')).toBeVisible();
    await page.getByRole('button', { name: 'Mark handled' }).click();
    await expect(page.getByText('Handled', { exact: true })).toBeVisible();
    await latestMessage(seller.email, /a new enquiry about Polki jhumka/);
  });

  test('a store under review can prepare products but not publish them', async ({ page }) => {
    test.setTimeout(180_000);
    const stamp = String(Date.now()).slice(-6);
    const seller = await sellerWithStore(page, 'catalog-pending', `Waiting Gold ${stamp}`);
    const { version } = await fillByApi(page.request, seller.storeId);
    await submitByApi(page.request, seller.storeId, version);

    await startProduct(page, seller.storeId, `Kundan set ${stamp}`);
    await completeProduct(page, `KND-${stamp}`);
    await page
      .getByRole('button', { name: /^Publish/ })
      .first()
      .click();
    const approval = page
      .getByRole('listitem')
      .filter({ hasText: 'ZewarHub has approved your store' });
    await expect(approval.getByText('(missing)')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Publish now' })).toBeDisabled();
    await expect(page.getByRole('link', { name: 'See application' })).toBeVisible();
    await expect(page.getByText('1 item left before you can publish.')).toBeVisible();
  });

  test('works right to left in Urdu', async ({ page }) => {
    test.setTimeout(180_000);
    const stamp = String(Date.now()).slice(-6);
    const seller = await sellerWithStore(page, 'catalog-ur', `Zewar Kada ${stamp}`);
    await page.goto(`/ur/seller/stores/${seller.storeId}/products`);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByText('ابھی کوئی پروڈکٹ نہیں', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'نئی پروڈکٹ' }).click();
    const dialog = page.getByRole('dialog', { name: 'نئی پروڈکٹ' });
    await field(dialog, 'نام انگریزی میں').fill(`Jhoomar ${stamp}`);
    await dialog.getByRole('button', { name: 'مسودہ شروع کریں' }).click();
    await expect(page.getByRole('heading', { name: 'نام اور تفصیل' })).toBeVisible();
    await field(page, 'نام اردو میں').fill('جھومر');
    await expect(page.getByRole('status').filter({ hasText: 'تمام تبدیلیاں محفوظ' })).toBeVisible({
      timeout: 15_000,
    });
    await expectAccessible(page);
    await page.getByRole('button', { name: 'آگے' }).click();
    await expect(page.getByRole('heading', { name: 'تصاویر اور ویڈیوز' })).toBeVisible();
    await expect(
      page.getByRole('group', { name: 'کیا انہیں بنانے میں AI استعمال ہوا؟' }),
    ).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('button', { name: 'آگے' }).click();
    await expect(page.getByRole('heading', { name: 'یہ کس چیز سے بنی ہے' })).toBeVisible();
    await expectAccessible(page);
  });
});
