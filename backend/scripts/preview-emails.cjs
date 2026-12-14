/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Exports synthetic local HTML/text previews only; no environment, database, provider or mail calls.
 */
const { mkdtempSync, writeFileSync, readFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { renderEmail } = require('../dist/shared/email/email.templates');
const directory = mkdtempSync(join(tmpdir(), 'unicon-email-preview-'));
const logo = readFileSync(resolve(__dirname, '../src/shared/email/assets/unicon-logo-v1.png'));
const logoUrl = 'https://assets.unicon.example/unicon-logo-v1.png';
const variants = [
  { kind: 'otp', code: '001234' },
  {
    kind: 'newSignIn',
    occurredAt: '2035-01-01T12:00:00.000Z',
    browser: 'Synthetic Browser',
    os: 'Synthetic OS',
  },
  {
    kind: 'sessionCompromise',
    occurredAt: '2035-01-01T12:00:00.000Z',
    browser: 'Synthetic Browser',
    os: 'Synthetic OS',
  },
];
for (const input of variants) {
  const output = renderEmail(input, logoUrl);
  writeFileSync(join(directory, `${input.kind}.txt`), output.text, { flag: 'wx' });
  for (const width of [320, 375, 600]) {
    // Embed only the logo for offline preview; production HTML keeps its validated HTTPS URL.
    const html = output.html
      .replace(logoUrl, `data:image/png;base64,${logo.toString('base64')}`)
      .replace('margin:0;padding:0;', `margin:0 auto;padding:0;width:${width}px;max-width:100%;`);
    writeFileSync(join(directory, `${input.kind}-${width}.html`), html, { flag: 'wx' });
  }
  const imagesDisabled = output.html.replace(/<img [^>]+>/, '<span>UniCon</span>');
  writeFileSync(join(directory, `${input.kind}-images-disabled.html`), imagesDisabled, {
    flag: 'wx',
  });
}
console.log(`Synthetic email previews (no messages sent): ${directory}`);
