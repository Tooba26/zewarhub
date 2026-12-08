import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signIn, signUpAndVerify, uniqueEmail } from './accounts.js';

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ') ?? ''}`)).toEqual([]);
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A field by its exact label. Required fields end in an asterisk, which this allows for. */
const field = (page: Page, label: string) =>
  page.getByLabel(new RegExp(`^${escape(label)}\\s*\\*?$`));

test.describe('buyer and seller pages', () => {
  test('buyers browse the shop; sellers are invited to their own page', async ({ page }) => {
    await page.goto('/en');
    await expect(page.getByRole('heading', { name: 'Fresh from our stores' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Cart' }).first()).toBeVisible();
    await expect(page.getByText('Want to create your own shop?').first()).toBeVisible();
    await expectAccessible(page);

    // The rest of the menu opens beneath the bar.
    await page.getByRole('button', { name: 'Open menu' }).click();
    const menu = page.getByRole('navigation', { name: 'Primary' });
    await expect(menu.getByRole('link', { name: 'Shop' })).toHaveAttribute('aria-current', 'page');
    await expectAccessible(page);
    await menu.getByRole('link', { name: 'Become a seller' }).click();
    await expect(page).toHaveURL(/\/en\/sell$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Grow your jewellery business',
    );
    await expect(page.getByRole('heading', { name: 'Verified seller badge' })).toBeVisible();
    // Following a link closes the menu.
    await expect(page.getByRole('button', { name: 'Open menu' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    // The seller page has the seller menu: its own sign-in and the way to open a store.
    await expect(page.getByRole('link', { name: 'Seller sign in' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Create seller account' }).first()).toBeVisible();
    await expectAccessible(page);

    // A cart needs an account.
    await page.goto('/en/account/cart');
    await expect(page).toHaveURL(/\/en\/sign-in\?next=%2Fen%2Faccount%2Fcart$/);
  });
});

test.describe('customer accounts', () => {
  test('a customer manages their account, downloads their data and deletes it', async ({
    page,
  }) => {
    const email = uniqueEmail('shopper');
    await signUpAndVerify(page, email, 'Sana Malik', 'customer');
    await signIn(page, email);

    // The customer sign-in lands in the customer area.
    await expect(page).toHaveURL(/\/en\/account$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Hello, Sana Malik' })).toBeVisible();
    await expectAccessible(page);

    await field(page, 'Name').fill('Sana M.');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Hello, Sana M.' })).toBeVisible();

    // Addresses: the first becomes the default.
    await page.goto('/en/account/addresses');
    await expect(page.getByText('No addresses yet')).toBeVisible();
    await page.getByRole('button', { name: 'Add an address' }).click();
    await field(page, 'Label').fill('Home');
    await field(page, "Recipient's name").fill('Sana Malik');
    await field(page, 'Mobile number').fill('+923001234567');
    await field(page, 'City').fill('Lahore');
    await field(page, 'Address').fill('House 12, Street 4, Gulberg III');
    await field(page, 'Postal code (optional)').fill('54660');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible();
    await expect(page.getByText('Default', { exact: true })).toBeVisible();
    await expect(page.getByText('Lahore, Punjab 54660')).toBeVisible();
    await expectAccessible(page);

    // A wrong number is refused with the fields highlighted.
    await page.getByRole('button', { name: 'Add an address' }).click();
    await field(page, 'Label').fill('Office');
    await field(page, "Recipient's name").fill('Sana Malik');
    await field(page, 'Mobile number').fill('0300 1234567');
    await field(page, 'City').fill('Lahore');
    await field(page, 'Address').fill('Office 3, MM Alam Road');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Check the highlighted fields.')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();

    await page.goto('/en/account/wishlist');
    await expect(page.getByText('Nothing saved yet')).toBeVisible();
    await page.goto('/en/account/looks');
    await expect(page.getByText('No saved looks yet')).toBeVisible();
    await page.goto('/en/account/cart');
    await expect(page.getByText('Your cart is empty')).toBeVisible();

    // The customer area is right-to-left in Urdu.
    await page.goto('/ur/account');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectAccessible(page);

    // Nothing of any store, or of the staff tools, is reachable.
    const someStore = '0190f5a0-0000-7000-8000-000000000000';
    for (const path of [
      `/api/v1/stores/${someStore}`,
      `/api/v1/stores/${someStore}/enquiries`,
      '/api/v1/admin/stores',
    ]) {
      const response = await page.request.get(path);
      expect([403, 404], path).toContain(response.status());
    }

    // Their data, as a file.
    await page.goto('/en/account/privacy');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download (JSON)' }).click(),
    ]);
    const data = JSON.parse(await readFile(await download.path(), 'utf8')) as {
      account: { email: string };
      addresses: { city: string }[];
    };
    expect(data.account.email).toBe(email);
    expect(data.addresses.map((a) => a.city)).toEqual(['Lahore']);
    await expectAccessible(page);

    // Deleting needs the typed word, then the account is gone.
    await page.getByRole('button', { name: 'Delete my account' }).click();
    const confirm = page.getByRole('button', { name: 'Delete for good' });
    await expect(confirm).toBeDisabled();
    await page.getByLabel('Type DELETE to confirm').fill('DELETE');
    await confirm.click();
    await expect(page.getByText('Your account has been deleted.')).toBeVisible();
    await expect(page).toHaveURL(/\/en$/, { timeout: 10_000 });

    await page.goto('/en/account');
    await expect(page).toHaveURL(/\/en\/sign-in\?next=%2Fen%2Faccount$/);
    await signIn(page, email);
    await expect(page.getByText('That email and password do not match.')).toBeVisible();
  });
});
