import { AppError, busyError } from "./errors.ts";
import { statusMessage } from "./web/errorPage.ts";

export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

/** Postgres errors that mean "couldn't talk to the database" rather than a bug in a query. */
export function isDatabaseUnavailable(e: unknown): boolean {
  const err = e as { code?: string; errno?: string; message?: string } | null;
  if (!err || typeof err !== "object") return false;
  const msg = String(err.message || "");
  return (
    /^ERR_POSTGRES_(CONNECTION|CONNECTION_CLOSED|CONNECTION_TIMEOUT|IDLE_TIMEOUT|LIFETIME_TIMEOUT|TLS)/.test(String(err.code || "")) ||
    String(err.errno || "").startsWith("08") || // connection exceptions
    String(err.errno || "") === "53300" || // too many connections
    /connection closed|max clients reached|too many connections|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EMAXCONN/i.test(msg)
  );
}

/** A change that waited too long for another one to the same school, or a query stopped for taking too long. */
export const isDatabaseBusy = (e: unknown) => ["55P03", "57014"].includes(String((e as { errno?: string } | null)?.errno));

/** Text Postgres can't store: a NUL character. */
const isUnstorableText = (e: unknown) => ["22021", "22P05"].includes(String((e as { errno?: string } | null)?.errno));

/** JSON error for programs (API, MCP, OAuth). Pages use the HTML versions in web/errorPage.ts. */
export function errorResponse(e: unknown): Response {
  if (isDatabaseBusy(e)) {
    console.error("Database busy:", e);
    return errorResponse(busyError());
  }
  if (e instanceof AppError) {
    return json({ error: { code: e.code, message: e.message, ...(e.details ? { details: e.details } : {}) } }, e.status, e.status === 503 ? { "retry-after": "2" } : e.status === 429 ? { "retry-after": "60" } : {});
  }
  if (isUnstorableText(e)) return errorResponse(new AppError(400, "invalid_text", "The text has a character that can't be saved."));
  if (isDatabaseUnavailable(e)) {
    console.error("Database unavailable:", e);
    return json({ error: { code: "database_unavailable", message: "The database couldn't be reached. Nothing was changed; try again in a moment." } }, 503, { "retry-after": "5" });
  }
  console.error(e);
  return json({ error: { code: "internal", message: statusMessage(500) } }, 500);
}

export function redirect(location: string, headers: Record<string, string> = {}, status = 302): Response {
  return new Response(null, { status, headers: { location, "cache-control": "no-store", ...headers } });
}

/** null when it isn't valid percent-encoding. */
function decode(text: string): string | null {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

export function parseCookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.get("cookie") || "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    // Other sites on the same domain can set cookies here, so one we can't read is left out.
    const value = decode(part.slice(i + 1).trim());
    if (k && value !== null) out[k] = value;
  }
  return out;
}

export function cookie(name: string, value: string, opts: { maxAge?: number; secure: boolean; path?: string }): string {
  return [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${opts.path ?? "/"}`,
    "HttpOnly",
    "SameSite=Lax",
    opts.secure ? "Secure" : "",
    opts.maxAge !== undefined ? `Max-Age=${opts.maxAge}` : "",
  ]
    .filter(Boolean)
    .join("; ");
}

const MAX_BODY = 1_000_000;

export async function readJson<T = Record<string, unknown>>(req: Request): Promise<T> {
  const len = Number(req.headers.get("content-length") || 0);
  if (len > MAX_BODY) throw new AppError(413, "body_too_large", "Request body is larger than 1 MB.");
  const text = await req.text();
  if (text.length > MAX_BODY) throw new AppError(413, "body_too_large", "Request body is larger than 1 MB.");
  if (!text.trim()) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new AppError(400, "invalid_json", "Request body is not valid JSON.");
  }
}

/** Scripts come only from this site. Styles may be inline: the error page carries its own. */
export const contentSecurityPolicy = (formAction = "'self'") =>
  [
    "default-src 'none'",
    "script-src 'self'",
    "connect-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com",
    "img-src 'self' data: https://*.googleusercontent.com",
    `form-action ${formAction}`,
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join("; ");

/** Adds the headers every answer carries. A page that needs its own policy keeps it. */
export function secureHeaders(response: Response, isHttps: boolean): Response {
  const { headers } = response;
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-frame-options", "DENY");
  headers.set("referrer-policy", "same-origin");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  if (isHttps) headers.set("strict-transport-security", "max-age=63072000");
  if (headers.get("content-type")?.startsWith("text/html") && !headers.has("content-security-policy")) headers.set("content-security-policy", contentSecurityPolicy());
  return response;
}

export type Handler<C> = (req: Request, params: Record<string, string>, ctx: C) => Promise<Response> | Response;

interface Route<C> {
  method: string;
  pattern: string;
  re: RegExp;
  keys: string[];
  handler: Handler<C>;
}

/** Tiny path router: "/api/forms/:id" style patterns. */
export class Router<C> {
  private routes: Route<C>[] = [];

  on(method: string, pattern: string, handler: Handler<C>): this {
    const keys: string[] = [];
    const re = new RegExp(
      "^" +
        pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\/:(\w+)/g, (_, k: string) => {
          keys.push(k);
          return "/([^/]+)";
        }) +
        "/?$",
    );
    this.routes.push({ method, pattern, re, keys, handler });
    return this;
  }

  match(method: string, path: string): { pattern: string; handler: Handler<C>; params: Record<string, string> } | { allowed: string[] } | null {
    const allowed: string[] = [];
    for (const r of this.routes) {
      const m = r.re.exec(path);
      if (!m) continue;
      if (r.method !== method && !(method === "HEAD" && r.method === "GET")) {
        allowed.push(r.method);
        continue;
      }
      const params: Record<string, string> = {};
      for (const [i, key] of r.keys.entries()) {
        const value = decode(m[i + 1]!);
        if (value === null) return null;
        params[key] = value;
      }
      return { pattern: r.pattern, handler: r.handler, params };
    }
    return allowed.length ? { allowed } : null;
  }
}
