export type Session = {origin: string; token: string; expiresAt: number};
export function server(input: string) {
  const address = input.trim().replace(/\/$/, '');
  const origin = address.includes('://') ? address : 'https://' + address;
  // RN's URL implementation varies by runtime. Accept only a bare HTTPS authority.
  if (!/^https:\/\/[a-z0-9]+(?:[.-][a-z0-9-]+)*(?::[0-9]{1,5})?$/i.test(origin)) {
    throw new Error('Enter the HTTPS site address without a page path.');
  }
  return origin.toLowerCase();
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
  if (!/^fbm_[a-zA-Z0-9_-]+$/.test(data.token)) throw new Error('Invalid mobile session.');
  if (!Number.isInteger(data.expiresIn) || data.expiresIn <= 0 || data.expiresIn > 3600)
    throw new Error('Invalid session lifetime.');
  return {origin, token: data.token, expiresAt: start + data.expiresIn * 1000};
}
