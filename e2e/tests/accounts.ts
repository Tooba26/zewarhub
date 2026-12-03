import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { totp } from './totp.js';

export const MAILPIT = process.env['E2E_MAILPIT_URL'] ?? 'http://localhost:58025';
export const PASSWORD = 'a quiet gold bangle 42';

export const uniqueEmail = (label: string) =>
  `e2e-${label}-${String(Date.now())}-${String(Math.floor(Math.random() * 1e6))}@example.com`;

interface MailpitSummary {
  ID: string;
  Subject: string;
}

/** The text of the newest message to this address whose subject matches, once it arrives. */
export async function latestMessage(address: string, subject: RegExp): Promise<string> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const search = await fetch(
      `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`,
    );
    const { messages } = (await search.json()) as { messages: MailpitSummary[] };
    const match = messages.find((message) => subject.test(message.Subject));
    if (match) {
      const message = await fetch(`${MAILPIT}/api/v1/message/${match.ID}`);
      return ((await message.json()) as { Text: string }).Text;
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`No "${String(subject)}" message reached ${address}`);
}

export async function linkFrom(address: string, subject: RegExp): Promise<string> {
  const text = await latestMessage(address, subject);
  const link = /http:\/\/localhost:3000\/\S+token=\S+/.exec(text)?.[0];
  if (!link) throw new Error(`No link in the "${String(subject)}" message`);
  return link;
}

/** Sellers sign up on the seller pages; pass `customer` for the customer pages. */
export async function signUpAndVerify(
  page: Page,
  email: string,
  name = 'Ayesha Khan',
  portal: 'seller' | 'customer' = 'seller',
) {
  const base = portal === 'seller' ? '/en/sell' : '/en';
  await page.goto(`${base}/sign-up`);
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await page.goto(await linkFrom(email, /Confirm your email/));
  await expect(page).toHaveURL(new RegExp(`${base}/sign-in\\?verified=1$`));
}

export async function signIn(page: Page, email: string) {
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

const REPO_ROOT = resolve(import.meta.dirname, '../..');

/**
 * Gives a user a platform role with the same command an operator uses on a server. There is no API
 * for it, by design. It ends the user's sessions, so they sign in again afterwards.
 */
export function grantRole(email: string, role: 'REVIEWER' | 'ADMIN') {
  runApiScript('grant-platform-role.js', [email, role]);
}

/** True when the stack under test is `pnpm local:up` rather than Compose. */
function localStack(): boolean {
  const chosen = process.env['E2E_STACK'];
  if (chosen === 'local' || chosen === 'compose') return chosen === 'local';
  const state = join(REPO_ROOT, '.local/run/state.json');
  if (!existsSync(state)) return false;
  return (JSON.parse(readFileSync(state, 'utf8')) as { apps?: boolean }).apps === true;
}

/** Runs one of the API's command-line scripts against the stack under test. */
export function runApiScript(script: string, args: string[]) {
  if (localStack()) {
    // Same build and root `.env` as the running API.
    execFileSync(process.execPath, [join('dist/scripts', script), ...args], {
      cwd: join(REPO_ROOT, 'apps/api'),
      stdio: 'pipe',
    });
  } else {
    execFileSync(
      'docker',
      ['compose', 'exec', '-T', 'api', 'node', `dist/scripts/${script}`, ...args],
      { cwd: REPO_ROOT, stdio: 'pipe' },
    );
  }
}

/** Turns on two-step verification from the security page and returns the authenticator key. */
export async function turnOnTwoFactor(page: Page): Promise<string> {
  await page.goto('/en/seller/security');
  await page.getByRole('button', { name: 'Turn on', exact: true }).click();
  await page.getByLabel('Confirm your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();
  const key = (await page.locator('code').innerText()).trim();
  await page.getByLabel('Code from the app').fill(totp(key));
  await page.getByRole('button', { name: 'Turn on two-step verification' }).click();
  await expect(page.getByText('Two-step verification is on.').first()).toBeVisible();
  return key;
}

/** A member of staff, signed in through both steps and looking at the review queue. */
export async function staffMember(page: Page, label: string, role: 'REVIEWER' | 'ADMIN') {
  const email = uniqueEmail(label);
  await signUpAndVerify(page, email, role === 'ADMIN' ? 'Admin Ali' : 'Reviewer Rabia');
  await signIn(page, email);
  await expect(page).toHaveURL(/\/en\/seller$/);
  const key = await turnOnTwoFactor(page);
  grantRole(email, role);
  await page.goto('/en/sell/sign-in');
  await signIn(page, email);
  await expect(page).toHaveURL(/\/en\/two-factor/);
  await page.getByLabel('Authenticator code').fill(totp(key));
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page).toHaveURL(/\/en\/seller$/);
  return { email, key };
}

/** Verifies a mobile number through the text message the development mailbox receives. */
export async function verifyPhone(page: Page) {
  await page.goto('/en/seller/security');
  const local = `0300${String(Date.now()).slice(-7)}`;
  const international = `+92${local.slice(1)}`;
  await page.getByLabel('Pakistani mobile number').fill(local);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByText(`We sent a 6-digit code to ${international}`)).toBeVisible();
  const text = await latestMessage(`sms+${international.slice(1)}@sms.zewarhub.local`, /SMS to/);
  await page.getByLabel('Code from the text message').fill(/\b(\d{6})\b/.exec(text)?.[1] ?? '');
  await page.getByRole('button', { name: 'Confirm number' }).click();
  await expect(page.getByText('Verified', { exact: true })).toBeVisible();
}
