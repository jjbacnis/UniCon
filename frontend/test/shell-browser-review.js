/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Reviews built demo/production shells using external Playwright and local preview servers.
 */

import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const { chromium } = await import(process.argv[2] ?? 'playwright');
const directory = new URL(process.argv[3] ?? '../review/fe03/', import.meta.url);
await mkdir(directory, { recursive: true });
const browser = await chromium.launch({ headless: true });
const results = [];
try {
  for (const width of [1440, 768, 375]) {
    for (const scenario of ['guest', 'student', 'messages']) {
      const page = await browser.newPage({
        viewport: { width, height: 1000 },
        reducedMotion: 'reduce',
      });
      const errors = [];
      const apiRequests = [];
      const sourceRequests = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('request', (request) => {
        if (new URL(request.url()).pathname.startsWith('/api/')) apiRequests.push(request.url());
        if (new URL(request.url()).pathname.startsWith('/src/')) sourceRequests.push(request.url());
      });
      // The product now scrolls inside its stable demo viewport.
      const variant = scenario === 'guest' ? 'guest' : 'student';
      const path = scenario === 'messages' ? 'messages/sample-conversation' : 'feed';
      const target = `http://127.0.0.1:4174/demo.html#/${variant}/${path}`;
      await page.goto(target);
      await page.evaluate(() => document.fonts.ready);
      const heading = page.getByRole('heading', {
        level: 1,
        name: scenario === 'messages' ? 'Conversation' : 'Home',
      });
      await heading.waitFor();
      await page.waitForFunction(
        () => document.activeElement === document.querySelector('main h1'),
      );
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
        `${width}/${scenario} overflow`,
      );
      const discovery = page.getByRole('complementary', { name: 'Discovery' });
      assert.equal(await discovery.isVisible(), width >= 1200 && scenario !== 'messages');
      const nav = page.getByRole('navigation', {
        name: width < 768 ? 'Mobile navigation' : 'Main navigation',
        exact: true,
      });
      const active = nav.getByRole('link', {
        name: scenario === 'messages' ? 'Messages' : 'Home',
        exact: true,
      });
      assert.equal(await active.getAttribute('aria-current'), 'page');
      if (scenario === 'guest')
        assert.equal(await nav.getByRole('link', { name: 'Profile', exact: true }).count(), 0);
      await page.screenshot({
        path: fileURLToPath(new URL(`${scenario}-${width}.png`, directory)),
        fullPage: width >= 768,
      });
      const beforeSkipUrl = page.url();
      const beforeSkipHistory = await page.evaluate(() => history.length);
      await page.locator('.unicon-demo__screen').evaluate((node) => {
        node.scrollTop = 0;
      });
      const targetScroll = await page.getByRole('main').evaluate((element) => {
        const screen = element.closest('.unicon-demo__screen');
        return Math.min(
          element.getBoundingClientRect().top -
            screen.getBoundingClientRect().top +
            screen.scrollTop,
          Math.max(0, screen.scrollHeight - screen.clientHeight),
        );
      });
      await page.getByRole('link', { name: 'Skip to content' }).focus();
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.activeElement === document.querySelector('main'));
      assert.equal(page.url(), beforeSkipUrl);
      assert.equal(await page.evaluate(() => history.length), beforeSkipHistory);
      assert.ok(
        Math.abs(
          (await page.locator('.unicon-demo__screen').evaluate((node) => node.scrollTop)) -
            targetScroll,
        ) <= 2,
      );
      assert.equal(await active.getAttribute('aria-current'), 'page');
      await page.locator('.unicon-demo__toolbar > summary').click();
      assert.equal(
        await page
          .getByRole('navigation', { name: 'Demo presentation' })
          .getByRole('link', { name: variant === 'guest' ? 'Guest layout' : 'Student layout' })
          .getAttribute('aria-current'),
        'page',
      );
      await page.locator('.unicon-demo__toolbar > summary').click();
      await page.reload();
      await heading.waitFor();
      if (width < 768) {
        const menu = page.getByRole('button', { name: 'Open navigation menu' });
        await menu.focus();
        await page.keyboard.press('Enter');
        const dialog = page.getByRole('dialog', { name: 'Navigation' });
        await dialog.waitFor();
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        assert.equal(await menu.evaluate((element) => document.activeElement === element), true);
        await menu.click();
        const about = dialog.getByRole('link', { name: 'About Unicon', exact: true });
        for (let step = 0; step < 10; step += 1) {
          if (await about.evaluate((element) => document.activeElement === element)) break;
          await page.keyboard.press('Tab');
        }
        assert.equal(await about.evaluate((element) => document.activeElement === element), true);
        await page.keyboard.press('Enter');
        await dialog.waitFor({ state: 'hidden' });
        await page.getByRole('heading', { name: 'About Unicon', level: 1 }).waitFor();
        await page.waitForFunction(
          () => document.activeElement === document.querySelector('main h1'),
        );
        assert.equal(await menu.getAttribute('aria-expanded'), 'false');
        await page.goBack();
        await heading.waitFor();
        await page.waitForFunction(
          () => document.activeElement === document.querySelector('main h1'),
        );
        await page.goForward();
        await page.getByRole('heading', { name: 'About Unicon', level: 1 }).waitFor();
        await page.goBack();
        await heading.waitFor();
      } else {
        if (variant === 'guest') {
          await nav.getByRole('link', { name: 'Join Unicon', exact: true }).click();
          await page.getByRole('dialog', { name: 'Join Unicon', exact: true }).waitFor();
          await page.keyboard.press('Escape');
        }
        const destination = variant === 'guest' ? 'About Unicon' : 'Profile';
        await page.getByRole('link', { name: destination, exact: true }).click();
        await page.getByRole('heading', { name: destination, level: 1 }).waitFor();
        await page.waitForFunction(
          () => document.activeElement === document.querySelector('main h1'),
        );
        await page.goBack();
        await heading.waitFor();
        await page.goForward();
        await page.getByRole('heading', { name: destination, level: 1 }).waitFor();
        await page.goBack();
        await heading.waitFor();
      }
      if (scenario === 'messages') {
        await page.getByRole('link', { name: 'Back to conversations' }).click();
        await page.getByRole('heading', { name: 'Messages', level: 1 }).waitFor();
        await page.getByRole('link', { name: 'Open sample conversation layout' }).click();
        await heading.waitFor();
      } else {
        await page.getByRole('link', { name: 'Events', exact: true }).click();
        await page.waitForFunction(
          () =>
            document.querySelector('.unicon-feed-tabs a[aria-current]')?.textContent === 'Events',
        );
        assert.equal(
          await page
            .getByRole('link', { name: 'Events', exact: true })
            .getAttribute('aria-current'),
          'page',
        );
        assert.equal(page.url().includes('tab=events'), true);
      }
      await page.addStyleTag({ content: 'html { font-size: 200%; }' });
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
        `${width}/${scenario} enlarged overflow`,
      );
      if (width < 768) {
        await page.waitForFunction(() => {
          const shell = document.querySelector('.unicon-shell');
          const main = document.querySelector('main');
          const bottom = document.querySelector('.unicon-mobile-bottom');
          return (
            parseFloat(getComputedStyle(main).paddingBottom) >=
              bottom.getBoundingClientRect().height && shell !== null
          );
        });
      }
      assert.deepEqual(errors, []);
      assert.deepEqual(apiRequests, []);
      assert.deepEqual(sourceRequests, []);
      results.push({
        width,
        scenario,
        builtDemo: true,
        passed: true,
        historyNavigation: true,
        focusManagement: true,
        textResize200: true,
        skipLinkPreservesRoute: true,
      });
      await page.close();
    }
  }
  const production = await browser.newPage();
  await production.goto('http://127.0.0.1:4175/profile?demo=true&variant=student');
  await production.getByRole('heading', { name: 'This section is not available yet' }).waitFor();
  assert.equal(await production.getByRole('navigation', { name: 'Demo presentation' }).count(), 0);
  assert.equal(
    await production.getByRole('link', { name: 'Notifications', exact: true }).count(),
    0,
  );
  await production.goto('http://127.0.0.1:4175/feed?tab=events');
  await production.getByRole('heading', { name: 'Home', level: 1 }).waitFor();
  await production.reload();
  await production.getByRole('heading', { name: 'Home', level: 1 }).waitFor();
  await production.waitForFunction(
    () => document.activeElement === document.querySelector('main h1'),
  );
  const productionUrl = production.url();
  const productionHistory = await production.evaluate(() => history.length);
  await production.getByRole('link', { name: 'Skip to content' }).focus();
  await production.keyboard.press('Enter');
  await production.waitForFunction(() => document.activeElement === document.querySelector('main'));
  assert.equal(production.url(), productionUrl);
  assert.equal(await production.evaluate(() => history.length), productionHistory);
  await production.close();
  await writeFile(
    new URL('browser-results.json', directory),
    JSON.stringify(
      { browser: browser.version(), productionGuestOnly: true, productionSkipLink: true, results },
      null,
      2,
    ) + '\n',
  );
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
