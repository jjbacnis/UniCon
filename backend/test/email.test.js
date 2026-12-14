/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies email rendering, adapter uncertainty/redaction and startup guards without real network calls.
 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { renderEmail, otpValidityCopy } = require('../dist/shared/email/email.templates');
const { createFakeEmailAdapter } = require('../dist/shared/email/fake-email-adapter');
const { createResendEmailAdapter } = require('../dist/shared/email/resend-email-adapter');
const { selectEmailAdapter, createEmailService } = require('../dist/shared/email/email.service');
const { parseAuthenticationSettings } = require('../dist/config/authentication');
const { authenticationEnvironment } = require('./support/authentication-config.cjs');
const logo = 'https://mail.unicon.example/assets/unicon-logo-v1.png';
const id = '000000000000000000000001';
const settings = () =>
  parseAuthenticationSettings(
    authenticationEnvironment(),
    'test',
    'synthetic-application-key-xxxxxxxxxxxxxxxxxxxx',
  );
const message = () => ({
  from: 'security@mail.unicon.example',
  to: 'synthetic@college.invalid',
  ...renderEmail({ kind: 'otp', code: '001234' }, logo),
});

test('OTP HTML follows reference with contiguous dynamic copyable digits and plain-text parity', () => {
  const output = renderEmail({ kind: 'otp', code: '001234' }, logo);
  assert.match(output.html, />001234<\/div>/);
  assert.match(output.html, /letter-spacing:8px/);
  assert.match(output.html, /max-width:600px/);
  assert.match(output.html, /#15418A/);
  assert.match(output.html, /#F9A531/);
  assert.match(output.html, /role="presentation"/);
  assert.match(output.html, /alt="UniCon"/);
  assert.ok(output.html.includes(otpValidityCopy));
  assert.ok(output.text.includes(otpValidityCopy));
  assert.ok(output.text.includes('\n001234\n'));
  assert.equal((output.html.match(/<img /g) || []).length, 1);
  assert.doesNotMatch(
    output.html,
    /<script|<form|<style|<svg|background-image|display:flex|display:grid/i,
  );
  assert.doesNotMatch(output.text, /<[^>]+>/);
});

test('all security variants share layout and escape untrusted device metadata', () => {
  for (const kind of ['newSignIn', 'sessionCompromise']) {
    const output = renderEmail(
      {
        kind,
        occurredAt: '2035-01-01T00:00:00.000Z',
        browser: '<img onerror="x">',
        os: 'Synthetic & OS',
      },
      logo,
    );
    assert.match(output.html, /&lt;img onerror=&quot;x&quot;&gt;/);
    assert.match(output.html, /Synthetic &amp; OS/);
    assert.match(output.html, /Settings → Sessions/);
    assert.match(output.html, /© UniCon/);
    assert.match(output.text, /Date\/time \(UTC\): 2035-01-01/);
    assert.match(output.text, /Synthetic & OS/);
    assert.doesNotMatch(output.html, /<img onerror/);
    assert.doesNotMatch(output.html, /Use this code/);
  }
});

test('rendering rejects malformed code, unsafe asset URLs, unsupported versions and control metadata', () => {
  for (const code of ['12345', '1234567', '<12345', '１２３４５６', '12345\n'])
    assert.throws(() => renderEmail({ kind: 'otp', code }, logo));
  for (const url of [
    'javascript:alert(1)',
    'http://mail.unicon.example/logo.png',
    'https://x.invalid/logo.svg',
    'https://x.invalid/logo.png?track=user',
    'https://secret@x.invalid/logo.png',
  ])
    assert.throws(() => renderEmail({ kind: 'otp', code: '123456' }, url));
  assert.throws(() => renderEmail({ kind: 'otp', code: '123456' }, logo, 'missing'));
  assert.throws(() =>
    renderEmail({ kind: 'newSignIn', occurredAt: 'invalid', browser: 'x', os: 'x' }, logo),
  );
});

test('Fake adapter is nonproduction only, captures messages in memory and deduplicates identical attempts', async () => {
  assert.throws(() => createFakeEmailAdapter('production'));
  const fake = createFakeEmailAdapter('test');
  let admissions = 0;
  const before = async () => {
    admissions++;
    return true;
  };
  const first = await fake.adapter.send(message(), id, before);
  assert.deepEqual(await fake.adapter.send(message(), id, before), first);
  assert.equal(admissions, 1);
  assert.equal(fake.messages.size, 1);
  assert.equal(
    (await fake.adapter.send({ ...message(), text: 'changed' }, id, before)).status,
    'failed',
  );
});

test('Resend uses native HTTP contract and bounded safe success parsing', async () => {
  let call;
  const adapter = createResendEmailAdapter({
    apiKey: 'synthetic-api-key',
    timeoutMs: 100,
    maxRetries: 0,
    fetch: async (...args) => {
      call = args;
      return new Response(JSON.stringify({ id: 'safe-id' }));
    },
  });
  assert.deepEqual(await adapter.send(message(), id, async () => true), {
    status: 'accepted',
    providerId: 'safe-id',
  });
  assert.equal(call[0], 'https://api.resend.com/emails');
  assert.equal(call[1].headers['Idempotency-Key'], `unicon/${id}`);
  assert.equal(call[1].redirect, 'error');
  const payload = JSON.parse(call[1].body);
  assert.deepEqual(Object.keys(payload), ['from', 'to', 'subject', 'html', 'text']);
  assert.equal(payload.from, 'UniCon <security@mail.unicon.example>');
});

test('timeout/transport retry preserves byte-identical body and idempotency key; no raw error escapes', async () => {
  const calls = [];
  const adapter = createResendEmailAdapter({
    apiKey: 'synthetic-api-key',
    timeoutMs: 100,
    maxRetries: 1,
    fetch: async (_url, init) => {
      calls.push(init);
      if (calls.length === 1) throw new Error('private credentials and OTP');
      return new Response(JSON.stringify({ id: 'safe-successor' }));
    },
  });
  assert.equal((await adapter.send(message(), id, async () => true)).status, 'accepted');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].body, calls[1].body);
  assert.deepEqual(calls[0].headers, calls[1].headers);
});

