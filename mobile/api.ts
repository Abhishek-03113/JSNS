export type Session = {origin: string; token: string; expiresAt: number};
export const ORIGIN = 'https://paperless.abhiabhi.xyz';

export function validSession(value: Session | null): value is Session {
  return (
    value?.origin === ORIGIN &&
    /^fbm_[A-Za-z0-9_-]{43}$/.test(value.token) &&
    Number.isSafeInteger(value.expiresAt) &&
    value.expiresAt > Date.now() &&
    value.expiresAt <= Date.now() + 3600000
  );
}

export function isPaperless(url: string) {
  return url.startsWith(ORIGIN + '/') && !url.startsWith(ORIGIN + '/auth/');
}

type Authorize = (clientId: string, scopes: string[]) => Promise<string>;

export async function signIn(authorize: Authorize): Promise<Session> {
  const config = await fetch(ORIGIN + '/auth/mobile/config', {credentials: 'omit'});
  if (!config.ok || config.redirected) throw new Error('Paperless mobile sign-in is unavailable.');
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
  const response = await fetch(ORIGIN + '/auth/mobile/google', {
    credentials: 'omit',
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({code}),
  });
  if (response.redirected || (response.status >= 300 && response.status < 400))
    throw new Error('Unexpected sign-in redirect.');
  const data = await response.json();
  if (!response.ok) throw new Error(data?.error?.message || 'Sign-in failed. Try again.');
  if (!Number.isInteger(data.expiresIn) || data.expiresIn <= 0 || data.expiresIn > 3600)
    throw new Error('Invalid session lifetime.');
  const session = {origin: ORIGIN, token: data.token, expiresAt: start + data.expiresIn * 1000};
  if (!validSession(session)) throw new Error('Invalid mobile session.');
  return session;
}
