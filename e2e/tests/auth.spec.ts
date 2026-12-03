import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { secretFromUri, totp } from './totp.js';

const MAILPIT = process.env['E2E_MAILPIT_URL'] ?? 'http://localhost:58025';
const PASSWORD = 'a quiet gold bangle 42';
const NEW_PASSWORD = 'a brighter silver ring 77';

interface MailpitSummary {
  ID: string;
  Subject: string;
}

const uniqueEmail = (label: string) =>
  `e2e-${label}-${String(Date.now())}-${String(Math.floor(Math.random() * 1e6))}@example.com`;

/** Reads the link out of the newest email with this subject, waiting for the worker to send it. */
async function linkFromEmail(address: string, subject: RegExp): Promise<string> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const search = await fetch(
      `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`,
    );
    const { messages } = (await search.json()) as { messages: MailpitSummary[] };
    const match = messages.find((message) => subject.test(message.Subject));
    if (match) {
      const message = await fetch(`${MAILPIT}/api/v1/message/${match.ID}`);
      const { Text } = (await message.json()) as { Text: string };
      const link = /http:\/\/localhost:3000\/\S+token=\S+/.exec(Text)?.[0];
      if (link) return link;
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`No "${String(subject)}" email reached ${address}`);
}

async function signUp(page: Page, email: string, locale = 'en', portal = '/sell') {
  await page.goto(`/${locale}${portal}/sign-up`);
  const labels =
    locale === 'ur'
      ? { name: 'پورا نام', email: 'ای میل پتا', password: 'پاس ورڈ', submit: 'اکاؤنٹ بنائیں' }
      : {
          name: 'Full name',
          email: 'Email address',
          password: 'Password',
          submit: 'Create account',
        };
  await page.getByLabel(labels.name).fill('Ayesha Khan');
  await page.getByLabel(labels.email).fill(email);
  await page.getByLabel(labels.password).fill(PASSWORD);
  await page.getByRole('button', { name: labels.submit }).click();
}

async function signIn(page: Page, email: string, password = PASSWORD, portal = '/sell') {
  await page.goto(`/en${portal}/sign-in`);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function verifiedAccount(page: Page, label: string): Promise<string> {
  const email = uniqueEmail(label);
  await signUp(page, email);
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await page.goto(await linkFromEmail(email, /Confirm your email/));
  await expect(page).toHaveURL(/\/en\/sell\/sign-in\?verified=1$/);
  return email;
}

test.describe('seller accounts', () => {
  test('sign up, confirm by email, sign in and reach the seller area', async ({ page }) => {
    const email = uniqueEmail('journey');
    await signUp(page, email);
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
    await expect(page.getByText(email)).toBeVisible();

    // Signing in before confirming is refused, with a way to get a new link.
    await signIn(page, email);
    await expect(page.getByRole('main').getByRole('alert')).toContainText(
      'Confirm your email address',
    );
    await expect(page.getByRole('button', { name: 'Send a new confirmation link' })).toBeVisible();

    await page.goto(await linkFromEmail(email, /Confirm your email/));
    await expect(page.getByText('Your email is confirmed')).toBeVisible();

    await signIn(page, email);
    await expect(page).toHaveURL(/\/en\/seller$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Welcome, Ayesha Khan');
    await expect(page.getByText('Protect your account with two-step verification')).toBeVisible();
  });

  test('a wrong password gets a clear message and no session', async ({ page }) => {
    const email = await verifiedAccount(page, 'wrong');
    await signIn(page, email, 'not the right password');
    await expect(page.getByRole('main').getByRole('alert')).toContainText(
      'That email and password do not match.',
    );
    await page.goto('/en/seller');
    await expect(page).toHaveURL(/\/en\/sell\/sign-in\?next=%2Fen%2Fseller$/);
  });

  test('signed-out visitors are sent to sign in, then back where they were going', async ({
    page,
  }) => {
    const email = await verifiedAccount(page, 'next');
    await page.goto('/en/seller/security');
    await expect(page).toHaveURL(/\/en\/sell\/sign-in\?next=%2Fen%2Fseller%2Fsecurity$/);
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/en\/seller\/security$/);
  });

  test('a sign-in link cannot send people to another site', async ({ page }) => {
    const email = await verifiedAccount(page, 'redirect');
    await page.goto('/en/sell/sign-in?next=https%3A%2F%2Fevil.example%2F');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/^http:\/\/localhost:3000\/en\/seller$/);
  });

  test('two-step verification: turn on, then required at the next sign-in', async ({ page }) => {
    const email = await verifiedAccount(page, 'totp');
    await signIn(page, email);
    await expect(page).toHaveURL(/\/en\/seller$/);
    await page.goto('/en/seller/security');

    await page.getByRole('button', { name: 'Turn on', exact: true }).click();
    await page.getByLabel('Confirm your password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Continue' }).click();

    const qr = page.getByRole('img', { name: /QR code/ });
    await expect(qr).toBeVisible();
    const src = (await qr.getAttribute('src')) ?? '';
    expect(src.startsWith('data:image/svg+xml')).toBe(true);
    const key = (await page.locator('code').innerText()).trim();
    expect(key).toMatch(/^[A-Z2-7]+$/);
    await expect(page.getByText('Backup codes', { exact: true })).toBeVisible();

    await page.getByLabel('Code from the app').fill(totp(key));
    await page.getByRole('button', { name: 'Turn on two-step verification' }).click();
    await expect(page.getByText('Two-step verification is on.').first()).toBeVisible();

    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page).toHaveURL(/\/en$/);

    await signIn(page, email);
    await expect(page).toHaveURL(/\/en\/two-factor/);
    await page.goto('/en/seller');
    await expect(page).toHaveURL(/\/en\/sell\/sign-in/);

    await signIn(page, email);
    await page.getByLabel('Authenticator code').fill('000000');
    await page.getByRole('button', { name: 'Verify' }).click();
    await expect(page.getByRole('main').getByRole('alert')).toBeVisible();

    await page
      .getByLabel('Authenticator code')
      .fill(totp(secretFromUri(`otpauth://totp/x?secret=${key}`)));
    await page.getByRole('button', { name: 'Verify' }).click();
    await expect(page).toHaveURL(/\/en\/seller$/);
  });

  test('forgotten password: reset by email, then sign in with the new one', async ({ page }) => {
    const email = await verifiedAccount(page, 'reset');
    await page.goto('/en/sell/sign-in');
    await page.getByRole('link', { name: 'Forgot your password?' }).click();
    await expect(page).toHaveURL(/\/en\/forgot-password\?portal=seller$/);
    await page.getByLabel('Email address').fill(email);
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(page.getByText('If an account uses that address')).toBeVisible();

    await page.goto(await linkFromEmail(email, /Reset your password/));
    await page.getByLabel('New password').fill(NEW_PASSWORD);
    await page.getByRole('button', { name: 'Save new password' }).click();
    await expect(page).toHaveURL(/\/en\/sell\/sign-in\?reset=1$/);

    await signIn(page, email, PASSWORD);
    await expect(page.getByRole('main').getByRole('alert')).toContainText('do not match');
    await signIn(page, email, NEW_PASSWORD);
    await expect(page).toHaveURL(/\/en\/seller$/);
  });

  test('asking to reset an unknown address looks exactly the same', async ({ page }) => {
    await page.goto('/en/forgot-password');
    await page.getByLabel('Email address').fill(uniqueEmail('nobody'));
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(page.getByText('If an account uses that address')).toBeVisible();
  });

  test('works in Urdu, with Urdu emails', async ({ page }) => {
    const email = uniqueEmail('urdu');
    await signUp(page, email, 'ur');
    await expect(page.getByRole('heading', { name: 'اپنی ای میل دیکھیں' })).toBeVisible();
    const link = await linkFromEmail(email, /اپنا ای میل پتا تصدیق کریں/);
    expect(link).toContain('/ur/verify-email');
    expect(link).toContain('portal=seller');
    await page.goto(link);
    await expect(page).toHaveURL(/\/ur\/sell\/sign-in\?verified=1$/);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  });

  test('signed-in pages pass accessibility checks in both languages', async ({ page }) => {
    const email = await verifiedAccount(page, 'axe');
    await signIn(page, email);
    await expect(page).toHaveURL(/\/en\/seller$/);
    for (const path of ['/en/seller', '/en/seller/security', '/ur/seller', '/ur/seller/security']) {
      await page.goto(path);
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(violations.map((v) => `${path}: ${v.id}`)).toEqual([]);
    }
  });
});

