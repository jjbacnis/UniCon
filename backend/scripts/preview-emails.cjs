/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Exports synthetic local HTML/text previews only; no environment, database, provider or mail calls.
 */
const { mkdtempSync, writeFileSync, readFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { authenticationPoliciesSchema } = require('../dist/config/authentication-policies');
const { renderEmail } = require('../dist/shared/email/email.templates');
const directory = mkdtempSync(join(tmpdir(), 'unicon-email-preview-'));
const logo = readFileSync(resolve(__dirname, '../src/shared/email/assets/unicon-logo-v1.png'));
const logoUrl = 'https://assets.unicon.example/unicon-logo-v1.png';
writeFileSync(join(directory, 'unicon-logo-v1.png'), logo, { flag: 'wx' });
const lifetimeSeconds = authenticationPoliciesSchema.parse({}).otp.lifetimeSeconds;
const variants = [
  { kind: 'otp', code: '001234', lifetimeSeconds },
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
  // Relative asset avoids data-URL/CSP restrictions; keep the PNG beside exported HTML.
  const localHtml = output.html.replace(logoUrl, './unicon-logo-v1.png');
  writeFileSync(join(directory, `${input.kind}.html`), localHtml, { flag: 'wx' });
  for (const width of [320, 375, 600]) {
    // An iframe provides a real narrow viewport for media queries; body width alone does not.
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Unicon ${input.kind} ${width}px preview</title></head><body style="margin:0;padding:16px;font-family:Arial,sans-serif;"><p>Preview viewport: ${width}px. Logo enabled.</p><iframe title="Unicon ${input.kind} email" src="./${input.kind}.html" style="width:${width}px;max-width:100%;height:1100px;border:1px solid #ddd;"></iframe></body></html>`;
    writeFileSync(join(directory, `${input.kind}-${width}.html`), html, { flag: 'wx' });
  }
  const imagesDisabled = output.html.replace(/<img [^>]+>/, '<span>Unicon</span>');
  writeFileSync(join(directory, `${input.kind}-images-disabled.html`), imagesDisabled, {
    flag: 'wx',
  });
}
const links = variants
  .map(
    ({ kind }) =>
      `<li>${kind}: ${[320, 375, 600].map((width) => `<a href="./${kind}-${width}.html">${width}px — logo enabled</a>`).join(' · ')} · <a href="./${kind}-images-disabled.html">Images intentionally disabled — text fallback</a> · <a href="./${kind}.txt">Plain text</a></li>`,
  )
  .join('');
writeFileSync(
  join(directory, 'index.html'),
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Unicon email previews</title></head><body><h1>Unicon email previews</h1><p>Synthetic content only. Keep unicon-logo-v1.png with these files. Image-disabled previews intentionally show text instead of the logo.</p><ul>${links}</ul></body></html>`,
  { flag: 'wx' },
);
console.log(`Synthetic email previews (no messages sent): ${directory}`);
