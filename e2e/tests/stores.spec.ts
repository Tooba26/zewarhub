import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import {
  latestMessage,
  linkFrom,
  PASSWORD,
  signIn,
  signUpAndVerify,
  uniqueEmail,
} from './accounts.js';

test.describe('stores and teams', () => {
  test('an owner starts a store, invites an analyst, and roles apply', async ({
    page,
    browser,
  }) => {
    const ownerEmail = uniqueEmail('owner');
    await signUpAndVerify(page, ownerEmail, 'Noor Owner');
    await signIn(page, ownerEmail);
    await expect(page).toHaveURL(/\/en\/seller$/);

    await page.getByLabel('Store name').fill('Noor Jewellers');
    await page.getByRole('button', { name: 'Start store' }).click();
    await expect(page.getByRole('heading', { name: 'Noor Jewellers' })).toBeVisible();
    await expect(page.getByText('Draft', { exact: true })).toBeVisible();

    await page.getByRole('link', { name: /Team/ }).click();
    await expect(page.getByRole('heading', { name: 'Noor Jewellers team' })).toBeVisible();
    const teamUrl = page.url();
    await expect(page.getByRole('cell', { name: 'Noor Owner', exact: true })).toBeVisible();

    const analystEmail = uniqueEmail('analyst');
    await page.getByLabel('Email address').fill(analystEmail);
    await page.getByLabel('Role', { exact: true }).selectOption('ANALYST');
    await page.getByRole('button', { name: 'Send invitation' }).click();
    await expect(page.getByText(`Invitation sent to ${analystEmail}.`)).toBeVisible();
    await expect(page.getByText(analystEmail).last()).toBeVisible();

    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(violations.map((v) => v.id)).toEqual([]);

    // The analyst signs up separately, then follows the link from the invitation email.
    const analystContext = await browser.newContext();
    const analyst = await analystContext.newPage();
    await signUpAndVerify(analyst, analystEmail, 'Sana Analyst');
    const invitation = await linkFrom(analystEmail, /Join the Noor Jewellers team/);
    await analyst.goto(invitation);
    // Signed out: sent to sign in, then straight back to the invitation with its token.
    await expect(analyst).toHaveURL(/\/en\/sell\/sign-in\?next=/);
    await signIn(analyst, analystEmail);
    await expect(analyst).toHaveURL(/\/en\/invitation\?token=/);
    // Wait for the page's script, so the button is live before it is pressed.
    await analyst.waitForLoadState('networkidle');
    await analyst.getByRole('button', { name: 'Accept invitation' }).click();
    await expect(analyst).toHaveURL(/\/team$/);
    await expect(analyst.getByText('Your role does not include seeing the team.')).toBeVisible();
    await analystContext.close();

    // Back with the owner: the analyst is listed, and can be removed.
    await page.goto(teamUrl);
    await expect(page.getByRole('cell', { name: 'Sana Analyst', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Remove Sana Analyst from the team' }).click();
    await expect(page.getByRole('cell', { name: 'Sana Analyst', exact: true })).toBeHidden();
  });

  test("someone else's store shows not found", async ({ page, browser }) => {
    const ownerEmail = uniqueEmail('private');
    await signUpAndVerify(page, ownerEmail);
    await signIn(page, ownerEmail);
    await page.getByLabel('Store name').fill('Private Store');
    await page.getByRole('button', { name: 'Start store' }).click();
    await page.getByRole('link', { name: /Team/ }).click();
    await expect(page).toHaveURL(/\/team$/);
    const teamPath = new URL(page.url()).pathname;

    const otherContext = await browser.newContext();
    const other = await otherContext.newPage();
    const otherEmail = uniqueEmail('outsider');
    await signUpAndVerify(other, otherEmail);
    await signIn(other, otherEmail);
    await expect(other).toHaveURL(/\/en\/seller$/);
    const response = await other.goto(teamPath);
    expect(response?.status()).toBe(404);
    await expect(other.getByText('Private Store')).toHaveCount(0);
    await otherContext.close();
  });

  test('an invitation for another address is refused', async ({ page, browser }) => {
    const ownerEmail = uniqueEmail('inviter');
    await signUpAndVerify(page, ownerEmail);
    await signIn(page, ownerEmail);
    await page.getByLabel('Store name').fill('Careful Gold');
    await page.getByRole('button', { name: 'Start store' }).click();
    await page.getByRole('link', { name: /Team/ }).click();
    const intended = uniqueEmail('intended');
    await page.getByLabel('Email address').fill(intended);
    await page.getByRole('button', { name: 'Send invitation' }).click();
    const invitation = await linkFrom(intended, /Join the Careful Gold team/);

    const strangerContext = await browser.newContext();
    const stranger = await strangerContext.newPage();
    const strangerEmail = uniqueEmail('stranger');
    await signUpAndVerify(stranger, strangerEmail);
    await signIn(stranger, strangerEmail);
    await expect(stranger).toHaveURL(/\/en\/seller$/);
    await stranger.goto(invitation);
    await stranger.waitForLoadState('networkidle');
    await stranger.getByRole('button', { name: 'Accept invitation' }).click();
    await expect(
      stranger.getByText('This invitation was sent to a different email address'),
    ).toBeVisible();
    await strangerContext.close();
  });
});

test.describe('account checks', () => {
  test('verifies a mobile number with a code sent by text', async ({ page }) => {
    const email = uniqueEmail('phone');
    await signUpAndVerify(page, email);
    await signIn(page, email);
    await expect(page).toHaveURL(/\/en\/seller$/);
    await page.goto('/en/seller/security');

    const local = `0300${String(Date.now()).slice(-7)}`;
    const international = `+92${local.slice(1)}`;
    await page.getByLabel('Pakistani mobile number').fill(local);
    await page.getByRole('button', { name: 'Send code' }).click();
    await expect(page.getByText(`We sent a 6-digit code to ${international}`)).toBeVisible();

    const text = await latestMessage(`sms+${international.slice(1)}@sms.zewarhub.local`, /SMS to/);
    const code = /\b(\d{6})\b/.exec(text)?.[1] ?? '';
    await page.getByLabel('Code from the text message').fill(code);
    await page.getByRole('button', { name: 'Confirm number' }).click();
    await expect(page.getByText('Verified', { exact: true })).toBeVisible();

    await page.reload();
    await expect(page.getByText(international)).toBeVisible();
  });

  test('refuses a password known from data breaches', async ({ page }) => {
    await page.goto('/en/sell/sign-up');
    await page.getByLabel('Full name').fill('Weak Password');
    await page.getByLabel('Email address').fill(uniqueEmail('weak'));
    await page.getByLabel('Password').fill('Password1234');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('main').getByRole('alert')).toContainText(
      'This password has appeared in a data breach',
    );
    expect(PASSWORD).not.toBe('Password1234');
  });
});
