import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const PAGES = ['', '/design', '/design/dashboard', '/no-such-page'] as const;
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
    await page.goto('/en/design');
    await page.getByRole('tab', { name: 'Details' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Photos' })).toBeFocused();
    await expect(page.getByRole('tab', { name: 'Photos' })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    await page.goto('/ur/design');
    await page.getByRole('tab', { name: 'تفصیل' }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('tab', { name: 'تصاویر' })).toBeFocused();
  });

  test('dialog traps focus, closes on Escape and returns focus', async ({ page }) => {
    await page.goto('/en/design');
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
    await page.goto('/en/design');
    const phone = page.getByLabel('Mobile number');
    await expect(phone).toHaveAttribute('aria-invalid', 'true');
    await expect(phone).toHaveAccessibleDescription(/Enter a Pakistani mobile number/);
  });

  test('toast appears in a live region', async ({ page }) => {
    await page.goto('/en/design');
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
    await page.goto('/ur/design');
    const figure = page.getByText('PK36 SCBL 0000 0011 2345 6702');
    await expect(figure).toBeVisible();
    await expect(figure).toHaveAttribute('dir', 'ltr');
    const pageText = await page.getByRole('main').innerText();
    expect(pageText).not.toMatch(/[۰-۹٠-٩]/);
  });

  test('Urdu dates read in the page direction, not forced left to right', async ({ page }) => {
    await page.goto('/ur/design/dashboard');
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
    await page.getByRole('radio', { name: 'Dark' }).check({ force: true });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
      'rgb(23, 16, 25)',
    );
    await expect(page.getByRole('radio', { name: 'Dark' })).toBeChecked();
  });

  test('follows the device when no choice is made', async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: 'dark' });
    const page = await context.newPage();
    await page.goto('http://localhost:3000/en');
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
      'rgb(23, 16, 25)',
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
