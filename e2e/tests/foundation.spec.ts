import { expect, test } from '@playwright/test';

test.describe('foundation', () => {
  test('home page renders with the API connected and no browser errors', async ({ page }) => {
    const problems: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(message.text());
    });
    page.on('pageerror', (error) => problems.push(error.message));

    await page.goto('/');

    await expect(page.getByRole('heading', { level: 1, name: 'ZewarHub' })).toBeVisible();
    await expect(page.getByTestId('api-status')).toContainText('API connected');
    expect(problems).toEqual([]);
  });

  test('pages send a nonce-based content security policy', async ({ request }) => {
    const first = await request.get('/');
    const second = await request.get('/');
    const csp = first.headers()['content-security-policy'] ?? '';

    expect(csp).toMatch(/script-src[^;]*'nonce-[a-f0-9]+'/);
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(first.headers()['x-frame-options']).toBe('DENY');
    expect(first.headers()['x-powered-by']).toBeUndefined();
    expect(second.headers()['content-security-policy']).not.toBe(csp);
  });

  test('same-origin /api reaches the API at runtime', async ({ request }) => {
    const response = await request.get('/api/v1/meta');
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({ service: 'zewarhub-api', apiVersion: 'v1' });
  });

  test('API errors come through as problem documents', async ({ request }) => {
    const response = await request.get('/api/v1/does-not-exist');
    expect(response.status()).toBe(404);
    expect(response.headers()['content-type']).toContain('application/problem+json');
    expect(await response.json()).toMatchObject({ code: 'NOT_FOUND' });
  });

  test('the full stack reports ready', async ({ request }) => {
    const response = await request.get('/api/health/ready');
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({
      details: { database: { status: 'up' }, valkey: { status: 'up' } },
    });
  });

  test('web liveness does not depend on the API', async ({ request }) => {
    const response = await request.get('/healthz');
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  test('unknown pages show a helpful not-found page', async ({ page }) => {
    const response = await page.goto('/no-such-page');
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('link', { name: 'Return home' })).toBeVisible();
  });

  test('works at phone width without horizontal scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/');
    const scrolls = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(scrolls).toBe(false);
  });
});
