/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies email rendering, adapter uncertainty/redaction and startup guards without real network calls.
 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  renderEmail,
  otpValidityCopy,
  formatSecurityTime,
} = require('../dist/shared/email/email.templates');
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
  ...renderEmail({ kind: 'otp', code: '001234', lifetimeSeconds: 600 }, logo),
});

test('OTP HTML follows reference with contiguous dynamic copyable digits and plain-text parity', () => {
  const output = renderEmail({ kind: 'otp', code: '001234', lifetimeSeconds: 600 }, logo);
  assert.match(output.html, />001234<\/div>/);
  assert.match(output.html, /letter-spacing:8px/);
  assert.match(output.html, /max-width:600px/);
  assert.match(output.html, /#15418A/);
  assert.match(output.html, /#F9A531/);
  assert.match(output.html, /role="presentation"/);
  assert.match(output.html, /alt="Unicon"/);
  assert.ok(output.html.includes(otpValidityCopy(600)));
  assert.ok(output.text.includes(otpValidityCopy(600)));
  assert.ok(output.text.includes('\n001234\n'));
  assert.equal((output.html.match(/<img /g) || []).length, 1);
  assert.doesNotMatch(
    output.html,
    /<script|<form|<svg|background-image|display:flex|display:grid/i,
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
    assert.match(output.html, /© Unicon/);
    assert.match(output.text, /Date\/time: January 1, 2035, at 12:00 AM \(UTC\)/);
    assert.match(output.text, /Synthetic & OS/);
    assert.doesNotMatch(output.html, /<img onerror/);
    assert.doesNotMatch(output.html, /Use this code/);
  }
});

test('rendering rejects malformed code, unsafe asset URLs, unsupported versions and control metadata', () => {
  for (const code of ['12345', '1234567', '<12345', '１２３４５６', '12345\n'])
    assert.throws(() => renderEmail({ kind: 'otp', code, lifetimeSeconds: 600 }, logo));
  for (const url of [
    'javascript:alert(1)',
    'http://mail.unicon.example/logo.png',
    'https://x.invalid/logo.svg',
    'https://x.invalid/logo.png?track=user',
    'https://secret@x.invalid/logo.png',
  ])
    assert.throws(() => renderEmail({ kind: 'otp', code: '123456', lifetimeSeconds: 600 }, url));
  assert.throws(() =>
    renderEmail({ kind: 'otp', code: '123456', lifetimeSeconds: 600 }, logo, 'missing'),
  );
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
  assert.equal(payload.from, 'Unicon <security@mail.unicon.example>');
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

test('email branding is strictly Unicon and security times are readable UTC in both bodies', () => {
  const timestamp = '2035-01-01T12:00:00.000Z';
  const human = 'January 1, 2035, at 12:00 PM (UTC)';
  assert.equal(formatSecurityTime(timestamp), human);
  assert.equal(
    formatSecurityTime('2035-01-01T00:00:00.000Z'),
    'January 1, 2035, at 12:00 AM (UTC)',
  );
  assert.equal(
    formatSecurityTime('2035-12-31T23:59:00.000Z'),
    'December 31, 2035, at 11:59 PM (UTC)',
  );
  for (const input of [
    { kind: 'otp', code: '001234', lifetimeSeconds: 600 },
    ...['newSignIn', 'sessionCompromise'].map((kind) => ({
      kind,
      occurredAt: timestamp,
      browser: 'Browser',
      os: 'OS',
    })),
  ]) {
    const output = renderEmail(input, logo);
    assert.doesNotMatch(JSON.stringify(output), /UniCon/);
    assert.match(output.html, /alt="Unicon"/);
    assert.match(output.text, /© Unicon/);
    if (input.kind !== 'otp') {
      assert.ok(output.html.includes(human));
      assert.ok(output.text.includes(human));
      assert.ok(!output.html.includes(timestamp));
      assert.ok(!output.text.includes(timestamp));
    }
  }
  assert.throws(() =>
    renderEmail({ kind: 'otp', code: '123456', lifetimeSeconds: 600 }, logo, 'unicon-email-v1'),
  );
});

test('OTP validity copy follows the original lifetime and V1 policy still fixes it to ten minutes', () => {
  const { authenticationPoliciesSchema } = require('../dist/config/authentication-policies');
  const lifetime = authenticationPoliciesSchema.parse({}).otp.lifetimeSeconds;
  assert.equal(lifetime, 600);
  assert.equal(
    otpValidityCopy(lifetime),
    'This code is valid for 10 minutes from your initial request.',
  );
  assert.throws(() => authenticationPoliciesSchema.parse({ otp: { lifetimeSeconds: 300 } }));
  // Renderer is future-safe; this is not approval to change the V1 authentication policy.
  assert.equal(otpValidityCopy(300), 'This code is valid for 5 minutes from your initial request.');
  assert.equal(otpValidityCopy(60), 'This code is valid for 1 minute from your initial request.');
  for (const value of [0, -1, NaN, Infinity, 1.5, 86401])
    assert.throws(() => otpValidityCopy(value));
});

test('desktop tracking is progressive enhancement and inline mobile fallback preserves contiguous digits', () => {
  const html = renderEmail({ kind: 'otp', code: '001234', lifetimeSeconds: 600 }, logo).html;
  assert.match(
    html,
    /@media screen and \(min-width:480px\)\{\.otp-code\{letter-spacing:20px!important;/,
  );
  assert.match(html, /class="otp-code" style="[^"]*letter-spacing:8px/);
  assert.match(html, />001234<\/div>/);
  assert.doesNotMatch(html, /0 0 1 2 3 4/);
});

test('Fake capture has message/byte limits, deduplication at capacity, no eviction and explicit reset', async () => {
  for (const options of [{ maxMessages: 0 }, { maxMessages: Infinity }, { maxTotalBytes: 0 }])
    assert.throws(() => createFakeEmailAdapter('test', options));
  const fake = createFakeEmailAdapter('test', { maxMessages: 1 });
  const admit = async () => true;
  assert.equal((await fake.adapter.send(message(), id, admit)).status, 'accepted');
  assert.equal((await fake.adapter.send(message(), 'another', admit)).status, 'failed');
  assert.equal((await fake.adapter.send(message(), id, admit)).status, 'accepted');
  assert.equal(fake.messages.size, 1);
  assert.equal(
    (await fake.adapter.send({ ...message(), ignored: { synthetic: true } }, id, admit)).status,
    'accepted',
  );
  assert.equal(fake.messages.get(id).ignored, undefined);
  const snapshot = fake.messages;
  snapshot.clear();
  assert.equal(fake.messages.size, 1);
  fake.clear();
  assert.equal(fake.messages.size, 0);
  assert.equal((await fake.adapter.send(message(), 'another', admit)).status, 'accepted');
  const byteBound = createFakeEmailAdapter('test', {
    maxTotalBytes: Buffer.byteLength(JSON.stringify(message())) - 1,
  });
  let calls = 0;
  assert.equal(
    (
      await byteBound.adapter.send(message(), id, async () => {
        calls++;
        return true;
      })
    ).status,
    'failed',
  );
  assert.equal(calls, 0);
  assert.equal(byteBound.messages.size, 0);
});

test('Fake bounds include in-flight sends and share duplicate promises; rejected admission frees capacity', async () => {
  const fake = createFakeEmailAdapter('test', { maxMessages: 1 });
  let release,
    calls = 0;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const before = async () => {
    calls++;
    await gate;
    return true;
  };
  const first = fake.adapter.send(message(), id, before);
  const duplicate = fake.adapter.send(message(), id, before);
  assert.equal((await fake.adapter.send(message(), 'second', before)).status, 'failed');
  assert.throws(() => fake.clear());
  release();
  assert.deepEqual(await first, await duplicate);
  assert.equal(calls, 1);
  fake.clear();
  assert.equal(
    (
      await fake.adapter.send(message(), id, () => {
        throw new Error('synthetic');
      })
    ).status,
    'failed',
  );
  assert.equal((await fake.adapter.send(message(), id, async () => false)).status, 'failed');
  assert.equal((await fake.adapter.send(message(), id, async () => true)).status, 'accepted');
});

test('preview export uses a local PNG, real iframe viewports and clearly labelled image-disabled fallbacks', () => {
  const { spawnSync } = require('node:child_process');
  const { readFileSync, rmSync } = require('node:fs');
  const { resolve, join } = require('node:path');
  const { childEnvironment } = require('./support/docker.cjs');
  const root = resolve(__dirname, '..');
  const result = spawnSync(
    process.execPath,
    ['--require', resolve(__dirname, 'support/no-network.cjs'), 'scripts/preview-emails.cjs'],
    { cwd: root, env: childEnvironment(), encoding: 'utf8' },
  );
  assert.equal(result.status, 0, result.stderr);
  const match = result.stdout.trim().match(/^Synthetic email previews \(no messages sent\): (.+)$/);
  assert.ok(match);
  const directory = match[1];
  try {
    const index = readFileSync(join(directory, 'index.html'), 'utf8');
    assert.match(index, /Images intentionally disabled/);
    const png = readFileSync(join(directory, 'unicon-logo-v1.png'));
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    for (const kind of ['otp', 'newSignIn', 'sessionCompromise']) {
      const html = readFileSync(join(directory, `${kind}.html`), 'utf8');
      assert.match(html, /src="\.\/unicon-logo-v1.png"/);
      assert.doesNotMatch(html, /data:image|https:\/\/assets\.unicon\.example|UniCon/);
      for (const width of [320, 375, 600]) {
        const wrapper = readFileSync(join(directory, `${kind}-${width}.html`), 'utf8');
        assert.ok(wrapper.includes(`width:${width}px`));
        assert.ok(wrapper.includes(`src="./${kind}.html"`));
      }
      const disabled = readFileSync(join(directory, `${kind}-images-disabled.html`), 'utf8');
      assert.match(disabled, /<span>Unicon<\/span>/);
      assert.doesNotMatch(disabled, /<img /);
    }
  } finally {
    rmSync(directory, { recursive: true });
  }
});
