/** Where to go after signing in, when it is an address on this site. Used by the server and the sign-in page. */
export function ownPath(path: string | null | undefined): string | null {
  // Browsers read "\" as "/" and drop tabs and line breaks, so "/\evil.com" and "/<tab>/evil.com" lead to another site.
  if (!path || path.length > 4000 || /[\u0000-\u0020\u007f]/.test(path)) return null;
  return /^\/(?![/\\])/.test(path) ? path : null;
}
