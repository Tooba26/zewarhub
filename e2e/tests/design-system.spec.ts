import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const PAGES = [
  '',
  '/stores',
  '/how-it-works',
  '/sign-in',
  '/sign-up',
  '/sell',
  '/sell/sign-in',
  '/sell/sign-up',
  '/forgot-password',
  '/design',
  '/design/components',
  '/design/feedback',
  '/design/register',
  '/design/dashboard',
  '/design/dashboard/products',
  '/design/dashboard/products/NJ-RNG-0142',
  '/design/dashboard/orders',
  '/design/dashboard/reports',
  '/design/dashboard/application',
  '/no-such-page',
] as const;
const LOCALES = ['en', 'ur'] as const;
const THEMES = ['light', 'dark'] as const;

/** Scroll reveals stay transparent until seen, so visit the whole page before inspecting it. */
async function revealEverything(page: Page) {
  await page.evaluate(async () => {
    const step = window.innerHeight / 2;
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      window.scrollTo({ top: y, behavior: 'instant' });
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  await page.waitForTimeout(1200);
}

async function setTheme(page: Page, theme: string) {
  await page
    .context()
    .addCookies([
      { name: 'zewar_theme', value: theme, url: 'http://localhost:3000', sameSite: 'Lax' },
    ]);
}

test.describe('accessibility', () => {
  for (const locale of LOCALES) {
    for (const theme of THEMES) {
      for (const path of PAGES) {
        test(`axe passes: /${locale}${path} in ${theme}`, async ({ page }) => {
          await setTheme(page, theme);
          await page.goto(`/${locale}${path}`);
          await revealEverything(page);
          const { violations } = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
            .analyze();
          expect(
            violations.map((v) => ({
              id: v.id,
              nodes: v.nodes.map((n) => `${n.target.join(' ')}: ${n.failureSummary ?? ''}`),
            })),
          ).toEqual([]);
        });
      }
    }
  }

  test('skip link is the first stop and moves to the content', async ({ page }) => {
    await page.goto('/en');
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#content$/);
  });

  test('tabs follow the reading direction in both languages', async ({ page }) => {
    await page.goto('/en/design/components');
    await page.getByRole('tab', { name: 'Details' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Photos' })).toBeFocused();
    await expect(page.getByRole('tab', { name: 'Photos' })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    await page.goto('/ur/design/components');
    await page.getByRole('tab', { name: 'تفصیل' }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('tab', { name: 'تصاویر' })).toBeFocused();
  });

  test('dialog traps focus, closes on Escape and returns focus', async ({ page }) => {
    await page.goto('/en/design/components');
    const opener = page.getByRole('button', { name: 'Open dialog' });
    await opener.click();
    const dialog = page.getByRole('dialog', { name: 'Archive this product?' });
    await expect(dialog).toBeVisible();
    for (let press = 0; press < 6; press += 1) {
      await page.keyboard.press('Tab');
      const insideOrBrowser = await page.evaluate(() => {
        const active = document.activeElement;
        return active === document.body || Boolean(active?.closest('dialog'));
      });
      expect(insideOrBrowser).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  });

  test('form errors are tied to their fields', async ({ page }) => {
    await page.goto('/en/design/components');
    const phone = page.getByLabel('Mobile number');
    await expect(phone).toHaveAttribute('aria-invalid', 'true');
    await expect(phone).toHaveAccessibleDescription(/Enter a Pakistani mobile number/);
  });

  test('toast appears in a live region', async ({ page }) => {
    await page.goto('/en/design/components');
    await page.getByRole('button', { name: 'Show notice' }).click();
    await expect(page.getByRole('status', { name: 'Notices' })).toContainText(
      'Your changes have been saved.',
    );
  });
});

test.describe('languages', () => {
  test('root redirects by browser language, keeping the visible host', async ({ browser }) => {
    for (const [locale, target] of [
      ['ur-PK', '/ur'],
      ['en-GB', '/en'],
      ['fr-FR', '/en'],
    ] as const) {
      const context = await browser.newContext({ locale });
      const page = await context.newPage();
      await page.goto('http://localhost:3000/');
      expect(new URL(page.url()).host).toBe('localhost:3000');
      expect(new URL(page.url()).pathname).toBe(target);
      await context.close();
    }
  });

  test('Urdu pages are right to left, in Urdu fonts', async ({ page }) => {
    await page.goto('/ur');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ur');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('زیورات');

    const fonts = await page.evaluate(async () => {
      await document.fonts.ready;
      const family = (element: Element | null) =>
        element ? getComputedStyle(element).fontFamily : '';
      const loaded = [...document.fonts]
        .filter((font) => font.status === 'loaded')
        .map((font) => font.family);
      return { heading: family(document.querySelector('h1')), body: family(document.body), loaded };
    });
    expect(fonts.heading).toMatch(/nastaliq/i);
    expect(fonts.body).toMatch(/naskh/i);
    expect(fonts.loaded.join(' ')).toMatch(/nastaliq/i);
    expect(fonts.loaded.join(' ')).toMatch(/naskh/i);
  });

  test('English pages do not download the Urdu fonts', async ({ page }) => {
    const fontRequests: string[] = [];
    page.on('request', (request) => {
      if (request.resourceType() === 'font') fontRequests.push(request.url());
    });
    await page.goto('/en');
    await page.evaluate(() => document.fonts.ready);
    const loaded = await page.evaluate(() =>
      [...document.fonts].filter((font) => font.status === 'loaded').map((font) => font.family),
    );
    expect(loaded.join(' ')).not.toMatch(/nastaliq|naskh/i);
    expect(fontRequests.length).toBeGreaterThan(0);
  });

  test('switching language stays on the same page', async ({ page }) => {
    await page.goto('/en/design');
    await page.getByRole('link', { name: /اردو/ }).first().click();
    await expect(page).toHaveURL(/\/ur\/design$/);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('ڈیزائن گیلری');
    await page
      .getByRole('link', { name: /English/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/en\/design$/);
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  });

  test('figures stay left to right with Western digits inside Urdu', async ({ page }) => {
    await page.goto('/ur/design/feedback');
    const figure = page.getByText('PK36 SCBL 0000 0011 2345 6702');
    await expect(figure).toBeVisible();
    await expect(figure).toHaveAttribute('dir', 'ltr');
    const pageText = await page.getByRole('main').innerText();
    expect(pageText).not.toMatch(/[۰-۹٠-٩]/);
  });

  test('Urdu dates read in the page direction, not forced left to right', async ({ page }) => {
    await page.goto('/ur/design/dashboard/orders');
    const date = page.locator('time').first();
    await expect(date).toContainText('نومبر');
    expect(await date.evaluate((el) => getComputedStyle(el).direction)).toBe('rtl');
  });

  test('layout mirrors in Urdu', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/en/design/dashboard');
    const enSide = await page.locator('aside').boundingBox();
    await page.goto('/ur/design/dashboard');
    const urSide = await page.locator('aside').boundingBox();
    expect(enSide?.x).toBe(0);
    expect((urSide?.x ?? 0) + (urSide?.width ?? 0)).toBe(1280);
  });
});

test.describe('layout', () => {
  for (const locale of LOCALES) {
    for (const path of PAGES) {
      for (const width of [360, 768, 1280]) {
        test(`no sideways scrolling or clipped controls: /${locale}${path} at ${String(width)}`, async ({
          page,
        }) => {
          await page.setViewportSize({ width, height: 800 });
          await page.goto(`/${locale}${path}`);
          await page.evaluate(() => document.fonts.ready);
          const result = await page.evaluate(() => {
            const clipped = [
              ...document.querySelectorAll('button, a, h1, h2, h3, label, select, input'),
            ]
              .filter((el) => el instanceof HTMLElement && el.offsetParent !== null)
              .filter(
                (el) =>
                  el.scrollHeight > el.clientHeight + 1 &&
                  getComputedStyle(el).overflowY !== 'visible',
              )
              .map((el) => el.outerHTML.slice(0, 120));
            return {
              sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth,
              clipped,
            };
          });
          expect(result).toEqual({ sideways: false, clipped: [] });
        });
      }
    }
  }

  test('dashboard drawer opens on a phone and mirrors in Urdu', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/ur/design/dashboard');
    await expect(page.locator('aside')).toBeHidden();
    await page.getByRole('button', { name: 'فہرست کھولیں' }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();
    await expect
      .poll(async () => {
        const box = await drawer.boundingBox();
        return Math.round((box?.x ?? 0) + (box?.width ?? 0));
      })
      .toBe(360);
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
  });
});

test.describe('theme', () => {
  test('choice applies immediately and survives a reload', async ({ page }) => {
    await page.goto('/en');
    const toggle = page.getByRole('button', { name: 'Switch between light and dark' });
    await toggle.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
      'rgb(7, 22, 15)',
    );
    // And back again.
    await toggle.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });

  test('follows the device when no choice is made', async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: 'dark' });
    const page = await context.newPage();
    await page.goto('http://localhost:3000/en');
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
      'rgb(7, 22, 15)',
    );
    await context.close();
  });
});

test.describe('motion', () => {
  test('reveals and smooth scrolling run by default', async ({ page }) => {
    await page.goto('/en');
    await expect(page.locator('html.lenis')).toBeAttached();
    const reveal = page.locator('[data-reveal]').first();
    await reveal.scrollIntoViewIfNeeded();
    await expect(reveal).toHaveCSS('opacity', '1');
  });

  test('dashboards keep native scrolling', async ({ page }) => {
    await page.goto('/en/design/dashboard');
    await page.waitForTimeout(300);
    await expect(page.locator('html.lenis')).not.toBeAttached();
  });

  test('reduced motion removes movement and smooth scrolling', async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.goto('http://localhost:3000/en');
    await page.waitForTimeout(300);
    await expect(page.locator('html.lenis')).not.toBeAttached();

    const moving = await page.evaluate(() =>
      [...document.querySelectorAll('[data-reveal]')].map((el) => getComputedStyle(el).transform),
    );
    expect(moving.length).toBeGreaterThan(0);
    expect(new Set(moving)).toEqual(new Set(['none']));

    const running = await page.evaluate(
      () =>
        document.getAnimations().filter((animation) => {
          const timing = animation.effect?.getComputedTiming();
          return timing?.iterations === Infinity || Number(timing?.duration ?? 0) > 1;
        }).length,
    );
    expect(running).toBe(0);

    const reveal = page.locator('[data-reveal]').first();
    await reveal.scrollIntoViewIfNeeded();
    await expect(reveal).toHaveCSS('opacity', '1');
    await context.close();
  });

  test('content stays visible without JavaScript', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto('http://localhost:3000/en');
    await expect(page.locator('[data-reveal]').first()).toHaveCSS('opacity', '1');
    await context.close();
  });
});

