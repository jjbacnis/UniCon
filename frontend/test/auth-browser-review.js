/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Reviews FE-04 against built demo/production using external Playwright, not a dependency.
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.argv[2] ?? 'playwright');
const directory = new URL(process.argv[3] ?? '../review/fe04/', import.meta.url);
await mkdir(directory, { recursive: true });
const browser = await chromium.launch({ headless: true });
const results = [];
const demo = 'http://127.0.0.1:4174/demo.html#';
async function openToolbar(page) {
  if (
    !(await page.locator('.unicon-demo__toolbar').getAttribute('open')) &&
    !(await page.locator('.unicon-demo__toolbar').evaluate((node) => node.open))
  )
    await page.locator('.unicon-demo__toolbar > summary').click();
}
async function paste(page, code) {
  await page.getByRole('textbox', { name: 'Digit 3', exact: true }).evaluate((element, text) => {
    const clipboard = new DataTransfer();
    clipboard.setData('text', text);
    element.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }),
    );
  }, code);
}
async function snap(page, name) {
  await page.evaluate(() => document.fonts.ready);
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
    `${name} overflow`,
  );
  await page.screenshot({
    path: fileURLToPath(new URL(`${name}.png`, directory)),
    fullPage: name.startsWith('page-'),
  });
}
try {
  for (const width of [1440, 768, 375]) {
    for (const mode of ['page', 'modal']) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } });
      const errors = [];
      const requests = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('request', (request) => {
        if (/\/api\/|\/src\/|fonts\.google/.test(request.url())) requests.push(request.url());
      });
      await page.goto(
        `${demo}/guest/${mode === 'page' ? 'auth' : 'feed?tab=events&review=preserved'}`,
      );
      const before = page.url();
      const historyBefore = await page.evaluate(() => history.length);
      let opener;
      if (mode === 'modal') {
        opener = page
          .getByRole('navigation', {
            name: width < 768 ? 'Mobile navigation' : 'Main navigation',
            exact: true,
          })
          .getByRole('link', { name: 'Join Unicon', exact: true });
        await opener.focus();
        await page.keyboard.press('Enter');
        await page.getByRole('dialog', { name: 'Join Unicon', exact: true }).waitFor();
        assert.equal(page.url(), before);
        await page.keyboard.press('Escape');
        await opener.waitFor();
        assert.equal(
          await opener.evaluate((node) => node === document.activeElement),
          true,
          'Escape restores opener',
        );
        await opener.press('Enter');
        await page.getByRole('dialog', { name: 'Join Unicon', exact: true }).waitFor();
        // Mark the actual underlying DOM node; replacement would lose it.
        await page.getByRole('main').evaluate((node) => {
          node.dataset.retained = 'yes';
        });
        const dialog = page.getByRole('dialog', { name: 'Join Unicon', exact: true });
        await dialog.getByRole('button', { name: 'Close dialog' }).focus();
        await page.keyboard.press('Shift+Tab');
        assert.equal(
          await dialog.evaluate((node) => node.contains(document.activeElement)),
          true,
          'focus containment',
        );
      } else assert.equal(await page.locator('.unicon-shell').count(), 0, 'standalone auth layout');
      const welcomeFrame =
        mode === 'page' && width >= 1200
          ? await page.evaluate(() => ({
              fieldsCenter: (() => {
                const bounds = document
                  .querySelector('.unicon-auth-fields')
                  .getBoundingClientRect();
                return bounds.top + bounds.height / 2;
              })(),
              iconTop: document.querySelector('.unicon-auth-illustration').getBoundingClientRect()
                .top,
              formWidth: document.querySelector('.unicon-auth-form').getBoundingClientRect().width,
            }))
          : undefined;
      await snap(page, `${mode}-welcome-${width}`);
      await page.getByLabel('Student email', { exact: true }).fill('review@campus.example.test');
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await page.getByLabel('Digit 1', { exact: true }).waitFor();
      assert.equal(
        await page.getByRole('button', { name: 'Verify', exact: true }).isDisabled(),
        true,
      );
      if (welcomeFrame) {
        await page.waitForFunction((center) => {
          const bounds = document.querySelector('.unicon-auth-fields').getBoundingClientRect();
          return Math.abs(bounds.top + bounds.height / 2 - center) <= 1;
        }, welcomeFrame.fieldsCenter);
        const verificationFrame = await page.evaluate(() => ({
          iconTop: document.querySelector('.unicon-auth-illustration').getBoundingClientRect().top,
          iconCenter: (() => {
            const bounds = document
              .querySelector('.unicon-auth-illustration')
              .getBoundingClientRect();
            return bounds.top + bounds.height / 2;
          })(),
          fieldsCenter: (() => {
            const bounds = document.querySelector('.unicon-auth-fields').getBoundingClientRect();
            return bounds.top + bounds.height / 2;
          })(),
          formWidth: document.querySelector('.unicon-auth-form').getBoundingClientRect().width,
          buttonHeight: document
            .querySelector('.unicon-auth-form .unicon-button--primary')
            .getBoundingClientRect().height,
          formBottom: document.querySelector('.unicon-auth-form').getBoundingClientRect().bottom,
          footerTop: document.querySelector('footer').getBoundingClientRect().top,
        }));
        assert.equal(verificationFrame.iconTop, welcomeFrame.iconTop, 'icon position retained');
        assert.ok(
          Math.abs(verificationFrame.fieldsCenter - verificationFrame.iconCenter) <= 1,
          'fields at icon center',
        );
        assert.equal(verificationFrame.formWidth, welcomeFrame.formWidth, 'shared form width');
        assert.equal(verificationFrame.buttonHeight, 52, 'shared compact primary action');
        assert.ok(verificationFrame.formBottom <= verificationFrame.footerTop, 'OTP clears footer');
      }
      assert.equal(await page.getByText(/^Code expires in/).count(), 0);
      assert.equal(
        await page.getByRole('link', { name: 'Continue as a guest', exact: true }).count(),
        0,
      );
      const resendBounds = await page.getByRole('button', { name: /^Resend in/ }).boundingBox();
      const changeBounds = await page
        .getByRole('button', { name: 'Change email', exact: true })
        .boundingBox();
      assert.ok(
        resendBounds && changeBounds && resendBounds.y + resendBounds.height <= changeBounds.y,
        'secondary actions are stacked',
      );
      await snap(page, `${mode}-verification-${width}`);
      await paste(page, '012345');
      assert.equal(await page.getByLabel('Digit 1', { exact: true }).inputValue(), '0');
      await page.getByLabel('Digit 6', { exact: true }).press('ArrowLeft');
      await page.keyboard.press('Backspace');
      assert.equal(
        await page.getByRole('button', { name: 'Verify', exact: true }).isDisabled(),
        true,
      );
      await paste(page, '012345');
      await page.getByRole('button', { name: 'Verify', exact: true }).click();
      await page.getByLabel('First name', { exact: true }).waitFor();
      assert.equal(
        await page.getByRole('button', { name: 'Join Unicon', exact: true }).isDisabled(),
        true,
      );
      await snap(page, `${mode}-setup-${width}`);
      await page.getByLabel('Add profile photo', { exact: true }).setInputFiles({
        name: 'preview.png',
        mimeType: 'image/png',
        buffer: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
          'base64',
        ),
      });
      await page.getByLabel('First name', { exact: true }).fill('Review');
      await page.getByRole('button', { name: 'Join Unicon', exact: true }).click();
      await page.waitForURL(
        mode === 'page' ? '**#/student/feed' : '**#/student/feed?tab=events&review=preserved',
      );
      await openToolbar(page);
      const avatar = page.getByAltText('Demo session avatar');
      await avatar.waitFor();
      const source = await avatar.getAttribute('src');
      assert.ok(source?.startsWith('blob:'));
      assert.equal(
        await avatar.evaluate((node) => node.complete && node.naturalWidth > 0),
        true,
        'avatar survives form unmount',
      );
      if (mode === 'modal') {
        assert.equal(
          await page.getByRole('main').getAttribute('data-retained'),
          'yes',
          'underlying page retained',
        );
        assert.equal(
          await page.evaluate(() => history.length),
          historyBefore,
          'prefix replaced without history entry',
        );
        assert.equal(
          await page
            .getByRole('link', { name: 'Events', exact: true })
            .getAttribute('aria-current'),
          'page',
        );
      }
      await page
        .getByRole('navigation', { name: 'Demo presentation' })
        .getByRole('link', { name: 'Welcome page' })
        .click();
      await page.locator('.unicon-auth-fields').waitFor();
      assert.equal(
        await page.getByAltText('Demo session avatar').getAttribute('src'),
        source,
        'avatar survives route changes',
      );
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '200%';
      });
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
        '200 percent text overflow',
      );
      if (mode === 'page') {
        const enlarged = await page.evaluate(() => ({
          headerBottom: document.querySelector('.unicon-auth-flow__header').getBoundingClientRect()
            .bottom,
          fieldsTop: document.querySelector('.unicon-auth-fields').getBoundingClientRect().top,
          fieldsBottom: document.querySelector('.unicon-auth-fields').getBoundingClientRect()
            .bottom,
          controlsTop: document.querySelector('.unicon-auth-controls').getBoundingClientRect().top,
          controlsBottom: document.querySelector('.unicon-auth-controls').getBoundingClientRect()
            .bottom,
          footerTop: document.querySelector('footer').getBoundingClientRect().top,
        }));
        assert.ok(enlarged.headerBottom <= enlarged.fieldsTop, 'enlarged header clears fields');
        assert.ok(enlarged.fieldsBottom <= enlarged.controlsTop, 'enlarged fields clear controls');
        assert.ok(enlarged.controlsBottom <= enlarged.footerTop, 'enlarged controls clear footer');
      }
      assert.deepEqual(errors, []);
      assert.deepEqual(requests, []);
      assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
      assert.equal((await page.context().cookies()).length, 0);
      results.push({
        width,
        mode,
        screens: ['welcome', 'verification', 'setup'],
        keyboard: true,
        avatarLifetime: true,
        routeAndHistory: true,
        noNetworkOrCredentials: true,
      });
      await page.close();
    }
  }
  // Modal prefix replacement on a detail route retains page node and router state.
  const detail = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await detail.goto(`${demo}/guest/auth`);
  await openToolbar(detail);
  await detail.getByText('Demo authentication controls', { exact: true }).click();
  await detail.getByLabel('Scenario').selectOption('returning');
  await detail
    .getByRole('navigation', { name: 'Demo presentation' })
    .getByRole('link', { name: 'Guest layout', exact: true })
    .click();
  await detail.getByRole('link', { name: 'Preview Event route' }).click();
  await detail.evaluate(() => {
    history.replaceState(
      { ...history.state, usr: { retainedReviewState: 'event-state' } },
      '',
      `${location.pathname}${location.hash}?review=event&tab=details`,
    );
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  const eventUrl = detail.url();
  await detail.locator('.unicon-demo__toolbar > summary').click();
  await detail.getByRole('main').evaluate((node) => {
    node.dataset.retained = 'event';
  });
  await detail
    .getByRole('navigation', { name: 'Main navigation', exact: true })
    .getByRole('link', { name: 'Join Unicon', exact: true })
    .click();
  await detail.getByLabel('Student email', { exact: true }).fill('returning@campus.example.test');
  await detail.getByRole('button', { name: 'Continue', exact: true }).click();
  await detail.getByLabel('Digit 1', { exact: true }).waitFor();
  await paste(detail, '012345');
  await detail.getByRole('button', { name: 'Verify', exact: true }).click();
  await detail.waitForURL(eventUrl.replace('#/guest/', '#/student/'));
  assert.equal(await detail.getByRole('main').getAttribute('data-retained'), 'event');
  assert.equal(await detail.evaluate(() => history.state.usr.retainedReviewState), 'event-state');
  await detail.close();
  results.push({ eventPathAndQuery: true, underlyingRouterState: true, returningStudent: true });
  // Closing during async work must not reopen a modal or transition the route.
  const cancellation = await browser.newPage();
  await cancellation.goto(`${demo}/guest/feed`);
  await cancellation
    .getByRole('navigation', { name: 'Main navigation', exact: true })
    .getByRole('link', { name: 'Join Unicon', exact: true })
    .click();
  await cancellation
    .getByLabel('Student email', { exact: true })
    .fill('cancel@campus.example.test');
  await cancellation.getByRole('button', { name: 'Continue', exact: true }).click();
  await cancellation.keyboard.press('Escape');
  await cancellation.waitForTimeout(500);
  assert.equal(
    await cancellation.getByRole('dialog', { name: 'Join Unicon', exact: true }).count(),
    0,
  );
  assert.ok(cancellation.url().endsWith('#/guest/feed'));
  assert.equal(await cancellation.getByAltText('Demo session avatar').count(), 0);
  await cancellation.close();
  results.push({ closeDuringPendingRequest: true });
  // Absolute timers, resend preservation, independent expiry/lock states in the built page.
  const page = await browser.newPage();
  await page.goto(`${demo}/guest/auth`);
  await page.getByLabel('Student email', { exact: true }).fill('timers@campus.example.test');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('Digit 1', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: /^Resend in/ }).isDisabled(), true);
  await openToolbar(page);
  await page.getByText('Demo authentication controls', { exact: true }).click();
  await page.getByRole('button', { name: 'Advance 60 seconds', exact: true }).click();
  await page.locator('.unicon-demo__toolbar > summary').click();
  await page.getByRole('button', { name: 'Resend code', exact: true }).click();
  for (let attempt = 0; attempt < 5; attempt++) {
    await paste(page, '111111');
    await page.getByRole('button', { name: 'Verify', exact: true }).click();
    if (attempt < 4) await page.getByRole('alert').filter({ hasText: 'incorrect' }).waitFor();
    else await page.getByRole('status').filter({ hasText: 'temporarily locked' }).waitFor();
  }
  await openToolbar(page);
  await page.getByRole('button', { name: 'Advance 10 minutes', exact: true }).click();
  await page.locator('.unicon-demo__toolbar > summary').click();
  await page.getByRole('status').filter({ hasText: 'expired' }).waitFor();
  await page.close();
  results.push({ timers: true, resend: true, lock: true, expiry: true });
  // Production renders explicit unavailability and working guest navigation in both presentations.
  const production = await browser.newPage();
  const network = [];
  production.on('request', (request) => {
    if (request.url().includes('/api/')) network.push(request.url());
  });
  await production.goto('http://127.0.0.1:4175/auth');
  await production.getByRole('status').filter({ hasText: 'not available' }).waitFor();
  assert.equal(
    await production.getByRole('button', { name: 'Continue', exact: true }).isDisabled(),
    true,
  );
  await production.getByRole('link', { name: 'Continue as a guest', exact: true }).click();
  await production.waitForURL('**/feed');
  const join = production
    .getByRole('navigation', { name: 'Main navigation', exact: true })
    .getByRole('link', { name: 'Join Unicon', exact: true });
  await join.click();
  await production.getByRole('status').filter({ hasText: 'not available' }).waitFor();
  assert.equal(new URL(production.url()).pathname, '/feed');
  await production.keyboard.press('Escape');
  assert.deepEqual(network, []);
  const html = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
  const js = html.match(/src="([^"]+\.js)"/)[1];
  const bundle = await readFile(new URL(`../dist${js}`, import.meta.url), 'utf8');
  for (const marker of [
    'campus.example.test',
    '012345',
    'demo-challenge-',
    'Demo authentication controls',
  ])
    assert.equal(bundle.includes(marker), false, `production marker ${marker}`);
  results.push({ productionUnavailable: true, guestNavigation: true, bundleIsolation: true });
  await production.close();
} finally {
  await browser.close();
}
await writeFile(
  new URL('browser-results.json', directory),
  `${JSON.stringify({ source: 'built dist-demo and dist over HTTP', results }, null, 2)}\n`,
);
console.log(JSON.stringify(results, null, 2));
