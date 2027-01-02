import assert from 'node:assert/strict';
import test from 'node:test';
import {ORIGIN, isPaperless, validSession, signIn} from '../api.ts';
import {page} from '../pages.ts';

const token = 'fbm_' + 'a'.repeat(43);
const config = {clientId: 'test.apps.googleusercontent.com', scopes: ['openid', 'email']};

test('login passes an action, never a server address', () => {
  const {html} = page('login');
  assert.doesNotMatch(html, /<input|localStorage.getItem\(['"]site/);
  assert.match(html, /postMessage\('sign-in'\)/);
  assert.match(html, /postMessage\('preview:'\)/);
  assert.match(html, /<body class="welcome in-app">/);
  assert.doesNotMatch(html, /"\/assets\//);
});

test('navigation and saved sessions are restricted to the production origin', () => {
  assert.equal(ORIGIN, 'https://paperless.abhiabhi.xyz');
  const session = {origin: ORIGIN, token, expiresAt: Date.now() + 60000};
  assert.ok(validSession(session));
  assert.ok(isPaperless(ORIGIN + '/school'));
  assert.ok(!isPaperless(ORIGIN + '/auth/google'));
  for (const origin of [
    'http://paperless.abhiabhi.xyz',
    'https://other.example',
    ORIGIN + '.example',
    ORIGIN + ':8080',
    ORIGIN + '@other.example',
  ]) {
    assert.ok(!isPaperless(origin + '/school'));
    assert.ok(!validSession({...session, origin}));
  }
  assert.ok(!validSession({...session, expiresAt: 0}));
  assert.ok(!validSession({...session, expiresAt: Date.now() + 91 * 86400000}));
  assert.ok(!validSession({...session, token: 'fbk_test'}));
});

test('only the fixed endpoints receive mobile sign-in requests', async (t) => {
  const send = t.mock.method(globalThis, 'fetch', async () => Response.json({token, expiresIn: 30 * 86400}));
  send.mock.mockImplementationOnce(async () => Response.json(config));
  const authorize = t.mock.fn(async () => 'single-use-code');
  const result = await signIn(authorize);
  assert.deepEqual(authorize.mock.calls[0].arguments, [config.clientId, config.scopes, false]);
  assert.deepEqual(
    send.mock.calls.map((call) => call.arguments[0]),
    [ORIGIN + '/auth/mobile/config', ORIGIN + '/auth/mobile/google']
  );
  assert.equal(send.mock.calls[1].arguments[1].body, '{"code":"single-use-code"}');
  assert.ok(validSession(result));
});

test('consent is asked for again only when the server needs it', async (t) => {
  const answers = [config, {error: {code: 'consent_required'}}, {token, expiresIn: 60}];
  t.mock.method(globalThis, 'fetch', async () => {
    const body = answers.shift();
    return Response.json(body, {status: body.error ? 409 : 200});
  });
  const authorize = t.mock.fn(async () => 'code');
  assert.ok(validSession(await signIn(authorize)));
  assert.deepEqual(authorize.mock.calls.map((call) => call.arguments[2]), [false, true]);
});

test('refuse redirects, unexpected scopes and unbounded sessions', async (t) => {
  const redirect = () => Response.redirect('https://other.example', 307);
  const send = t.mock.method(globalThis, 'fetch', async () => Response.json({token}));
  const authorize = t.mock.fn(async () => 'code');
  send.mock.mockImplementationOnce(redirect);
  await assert.rejects(signIn(authorize), /unavailable/);
  send.mock.mockImplementationOnce(async () => Response.json({...config, scopes: ['other']}));
  await assert.rejects(signIn(authorize), /configuration/);
  assert.equal(authorize.mock.callCount(), 0);
  send.mock.mockImplementationOnce(async () => Response.json(config));
  await assert.rejects(signIn(authorize), /lifetime/);
  send.mock.mockImplementation(async () => redirect());
  send.mock.mockImplementationOnce(async () => Response.json(config));
  await assert.rejects(signIn(authorize), /redirect/);
});