test.describe('navigation and hover', () => {
  test('header turns transparent once the page scrolls', async ({ page }) => {
    await page.goto('/en');
    const header = page.locator('header');
    const solidLayer = () =>
      header.evaluate((element) => getComputedStyle(element, '::before').opacity);

    await expect(header).not.toHaveAttribute('data-scrolled');
    expect(await solidLayer()).toBe('1');

    await page.evaluate(() => {
      window.scrollTo({ top: 500, behavior: 'instant' });
    });
    await expect(header).toHaveAttribute('data-scrolled');
    await expect.poll(solidLayer).toBe('0');
  });

  test('links have no underline', async ({ page }) => {
    for (const path of ['/en', '/en/design/components', '/en/design/dashboard']) {
      await page.goto(path);
      const underlined = await page.evaluate(
        () =>
          [...document.querySelectorAll('a')].filter((link) =>
            getComputedStyle(link).textDecorationLine.includes('underline'),
          ).length,
      );
      expect(underlined, path).toBe(0);
    }
  });

  test('hover shows a translucent highlight', async ({ page }) => {
    await page.goto('/en/how-it-works');
    const link = page.getByRole('link', { name: 'Store types' }).first();
    const wash = () => link.evaluate((element) => getComputedStyle(element, '::before'));
    const opacity = () => link.evaluate((element) => getComputedStyle(element, '::before').opacity);
    expect(await opacity()).toBe('0');
    await link.hover();
    await expect.poll(opacity).toBe('1');
    const { backgroundColor } = await wash();
    expect(backgroundColor).toMatch(/\/ 0\.|rgba\(.*, 0\./);
  });

  test('every dashboard section is one click away and marked as current', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/en/design/dashboard');
    const nav = page.getByRole('navigation', { name: 'Seller menu' }).first();
    for (const [name, url] of [
      ['Products', /\/products$/],
      ['Orders', /\/orders$/],
      ['Reports', /\/reports$/],
      ['Application', /\/application$/],
      ['Overview', /\/dashboard$/],
    ] as const) {
      await nav.getByRole('link', { name }).click();
      await expect(page).toHaveURL(url);
      await expect(nav.getByRole('link', { name })).toHaveAttribute('aria-current', 'page');
    }
  });

  test('a product opens on its own page, with details in tabs', async ({ page }) => {
    await page.goto('/en/design/dashboard/products');
    await page.getByRole('link', { name: /Gold ring/ }).click();
    await expect(page).toHaveURL(/\/products\/NJ-RNG-0142$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Gold ring' })).toBeVisible();
    await page.getByRole('tab', { name: 'Pricing' }).click();
    await expect(page.getByText('Price per tola')).toBeVisible();

    const missing = await page.goto('/en/design/dashboard/products/NOPE');
    expect(missing?.status()).toBe(404);
  });

  test('reports switch period and offer a table view', async ({ page }) => {
    await page.goto('/en/design/dashboard/reports');
    const bars = page.getByRole('group', { name: 'Sales over time' }).getByRole('img');
    await expect(bars).toHaveCount(4);
    await page.getByRole('radio', { name: 'Last 5 months' }).check({ force: true });
    await expect(bars).toHaveCount(5);
    await page.getByRole('button', { name: 'Show as table' }).click();
    await expect(page.getByRole('table')).toBeVisible();
  });

  test('sample figures agree between pages', async ({ page }) => {
    // Figures count up when they appear. Reduced motion shows the final value at once.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/en/design/dashboard');
    const sales = await page.getByText(/^Rs\s/).first().innerText();
    await page.goto('/en/design/dashboard/reports');
    await expect(page.getByText(sales, { exact: true }).first()).toBeVisible();
  });
});

test.describe('registration', () => {
  async function fillAccount(page: Page) {
    await page.getByLabel('Full name').fill('Ayesha Khan');
    await page.getByLabel('Email address').fill('ayesha@example.com');
    await page.getByLabel('Mobile number').fill('0300 1234567');
    await page.getByLabel('Password').fill('a-long-enough-password');
  }

  test('moves through each step, checks fields and can go back to edit', async ({ page }) => {
    await page.goto('/en/design/register');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Create your account' }),
    ).toBeVisible();

    // Nothing moves on until this step is valid, and the first problem gets focus.
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByLabel('Full name')).toBeFocused();
    await expect(page.getByLabel('Email address')).toHaveAccessibleDescription(/valid email/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Create your account' }),
    ).toBeVisible();

    await fillAccount(page);
    await page.getByRole('button', { name: 'Continue' }).click();
    const storeHeading = page.getByRole('heading', { level: 1, name: 'Tell us about your store' });
    await expect(storeHeading).toBeFocused();

    await page.locator('label', { hasText: 'Handmade art' }).click();
    await page.getByLabel('Store name').fill('Noor Crafts');
    await page.getByLabel('City').fill('Lahore');
    await page.getByRole('button', { name: 'Continue' }).click();

    await page.getByLabel('CNIC number').fill('12345');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByLabel('CNIC number')).toHaveAttribute('aria-invalid', 'true');
    await page.getByLabel('CNIC number').fill('35202-1234567-1');
    await page.getByRole('button', { name: 'Continue' }).click();

    // Review shows the answers, never the password, and editing is one click.
    const main = page.getByRole('main');
    await expect(main).toContainText('Noor Crafts');
    await expect(main).toContainText('Handmade art');
    await expect(main).not.toContainText('a-long-enough-password');
    await page.getByRole('button', { name: 'Edit: Store' }).click();
    await expect(page.getByLabel('Store name')).toHaveValue('Noor Crafts');

    // Steps already completed can be reached directly from the progress bar.
    await page.getByRole('button', { name: 'Review' }).click();
    await page.getByRole('button', { name: 'Submit application' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('end of the preview');
    await expect(main).toContainText('Nothing was saved or sent');
  });

  test('steps not reached yet cannot be skipped to', async ({ page }) => {
    await page.goto('/en/design/register');
    await expect(page.getByRole('button', { name: 'Review' })).toBeDisabled();
  });

  test('the form sends nothing to the server', async ({ page }) => {
    const posts: string[] = [];
    page.on('request', (request) => {
      if (request.method() !== 'GET') posts.push(request.url());
    });
    await page.goto('/en/design/register');
    await fillAccount(page);
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByLabel('Store name')).toBeVisible();
    expect(posts).toEqual([]);
  });

  test('every step passes accessibility checks in Urdu', async ({ page }) => {
    await page.goto('/ur/design/register');
    const check = async () => {
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(violations.map((v) => v.id)).toEqual([]);
    };
    await check();
    await page.getByRole('button', { name: 'جاری رکھیں' }).click();
    await check();
    await page.getByLabel('پورا نام').fill('عائشہ خان');
    await page.getByLabel('ای میل پتا').fill('ayesha@example.com');
    await page.getByLabel('موبائل نمبر').fill('0300 1234567');
    await page.getByLabel('پاس ورڈ').fill('a-long-enough-password');
    await page.getByRole('button', { name: 'جاری رکھیں' }).click();
    await expect(page.getByLabel('دکان کا نام')).toBeVisible();
    await check();
  });
});

