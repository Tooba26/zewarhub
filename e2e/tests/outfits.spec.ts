import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signIn, signUpAndVerify, uniqueEmail } from './accounts.js';

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ') ?? ''}`)).toEqual([]);
}

test.describe('outfit matching', () => {
  test('a visitor without an account is asked for the check and for something to go on', async ({
    page,
  }) => {
    await page.goto('/en');
    await page.getByRole('button', { name: 'Open menu' }).click();
    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('link', { name: 'Match my outfit' })
      .click();
    await expect(page).toHaveURL(/\/en\/match$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Find jewellery that suits your dress' }),
    ).toBeVisible();
    await expectAccessible(page);

    await page.getByRole('button', { name: 'Read my outfit' }).click();
    await expect(page.getByText('Add a photo, or describe the dress in a sentence.')).toBeVisible();
    await expect(page.getByText('Confirm that you are not a robot.')).toBeVisible();

    // The same page in Urdu, right to left.
    await page.goto('/ur/match');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('button', { name: 'میرا جوڑا سمجھیں' })).toBeVisible();
    await expectAccessible(page);
  });

  test('a customer describes a dress, corrects what was understood and gets a match', async ({
    page,
  }) => {
    const email = uniqueEmail('outfit');
    await signUpAndVerify(page, email, 'Hira Baig', 'customer');
    await signIn(page, email);
    await expect(page).toHaveURL(/\/en\/account$/);

    await page.goto('/en/match');
    // A signed-in customer is not asked for the check.
    await expect(page.getByLabel(/not a robot/)).toHaveCount(0);
    await page
      .getByLabel('Describe the dress')
      .fill('Maroon lehenga with heavy gold zari for my barat');
    await page.getByRole('button', { name: 'Ears' }).click();
    await page.getByRole('button', { name: 'Read my outfit' }).click();

    // What was understood is shown first; nothing is matched until it is confirmed.
    await expect(page.getByRole('heading', { name: 'Here is what we understood' })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByLabel('Dress', { exact: true })).toHaveValue('LEHENGA_CHOLI');
    await expect(page.getByLabel('Main colour')).toHaveValue('MAROON');
    await expect(page.getByLabel('Metallic work (zari, gota, sequins)')).toHaveValue('GOLD');
    await expect(page.getByLabel('Neckline')).toHaveValue('');
    await expect(page.getByRole('button', { name: 'Ears' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expectAccessible(page);

    await page.getByLabel('Neckline').selectOption('ROUND');
    await page.getByLabel('Second colour').selectOption('GREEN');
    await page.getByRole('button', { name: 'Match jewellery' }).click();
    await expect(page.getByRole('heading', { name: 'Pieces that suit your outfit' })).toBeVisible({
      timeout: 30_000,
    });
    await expectAccessible(page);

    // The outfit is still there after a reload, with the corrections kept.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Pieces that suit your outfit' })).toBeVisible({
      timeout: 30_000,
    });
    await page.getByRole('button', { name: 'Change details' }).click();
    await expect(page.getByLabel('Neckline')).toHaveValue('ROUND');
    await expect(page.getByLabel('Second colour')).toHaveValue('GREEN');

    // Deleting it starts again from an empty form.
    await page.getByRole('button', { name: 'Delete this outfit and photo' }).click();
    await expect(page.getByRole('button', { name: 'Read my outfit' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Read my outfit' })).toBeVisible();
  });
});
