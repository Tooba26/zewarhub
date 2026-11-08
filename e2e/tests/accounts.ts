import { expect, type Page } from '@playwright/test';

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

export async function signUpAndVerify(page: Page, email: string, name = 'Ayesha Khan') {
  await page.goto('/en/sign-up');
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await page.goto(await linkFrom(email, /Confirm your email/));
  await expect(page).toHaveURL(/\/en\/sign-in\?verified=1$/);
}

export async function signIn(page: Page, email: string) {
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
}
