/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Captures FE-02 review evidence using externally provided Playwright and Chromium.
 * Run against the local development server; this is not a CI or production E2E gate.
 */

import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Pass an existing Playwright entry path; no browser dependency is added to the app.
const { chromium } = await import(process.argv[2] ?? 'playwright');
const directory = new URL('../review/fe02/', import.meta.url);
await mkdir(directory, { recursive: true });
const browser = await chromium.launch({ headless: true });
const results = [];
try {
  for (const width of [1440, 768, 375]) {
    const page = await browser.newPage({
      viewport: { width, height: 1000 },
      reducedMotion: 'reduce',
    });
    const errors = [];
    const externalRequests = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => {
      if (!request.url().startsWith('http://127.0.0.1:5173/') && !request.url().startsWith('data:'))
        externalRequests.push(request.url());
    });
    await page.goto('http://127.0.0.1:5173/ui-preview.html');
    await page.evaluate(() => document.fonts.ready);
    await page.getByRole('heading', { name: 'Built for what happens next.' }).waitFor();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
      `overflow at ${width}`,
    );
    assert.equal(
      await page.evaluate(() => document.fonts.check('400 16px "Inter Variable"')),
      true,
    );
    const primary = page.getByRole('button', { name: 'Continue', exact: true }).first();
    const geometry = await primary.evaluate((element) => ({
      height: element.getBoundingClientRect().height,
      radius: getComputedStyle(element).borderRadius,
      background: getComputedStyle(element).backgroundColor,
    }));
    assert.equal(geometry.height, 60);
    assert.equal(geometry.radius, '24px');
    assert.equal(geometry.background, 'rgb(21, 65, 138)');
    await primary.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('status').filter({ hasText: 'Preview actions: 1' }).waitFor();
    const disabled = page.getByRole('button', { name: 'Continue', exact: true }).nth(1);
    const pending = page.getByRole('button', { name: 'Continue', exact: true }).nth(2);
    assert.equal(await disabled.isDisabled(), true);
    assert.equal(await pending.isDisabled(), true);
    assert.equal(await pending.getAttribute('aria-busy'), 'true');
    for (const control of [
      page.getByRole('button', { name: 'Preview close icon' }),
      page.getByRole('button', { name: /Open dialog/ }),
    ]) {
      assert.equal(await control.evaluate((element) => element.getBoundingClientRect().height), 44);
    }
    await page.getByRole('textbox', { name: 'Student email' }).fill('student@example.test');
    await page.screenshot({
      path: fileURLToPath(new URL(`preview-${width}.png`, directory)),
      fullPage: true,
    });
    const opener = page.getByRole('button', { name: 'Preview dialog', exact: true });
    await opener.click();
    const dialog = page.getByRole('dialog', { name: 'A little more about you' });
    await dialog.waitFor();
    assert.equal(
      await page.evaluate(() => document.querySelector('dialog').contains(document.activeElement)),
      true,
    );
    assert.equal(
      await dialog.evaluate((element) =>
        getComputedStyle(element).fontFamily.includes('Inter Variable'),
      ),
      true,
    );
    assert.equal(await page.evaluate(() => document.documentElement.style.overflow), 'hidden');
    // Cycle forwards/backwards through every control; native modal focus must remain inside.
    for (const key of [
      'Tab',
      'Tab',
      'Tab',
      'Tab',
      'Shift+Tab',
      'Shift+Tab',
      'Shift+Tab',
      'Shift+Tab',
    ]) {
      await page.keyboard.press(key);
      assert.equal(
        await page.evaluate(() =>
          document.querySelector('dialog').contains(document.activeElement),
        ),
        true,
        `focus escaped with ${key} at ${width}`,
      );
    }
    await page.screenshot({ path: fileURLToPath(new URL(`dialog-${width}.png`, directory)) });
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await opener.evaluate((element) => document.activeElement === element), true);
    assert.equal(await page.evaluate(() => document.documentElement.style.overflow), '');
    await opener.click();
    await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await opener.evaluate((element) => document.activeElement === element), true);
    await opener.click();
    await page.getByRole('button', { name: 'Confirm preview' }).click();
    await page.getByRole('status').filter({ hasText: 'Preview changes confirmed.' }).waitFor();
    assert.equal(await opener.evaluate((element) => document.activeElement === element), true);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(
      await pending
        .locator('.unicon-spinner')
        .evaluate((element) => getComputedStyle(element).animationName),
      'none',
    );
    await page.addStyleTag({ content: 'html { font-size: 200%; }' });

    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
      `200% text overflow at ${width}`,
    );
    await opener.click();
    await dialog.waitFor();
    assert.equal(
      await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth),
      true,
      `dialog overflow at 200% / ${width}`,
    );
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
    assert.deepEqual(externalRequests, []);
    results.push({
      width,
      passed: true,
      primary: geometry,
      localFontsOnly: true,
      nativeDialogFocus: true,
      textResize200: true,
    });
    await page.close();
  }
  await writeFile(
    new URL('browser-results.json', directory),
    JSON.stringify({ browser: browser.version(), results }, null, 2) + '\n',
  );
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