test.describe('customer accounts', () => {
  test('customers sign up, confirm and sign in on their own pages, apart from sellers', async ({
    page,
  }) => {
    const email = uniqueEmail('customer');
    await signUp(page, email, 'en', '');
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
    const link = await linkFromEmail(email, /Confirm your email/);
    expect(link).not.toContain('portal=seller');
    await page.goto(link);
    await expect(page).toHaveURL(/\/en\/sign-in\?verified=1$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in');
    await expect(page.getByRole('link', { name: 'Seller sign in' }).first()).toBeVisible();

    await signIn(page, email, PASSWORD, '');
    await expect(page).toHaveURL(/\/en\/account$/);

    // A forgotten password brings a customer back to the customer sign-in.
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.goto('/en/sign-in');
    await page.getByRole('link', { name: 'Forgot your password?' }).click();
    await expect(page).toHaveURL(/\/en\/forgot-password$/);
    await page.getByLabel('Email address').fill(email);
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await page.goto(await linkFromEmail(email, /Reset your password/));
    await page.getByLabel('New password').fill(NEW_PASSWORD);
    await page.getByRole('button', { name: 'Save new password' }).click();
    await expect(page).toHaveURL(/\/en\/sign-in\?reset=1$/);
  });

  test('the seller sign-in is its own page, linked from the customer one', async ({ page }) => {
    await page.goto('/en/sell/sign-in');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Seller sign in');
    await page.getByRole('main').getByRole('link', { name: 'Customer sign in' }).click();
    await expect(page).toHaveURL(/\/en\/sign-in$/);
    await page.goto('/en/account');
    await expect(page).toHaveURL(/\/en\/sign-in\?next=%2Fen%2Faccount$/);
    await page.goto('/en/seller');
    await expect(page).toHaveURL(/\/en\/sell\/sign-in\?next=%2Fen%2Fseller$/);
  });
});

test.describe('forms before the page script loads', () => {
  test('cannot leak a password into the address bar', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto('http://localhost:3000/en/sign-in');
    const form = page.locator('form');
    await expect(form).toHaveAttribute('method', 'post');
    // Without the script, the fields stay disabled, so nothing can be typed or sent.
    await expect(page.getByLabel('Password')).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeDisabled();
    await context.close();
  });
});
