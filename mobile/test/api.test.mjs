import assert from 'node:assert/strict';
import test from 'node:test';
import {client, server, signIn} from '../api.ts';

const session = {origin: 'https://school.example', token: 'fbm_test', expiresAt: Date.now() + 3600000};

test('pairing restricts token destinations to HTTPS origins', () => {
  assert.equal(server(' School.example/ '), session.origin);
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
  assert.throws(() => client({...session, token: 'fbk_longlived'}, () => {}));
});

test('school writes send bearer credentials without cookies and handle 204', async (t) => {
  const send = t.mock.method(globalThis, 'fetch', async () => new Response(null, {status: 204}));
  const api = client(session, () => assert.fail('not expired'));
  await assert.rejects(api('https://other.example/api/me'));
  assert.equal(await api('/api/schools/1', 'PUT', {name: 'Test'}), undefined);
  assert.equal(send.mock.callCount(), 1);
  const [url, options] = send.mock.calls[0].arguments;
  assert.equal(url, session.origin + '/api/schools/1');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.headers.Authorization, 'Bearer fbm_test');
  assert.equal(options.body, '{"name":"Test"}');
});

test('distinguish validation errors from token revocation', async (t) => {
  const expired = t.mock.fn();
  const api = client(session, expired);
  const send = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({error: {message: 'Invalid date'}}, {status: 422})
  );
  await assert.rejects(api('/api/schools'), /Invalid date/);
  assert.equal(expired.mock.callCount(), 0);
  send.mock.mockImplementation(async () => new Response(null, {status: 401}));
  await assert.rejects(api('/api/me'), /revoked/);
  assert.equal(expired.mock.callCount(), 1);
});

test('Google server code is exchanged once and an expired session is never sent', async (t) => {
  const clientId = 'test.apps.googleusercontent.com';
  const scopes = ['openid', 'email'];
  const send = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({token: 'fbm_test', expiresIn: 3600})
  );
  send.mock.mockImplementationOnce(async () => Response.json({clientId, scopes}));
  const authorize = t.mock.fn(async () => 'single-use-code');
  const result = await signIn(session.origin, authorize);
  assert.deepEqual(authorize.mock.calls[0].arguments, [clientId, scopes]);
  assert.equal(send.mock.calls[1].arguments[0], session.origin + '/auth/mobile/google');
  assert.equal(send.mock.calls[1].arguments[1].body, '{"code":"single-use-code"}');
  const expired = t.mock.fn();
  await assert.rejects(client({...result, expiresAt: 0}, expired)('/api/me'), /expired/);
  assert.equal(expired.mock.callCount(), 1);
  assert.equal(send.mock.callCount(), 2);
});

test('unexpected scopes and unbounded sessions fail closed', async (t) => {
  const config = {clientId: 'test.apps.googleusercontent.com', scopes: ['openid']};
  const send = t.mock.method(globalThis, 'fetch', async () => Response.json({token: 'fbm_test'}));
  send.mock.mockImplementationOnce(async () => Response.json({...config, scopes: ['other']}));
  const authorize = t.mock.fn(async () => 'code');
  await assert.rejects(signIn(session.origin, authorize), /configuration/);
  assert.equal(authorize.mock.callCount(), 0);
  send.mock.mockImplementationOnce(async () => Response.json(config));
  await assert.rejects(signIn(session.origin, authorize), /lifetime/);
});
