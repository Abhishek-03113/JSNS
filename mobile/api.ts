export type Api = <T = any>(path: string, method?: string, body?: unknown, binary?: boolean) => Promise<T>;
export type Session = {origin: string; token: string; expiresAt: number};
export type Profile = {user: {email: string; name?: string}; via: string};

export function server(input: string) {
  const address = input.trim().replace(/\/$/, '');
  const origin = address.includes('://') ? address : 'https://' + address;
  // RN's URL implementation varies by runtime. Accept only a bare HTTPS authority.
  if (!/^https:\/\/[a-z0-9]+(?:[.-][a-z0-9-]+)*(?::[0-9]{1,5})?$/i.test(origin)) {
    throw new Error('Enter the HTTPS site address without a page path.');
  }
  return origin.toLowerCase();
}

export function client(session: Session, expired: () => void): Api {
  const origin = server(session.origin);
  if (!/^fbm_[\w-]+$/.test(session.token)) throw new Error('Invalid mobile session. Sign in again.');
  return async (path, method = 'GET', body, binary) => {
    if (Date.now() >= session.expiresAt) {
      expired();
      throw new Error('Session expired. Sign in again.');
    }
    if (!path.startsWith('/api/') && !(path === '/auth/mobile/logout' && method === 'POST'))
      throw new Error('Unexpected API path.');
    const response = await fetch(origin + path, {
      method,
      credentials: 'omit',
      headers: {
        Accept: binary ? '*/*' : 'application/json',
        Authorization: 'Bearer ' + session.token,
        ...(body === undefined ? {} : {'Content-Type': 'application/json'}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 401) {
      expired();
      throw new Error('Session expired or revoked. Sign in again.');
    }
    if (binary && response.ok) return response.arrayBuffer();
    const text = await response.text();
    let data;
    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {
      throw new Error('Check your site address. Paperless did not return JSON.');
    }
    if (!response.ok) throw new Error(data?.error?.message || 'Request failed (' + response.status + ').');
    return data;
  };
}

type Authorize = (clientId: string, scopes: string[]) => Promise<string>;

export async function signIn(address: string, authorize: Authorize): Promise<Session> {
  const origin = server(address);
  const config = await fetch(origin + '/auth/mobile/config', {credentials: 'omit'});
  if (!config.ok) throw new Error('Check the site address and that mobile sign-in is deployed.');
  const {clientId, scopes} = await config.json();
  const allowed = new Set([
    'openid',
    'email',
    'profile',
    'https://www.googleapis.com/auth/forms',
    'https://www.googleapis.com/auth/script.projects',
    'https://www.googleapis.com/auth/script.deployments',
  ]);
  if (
    typeof clientId !== 'string' ||
    !clientId.endsWith('.apps.googleusercontent.com') ||
    !Array.isArray(scopes) ||
    !scopes.every((s) => allowed.has(s))
  ) {
    throw new Error('Unexpected Google configuration for this site.');
  }
  const code = await authorize(clientId, scopes);
  const start = Date.now();
  const response = await fetch(origin + '/auth/mobile/google', {
    credentials: 'omit',
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({code}),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data?.error?.message || 'Sign-in failed. Try again.');
  if (!Number.isInteger(data.expiresIn) || data.expiresIn <= 0 || data.expiresIn > 3600)
    throw new Error('Invalid session lifetime.');
  return {origin, token: data.token, expiresAt: start + data.expiresIn * 1000};
}