test('timeout remains unknown, 4xx is safe failed, 5xx/conflict and malformed successes are unknown', async () => {
  const scenarios = [
    [
      async (_url, init) =>
        new Promise((_, reject) =>
          init.signal.addEventListener('abort', () => reject(new Error('private timeout'))),
        ),
      'unknown',
    ],
    [async () => new Response('private data', { status: 401 }), 'failed'],
    [async () => new Response('private data', { status: 429 }), 'failed'],
    [async () => new Response('private data', { status: 500 }), 'unknown'],
    [async () => new Response('private data', { status: 409 }), 'unknown'],
    [async () => new Response('not json'), 'unknown'],
    [async () => new Response('x'.repeat(5000)), 'unknown'],
  ];
  for (const [transport, status] of scenarios) {
    const adapter = createResendEmailAdapter({
      apiKey: 'synthetic-api-key',
      timeoutMs: 100,
      maxRetries: 0,
      fetch: transport,
    });
    const result = await adapter.send(message(), id, async () => true);
    assert.equal(result.status, status);
    assert.doesNotMatch(JSON.stringify(result), /private|credentials|001234/);
  }
});

test('every transport attempt requires admission and uncertainty survives a subsequent denial', async () => {
  let sends = 0,
    admissions = 0;
  const adapter = createResendEmailAdapter({
    apiKey: 'synthetic-api-key',
    timeoutMs: 100,
    maxRetries: 1,
    fetch: async () => {
      sends++;
      throw new Error('unknown');
    },
  });
  const outcome = await adapter.send(message(), id, async () => ++admissions === 1);
  assert.equal(sends, 1);
  assert.equal(admissions, 2);
  assert.equal(outcome.status, 'unknown');
  assert.equal((await adapter.send(message(), id, async () => false)).status, 'failed');
});

test('startup/factory guards forbid real test email and production Fake; logo config is validated', () => {
  const config = settings();
  assert.equal(config.email.httpRequestsPerSecond, 2);
  assert.equal(selectEmailAdapter('test', config.email).kind, 'fake');
  assert.throws(() => selectEmailAdapter('test', { ...config.email, adapter: 'resend' }));
  assert.throws(() =>
    createEmailService({
      environment: 'test',
      adapter: { kind: 'resend' },
      settings: config.email,
      policies: config.policies,
    }),
  );
  assert.throws(() =>
    parseAuthenticationSettings(
      authenticationEnvironment({ EMAIL_LOGO_URL: 'http://x.invalid/logo.png' }),
      'test',
      'synthetic-application-key-xxxxxxxxxxxxxxxxxxxx',
    ),
  );
  assert.throws(() =>
    parseAuthenticationSettings(
      authenticationEnvironment({
        NODE_ENV: 'production',
        API_ORIGIN: 'https://api.unicon.example',
        EMAIL_LOGO_URL: undefined,
      }),
      'production',
      'synthetic-application-key-xxxxxxxxxxxxxxxxxxxx',
    ),
  );
});