test.describe('collapsible sidebar', () => {
  test('folds to icons, keeps names available, and remembers the choice', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/en/design/dashboard');
    const aside = page.locator('aside');
    const wide = (await aside.boundingBox())?.width ?? 0;
    expect(wide).toBeGreaterThan(200);

    const toggle = page.getByRole('button', { name: 'Collapse menu' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await toggle.click();
    await expect.poll(async () => (await aside.boundingBox())?.width ?? 0).toBeLessThan(100);
    await expect(page.getByRole('button', { name: 'Expand menu' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    // Icons only, but every link keeps its accessible name, and the name appears on hover.
    const products = aside.getByRole('link', { name: 'Products' });
    await expect(products).toBeVisible();
    await products.hover();
    await expect(products.locator('.rail-tip')).toHaveCSS('opacity', '1');

    await page.reload();
    await expect.poll(async () => (await aside.boundingBox())?.width ?? 0).toBeLessThan(100);
    await page.getByRole('button', { name: 'Expand menu' }).click();
    await expect.poll(async () => (await aside.boundingBox())?.width ?? 0).toBeGreaterThan(200);
  });

  test('collapses toward the reading side in Urdu', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/ur/design/dashboard');
    await page.getByRole('button', { name: 'فہرست سمیٹیں' }).click();
    const aside = page.locator('aside');
    await expect.poll(async () => (await aside.boundingBox())?.width ?? 0).toBeLessThan(100);
    const box = await aside.boundingBox();
    expect(Math.round((box?.x ?? 0) + (box?.width ?? 0))).toBe(1280);
  });
});

test.describe('cards', () => {
  test('each card keeps its own gem colour', async ({ page }) => {
    await page.goto('/en/how-it-works');
    const gems = await page
      .locator('.case')
      .evaluateAll((cards) =>
        cards.map((card) => getComputedStyle(card).getPropertyValue('--gem').trim()),
      );
    expect(new Set(gems).size).toBeGreaterThanOrEqual(3);
  });
});

test.describe('count-up figures', () => {
  test('settle on the real value', async ({ page }) => {
    await page.goto('/en/design/dashboard');
    const sales = page.getByText(/^Rs\s/).first();
    await expect(sales).toHaveText('Rs 3,312,000', { timeout: 5000 });
  });
});
