/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Tests confirmed event publication before issuance failures, with no caller callbacks or recovery capability.
 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  createCredentialCommit,
  createSecurityEventIntent,
} = require('../dist/modules/sessions/credential-commit');
const { parseAuthenticationSettings } = require('../dist/config/authentication');
const { authenticationEnvironment } = require('./support/authentication-config.cjs');
const { ApplicationError } = require('../dist/shared/errors');
const settings = parseAuthenticationSettings(
  authenticationEnvironment(),
  'test',
  'synthetic-jwt-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
);
const sid = '111111111111111111111111',
  eid = '222222222222222222222222';
const code = (name) => (error) => error.errorCode === name;
function fixture(mode = 'success') {
  const intent = createSecurityEventIntent();
  let elapsed = 0,
    callbacks = 0,
    reads = 0;
  const keys = { ...settings.refreshKeys };
  let clockCalls = 0;
  const gate = createCredentialCommit({
    connection: {
      db: {
        collection: () => ({
          findOne: async () => {
            reads++;
            assert.equal(intent.eventId, mode === 'registration' ? undefined : eid);
            if (mode === 'majority') throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
            if (mode === 'bound') elapsed = 30001;
            return { _id: sid };
          },
        }),
      },
    },
    environment: 'test',
    keys,
    audience: 'test:web',
    testMonotonicClock: () => (mode === 'signingBound' && ++clockCalls >= 3 ? 30001 : elapsed),
    transactions: {
      withTransaction: async (work) => {
        callbacks++;
        const result = await work({});
        assert.equal(intent.eventId, undefined);
        if (mode === 'rollback' || mode === 'unresolved')
          throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
        if (mode === 'key') keys.activeKeyId = 'unavailable';
        return result;
      },
    },
  });
  return { intent, gate, counts: () => ({ callbacks, reads }) };
}
test('only confirmed winning safe event ID is synchronously visible before majority proof and bound failure', async () => {
  for (const mode of [
    'success',
    'majority',
    'bound',
    'signingBound',
    'key',
    'rollback',
    'unresolved',
  ]) {
    const f = fixture(mode);
    const run = f.gate.run(
      async (_, prepare) => ({
        value: 'winner',
        pending: prepare(sid, 1, 0),
        securityEventId: eid,
      }),
      f.intent,
    );
    if (mode === 'success') {
      const result = await run;
      assert.equal(typeof result.refreshToken, 'string');
      assert.deepEqual(Object.keys(f.intent), ['eventId']);
      assert.equal(Object.isFrozen(f.intent), true);
    } else await assert.rejects(run, code('AUTHENTICATION_UNAVAILABLE'));
    assert.equal(f.intent.eventId, ['rollback', 'unresolved'].includes(mode) ? undefined : eid);
    await assert.rejects(
      f.gate.run(async () => ({ value: 'never' }), f.intent),
      code('INTERNAL_ERROR'),
    );
    assert.equal(f.counts().callbacks, 1);
  }
});
test('forged observers including async callbacks and getters are never invoked', async () => {
  let called = 0;
  for (const forged of [
    async () => {
      called++;
    },
    {
      get eventId() {
        called++;
        return eid;
      },
    },
    { eventId: undefined },
  ]) {
    const f = fixture();
    await assert.rejects(
      f.gate.run(async () => {
        called++;
        return { value: 'never' };
      }, forged),
      code('INTERNAL_ERROR'),
    );
    assert.equal(f.counts().callbacks, 0);
  }
  assert.equal(called, 0);
});
test('absent or invalid event does not create an intent and cannot commit invalid metadata', async () => {
  for (const kind of ['rejection', 'registration', 'invalid', 'noCandidate']) {
    const f = fixture(kind === 'registration' ? 'registration' : 'success');
    const operation = f.gate.run(
      async (_, prepare) => ({
        value: kind,
        pending: ['registration', 'invalid'].includes(kind) ? prepare(sid, 1, 0) : undefined,
        securityEventId: kind === 'invalid' ? 'invalid' : kind === 'noCandidate' ? eid : undefined,
      }),
      f.intent,
    );
    if (kind === 'registration') {
      assert.equal(typeof (await operation).refreshToken, 'string');
    } else if (kind === 'rejection') assert.equal((await operation).refreshToken, undefined);
    else await assert.rejects(operation, code('INTERNAL_ERROR'));
    assert.equal(f.intent.eventId, undefined);
  }
});
