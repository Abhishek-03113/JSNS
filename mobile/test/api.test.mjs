import assert from 'node:assert/strict';
import test from 'node:test';
import {server, signIn} from '../api.ts';

const origin = 'https://school.example';

test('sign-in restricts token destinations to HTTPS origins', () => {
  assert.equal(server(' School.example/ '), origin);
  for (const address of [
    'http://school.example',
    'example.org@other.org',
    'example.org/redirect',
    'example.org?redirect',
    'example.org#x',
    '',
  ]) {
    assert.throws(() => server(address));
  }
});

test('Google server code is exchanged once with a bounded session lifetime', async (t) => {
  const clientId = 'test.apps.googleusercontent.com';
  const scopes = ['openid', 'email'];
  const send = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({token: 'fbm_test', expiresIn: 3600})
  );
  send.mock.mockImplementationOnce(async () => Response.json({clientId, scopes}));
  const authorize = t.mock.fn(async () => 'single-use-code');
  const start = Date.now();
  const result = await signIn(origin, authorize);
  assert.deepEqual(authorize.mock.calls[0].arguments, [clientId, scopes]);
  assert.equal(send.mock.calls[1].arguments[0], origin + '/auth/mobile/google');
  assert.equal(send.mock.calls[1].arguments[1].body, '{"code":"single-use-code"}');
  assert.equal(result.origin, origin);
  assert.ok(result.expiresAt >= start + 3600000 && result.expiresAt <= Date.now() + 3600000);
  assert.equal(send.mock.callCount(), 2);
});

test('unexpected scopes and unbounded sessions fail closed', async (t) => {
  const config = {clientId: 'test.apps.googleusercontent.com', scopes: ['openid']};
  const send = t.mock.method(globalThis, 'fetch', async () => Response.json({token: 'fbm_test'}));
  send.mock.mockImplementationOnce(async () => Response.json({...config, scopes: ['other']}));
  const authorize = t.mock.fn(async () => 'code');
  await assert.rejects(signIn(origin, authorize), /configuration/);
  assert.equal(authorize.mock.callCount(), 0);
  send.mock.mockImplementationOnce(async () => Response.json(config));
  await assert.rejects(signIn(origin, authorize), /lifetime/);
});
