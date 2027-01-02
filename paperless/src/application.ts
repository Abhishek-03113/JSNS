import { ASSETS } from "./assets.ts";
import type { Config } from "./config.ts";
import { GOOGLE_SCOPES } from "./config.ts";
import { pkceChallenge, randomToken, Sealer, sha256 } from "./crypto.ts";
import { Store, type ApiToken, type FormRecord, type FormStatus, type User } from "./db.ts";
import { answerProviderFromEnv, type AnswerProvider } from "./answers.ts";
import { AppError, busyError } from "./errors.ts";
import { AppsScriptClient } from "./google/appsScript.ts";
import { authorizeUrl, exchangeCode, exchangeMobileCode, fetchProfile, missingScopes, revoke, TokenService } from "./google/oauth.ts";
import { cookie, errorResponse, isDatabaseUnavailable, json, parseCookies, readJson, redirect, Router, secureHeaders } from "./http.ts";
import { PAGES, statusPage, wantsHtml } from "./web/errorPage.ts";
import { handleMcp } from "./mcp.ts";
import { registerOAuthRoutes, resourceMetadataUrl } from "./oauthServer.ts";
import { registerSchoolRoutes } from "./school/routes.ts";
import { FailureLimit } from "./failureLimit.ts";
import { ownPath } from "./returnTo.ts";
import { SchoolStore } from "./school/store.ts";
import { buildScript, questionCount, unansweredCount, validatePayload, type FormPayload } from "./mcq/script.ts";

const isHttps = (cfg: Config) => cfg.baseUrl.startsWith("https:");
/** Browsers let no other site, not even one on a neighbouring subdomain, set a cookie that starts with __Host-. It needs https. */
const hostCookie = (cfg: Config, name: string) => (isHttps(cfg) ? "__Host-" : "") + name;
const sessionCookie = (cfg: Config) => hostCookie(cfg, "fb_session");
const signInCookie = (cfg: Config) => hostCookie(cfg, "paperless_signin");
const SIGN_IN_SECONDS = 600;
/** Ties a sign-in to the browser it was started in, so nobody can be signed in to someone else's account by a link. */
const stateFor = (browser: string, nonce: string) => `${nonce}.${sha256(`${browser}:${nonce}`)}`;
const isStateOf = (browser: string | undefined, state: string) => !!browser && stateFor(browser, state.split(".")[0]!) === state;
const MOBILE_COOKIE = "__Host-paperless_mobile";
// A web session is 43 base64url characters and may start with the same prefix.
const isMobileSession = (token: string) => /^fbm_[A-Za-z0-9_-]{43}$/.test(token);
const MAX_SCRIPT = 400_000;

interface Auth {
  user: User;
  /** session: browser cookie; token: dashboard API token; oauth: connector access token (MCP only). */
  via: "session" | "mobile" | "token" | "oauth";
}

export interface Ctx {
  cfg: Config;
  store: Store;
  schools: SchoolStore;
  tokens: TokenService;
  script: AppsScriptClient;
  answers: AnswerProvider | null;
  auth: Auth | null;
  sessionToken: string | null;
}

export interface App {
  fetch: (req: Request) => Promise<Response>;
  store: Store;
  close: () => Promise<void>;
}

// Serialisation

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);
const responsesUrl = (formId: string) => `https://docs.google.com/forms/d/${formId}/edit#responses`;

export function formJson(f: FormRecord, full = false) {
  return {
    id: f.id,
    title: f.title,
    description: f.description,
    status: f.status,
    error: f.error,
    source: f.source,
    questionCount: f.question_count,
    unansweredCount: f.unanswered_count,
    formId: f.form_id,
    editUrl: f.edit_url,
    publishedUrl: f.published_url,
    /** The link to give students: the forms.gle short link when there is one. */
    studentUrl: f.short_url || f.published_url,
    shortUrl: f.short_url,
    responsesUrl: f.form_id ? responsesUrl(f.form_id) : null,
    responseCount: f.response_count,
    acceptingResponses: f.accepting_responses,
    statsUpdatedAt: iso(f.stats_updated_at),
    createdAt: iso(f.created_at),
    updatedAt: iso(f.updated_at),
    ...(full ? { payload: f.payload, script: f.script_source } : {}),
  };
}

const userJson = (u: User) => ({ id: u.id, email: u.email, name: u.name, picture: u.picture });

const tokenJson = (t: ApiToken) => ({ id: t.id, name: t.name, prefix: t.prefix, createdAt: iso(t.created_at), lastUsedAt: iso(t.last_used_at) });

/** Only keep https links from the script result. */
function safeUrl(u: unknown): string | null {
  return typeof u === "string" && /^https:\/\/[^\s]+$/.test(u) ? u : null;
}

// Request helpers

function requireAuth(ctx: Ctx, opts: { sessionOnly?: boolean } = {}): User {
  if (!ctx.auth) throw new AppError(401, "unauthenticated", ctx.cfg.apiTokens ? "Sign in with Google, or send an API token as `Authorization: Bearer fbk_...`." : "Sign in with Google.");
  if (ctx.auth.via === "oauth") throw new AppError(403, "wrong_endpoint", "Connector tokens only work on the MCP endpoint (/mcp).");
  if (opts.sessionOnly && ctx.auth.via !== "session") throw new AppError(403, "session_required", "This action needs a signed-in browser session.");
  return ctx.auth.user;
}

/**
 * POST /api/forms body: { payload, script?, source?, dryRun? }.
 * `payload` is the artifact's MCQ.buildPayload() output. `script` is the artifact's MCQ.buildScript()
 * text, stored for the dashboard; when it is missing the same script is rendered from the payload.
 */
export function readFormBody(body: Record<string, unknown>): { payload: FormPayload; script: string; warnings: string[] } {
  if (body.payload === undefined) throw new AppError(400, "missing_payload", 'Send { "payload": { title, items, ... } } as built by the quiz maker.');
  const v = validatePayload(body.payload);
  if (!v.ok) throw new AppError(422, "invalid_payload", "The form payload has problems.", { errors: v.errors });
  let script: string;
  if (body.script === undefined || body.script === null) script = buildScript(v.payload);
  else if (typeof body.script !== "string" || !body.script.trim()) throw new AppError(422, "invalid_script", "script must be a non-empty string.");
  else if (body.script.length > MAX_SCRIPT) throw new AppError(413, "body_too_large", `script is longer than ${MAX_SCRIPT} characters.`);
  else script = body.script;
  const warnings: string[] = [];
  const missing = unansweredCount(v.payload);
  if (missing) warnings.push(`${missing} question${missing === 1 ? " has" : "s have"} no correct answer and will score 0 for everyone.`);
  return { payload: v.payload, script, warnings };
}

/** Runs the executor's createMcqQuiz as the user and records the result either way. */
export async function runCreate(ctx: Ctx, user: User, rec: FormRecord): Promise<FormRecord> {
  try {
    const token = await ctx.tokens.accessToken(user);
    const r = await ctx.script.createForm(token, rec.payload);
    return await ctx.store.markFormCreated(rec.id, { form_id: r.formId, edit_url: r.editUrl, published_url: r.publishedUrl, short_url: safeUrl(r.shortUrl) });
  } catch (e) {
    const failed = await ctx.store.markFormFailed(rec.id, e instanceof AppError ? e.message : "Unexpected error while running the script.");
    if (e instanceof AppError) {
      e.details = { ...((e.details as object) ?? {}), form: formJson(failed) };
    }
    throw e;
  }
}

async function ownForm(ctx: Ctx, user: User, id: string): Promise<FormRecord> {
  const f = await ctx.store.getForm(user.id, id);
  if (!f) throw new AppError(404, "not_found", "No form with that id.");
  return f;
}

// Routes

function buildRouter(cfg: Config) {
  const r = new Router<Ctx>();
  /**
   * Pages are never cached (they depend on who is signed in). Assets requested with their content
   * hash (?v=…, added by the embed step) are immutable: cached for a year by browsers and the CDN.
   */
  const file = (name: string) => (req: Request) => {
    const asset = ASSETS[name]!;
    const v = new URL(req.url).searchParams.get("v");
    const cache = v && v === asset.hash ? "public, max-age=31536000, s-maxage=31536000, immutable" : "no-cache";
    return new Response(asset.body, { headers: { "content-type": asset.type, "cache-control": cache, etag: `"${asset.hash}"` } });
  };

  // Pages: the dashboard sits behind Google sign-in
  // Pages: "/" is sign-in when signed out and the builder when signed in.
  const signedIn = (ctx: Ctx) => ctx.auth?.via === "session" || ctx.auth?.via === "mobile";
  r.on("GET", "/", (_req, _p, ctx) => file(signedIn(ctx) ? "builder.html" : "login.html")(_req));
  for (const page of ["privacy", "terms", "delete-account"]) r.on("GET", "/" + page, file(page + ".html"));
  r.on("GET", "/login", (_req, _p, ctx) => (signedIn(ctx) ? redirect("/") : file("login.html")(_req)));
  r.on("GET", "/forms", (_req, _p, ctx) => (signedIn(ctx) ? file("forms.html")(_req) : redirect("/login?return_to=/forms")));
  r.on("GET", "/connectors", (_req, _p, ctx) => (ctx.auth?.via === "session" ? file("connectors.html")(_req) : redirect(ctx.auth?.via === "mobile" ? "/school/settings" : "/login?return_to=/connectors")));
  // The section after /school/ is read by the page's own script.
  for (const path of ["/school", "/school/:section"]) r.on("GET", path, (req, _p, ctx) => (signedIn(ctx) ? file("school.html")(req) : redirect("/login?return_to=" + encodeURIComponent(new URL(req.url).pathname))));
  for (const name of ["styles.css", "favicon.svg", "logo.svg", "login.js", "builder.js", "forms.js", "connectors.js", "school.js"]) r.on("GET", "/assets/" + name, file(name));
  r.on("GET", "/healthz", async (_req, _p, ctx) => {
    await ctx.store.sql`SELECT 1`;
    return json({ ok: true, executorConfigured: !!ctx.cfg.executorScriptId });
  });

  r.on("GET", "/auth/mobile/config", (_req, _p, ctx) => json({ clientId: ctx.cfg.googleClientId, scopes: GOOGLE_SCOPES }));
  const mobileFailures = new FailureLimit(20, 10 * 60_000);
  r.on("POST", "/auth/mobile/google", async (req, _p, ctx) => {
    // Set by Vercel, which replaces whatever the caller sent.
    const caller = req.headers.get("x-real-ip") ?? "unknown";
    mobileFailures.check(caller);
    const body = await readJson(req);
    if (typeof body?.code !== "string" || !body.code.trim()) throw new AppError(400, "invalid_code", "Google authorization code required.");
    const tokens = await exchangeMobileCode(ctx.cfg, body.code).catch((error) => {
      mobileFailures.add(caller);
      throw error;
    });
    const profile = await fetchProfile(ctx.cfg, tokens.access_token);
    if (profile.email_verified !== true) throw new AppError(403, "email_unverified", "Google could not verify your email.");
    if (ctx.cfg.allowedEmails.length && !ctx.cfg.allowedEmails.includes(profile.email.toLowerCase())) {
      await revoke(ctx.cfg, tokens.access_token);
      throw new AppError(403, "not_allowed", "This account does not have access.");
    }
    if (missingScopes(tokens.scope || "").length) throw new AppError(403, "scope_missing", "Please grant access to Google Forms.");
    const user = await ctx.store.upsertUser({ google_sub: profile.sub, email: profile.email, name: profile.name || "", picture: profile.picture || "" });
    await ctx.tokens.storeTokens(user.id, tokens);
    // Google gives a refresh token only with the first consent. If it is gone, the app asks for consent once more.
    if (!(await ctx.store.getUser(user.id))?.refresh_token_enc) throw new AppError(409, "consent_required", "Google needs your permission again.");
    return json(await ctx.store.createMobileSession(user.id, ctx.cfg.sessionDays));
  });
  r.on("POST", "/auth/mobile/logout", async (_req, _p, ctx) => {
    if (ctx.auth?.via !== "mobile" || !ctx.sessionToken) throw new AppError(401, "mobile_required", "Mobile session required.");
    await ctx.store.deleteSession(ctx.sessionToken);
    return new Response(null, { status: 204 });
  });

  // Google OAuth (authorization code + PKCE)
  r.on("GET", "/auth/google", async (req, _p, ctx) => {
    const url = new URL(req.url);
    // Kept when there is one, so that signing in from two tabs works.
    const browser = parseCookies(req)[signInCookie(ctx.cfg)] || randomToken(32);
    const state = stateFor(browser, randomToken(24));
    const verifier = randomToken(48);
    await ctx.store.putOAuthState(state, verifier, ownPath(url.searchParams.get("return_to")) ?? "/");
    return redirect(authorizeUrl(ctx.cfg, state, pkceChallenge(verifier), url.searchParams.get("login_hint") || undefined), {
      "set-cookie": cookie(signInCookie(ctx.cfg), browser, { secure: isHttps(ctx.cfg), maxAge: SIGN_IN_SECONDS }),
    });
  });

  r.on("GET", "/auth/google/callback", async (req, _p, ctx) => {
    const url = new URL(req.url);
    const fail = (code: string) => redirect("/login?error=" + encodeURIComponent(code));
    if (url.searchParams.get("error")) return fail(url.searchParams.get("error") === "access_denied" ? "access_denied" : "google_error");
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state") || "";
    if (!isStateOf(parseCookies(req)[signInCookie(ctx.cfg)], state)) return fail("state_mismatch");
    let st: { verifier: string; return_to: string } | null;
    try {
      st = await ctx.store.takeOAuthState(state);
    } catch (e) {
      console.error("Sign-in state lookup failed:", e);
      return fail(isDatabaseUnavailable(e) ? "database_unavailable" : "server_error");
    }
    if (!code || !st) return fail("state_mismatch");
    const tokens = await exchangeCode(ctx.cfg, code, st.verifier).catch(() => null);
    if (!tokens) return fail("token_exchange");
    const profile = await fetchProfile(ctx.cfg, tokens.access_token).catch(() => null);
    if (!profile) return fail("profile");
    if (profile.email_verified === false) return fail("email_unverified");
    if (ctx.cfg.allowedEmails.length && !ctx.cfg.allowedEmails.includes(profile.email.toLowerCase())) {
      await revoke(ctx.cfg, tokens.access_token);
      return fail("not_allowed");
    }
    try {
      const user = await ctx.store.upsertUser({ google_sub: profile.sub, email: profile.email, name: profile.name || "", picture: profile.picture || "" });
      await ctx.tokens.storeTokens(user.id, tokens);
      if (missingScopes(tokens.scope || "").length) return fail("scope_missing");
      const s = await ctx.store.createSession(user.id, ctx.cfg.sessionDays);
      return redirect(st.return_to, {
        "set-cookie": cookie(sessionCookie(ctx.cfg), s.token, { secure: isHttps(ctx.cfg), maxAge: ctx.cfg.sessionDays * 86400 }),
      });
    } catch (e) {
      console.error("Sign-in failed after Google returned:", e);
      return fail(isDatabaseUnavailable(e) ? "database_unavailable" : "server_error");
    }
  });

  r.on("POST", "/auth/logout", async (_req, _p, ctx) => {
    if (ctx.sessionToken) await ctx.store.deleteSession(ctx.sessionToken);
    return new Response(null, {
      status: 204,
      headers: { "set-cookie": cookie(ctx.auth?.via === "mobile" ? MOBILE_COOKIE : sessionCookie(ctx.cfg), "", { secure: isHttps(ctx.cfg), maxAge: 0 }) },
    });
  });

  // API
  r.on("GET", "/api/me", (_req, _p, ctx) => {
    const user = requireAuth(ctx);
    return json({
      user: userJson(user),
      via: ctx.auth!.via,
      google: {
        connected: !!user.refresh_token_enc,
        grantedScopes: user.scopes.split(/\s+/).filter(Boolean),
        missingScopes: missingScopes(user.scopes),
        requestedScopes: GOOGLE_SCOPES,
      },
      executorConfigured: !!ctx.cfg.executorScriptId,
      features: { answerSuggestions: !!ctx.answers, connector: ctx.cfg.connector, apiTokens: ctx.cfg.apiTokens },
    });
  });

  // Optional answer suggestions (see answers.ts); 501 until a provider is configured.
  r.on("POST", "/api/answers/suggest", async (req, _p, ctx) => {
    requireAuth(ctx);
    if (!ctx.answers) throw new AppError(501, "not_configured", "Answer suggestions aren't set up on this server");
    const body = await readJson<{ questions?: unknown }>(req);
    const qs = Array.isArray(body.questions) ? body.questions.slice(0, 200) : [];
    const clean = qs
      .map((q, i) => q as { index?: unknown; question?: unknown; options?: unknown; word?: unknown })
      .filter((q) => typeof q.question === "string" && Array.isArray(q.options) && q.options.every((o) => typeof o === "string"))
      .map((q, i) => ({ index: Number.isInteger(q.index) ? (q.index as number) : i, question: q.question as string, options: q.options as string[], word: typeof q.word === "string" ? q.word : undefined }));
    if (!clean.length) throw new AppError(422, "no_questions", "Send questions with their options");
    return json({ provider: ctx.answers.name, answers: await ctx.answers.suggest(clean) });
  });

  r.on("GET", "/api/forms", async (req, _p, ctx) => {
    const user = requireAuth(ctx);
    const q = new URL(req.url).searchParams;
    const status = q.get("status") as FormStatus | null;
    if (status && !["pending", "created", "failed"].includes(status)) throw new AppError(400, "invalid_status", "status must be pending, created or failed.");
    const { forms, total } = await ctx.store.listForms(user.id, {
      limit: Number(q.get("limit") || 50),
      offset: Number(q.get("offset") || 0),
      status: status || undefined,
    });
    return json({ forms: forms.map((f) => formJson(f)), total });
  });

  r.on("POST", "/api/forms", async (req, _p, ctx) => {
    const user = requireAuth(ctx);
    const body = await readJson(req);
    const { payload, script, warnings } = readFormBody(body);
    if (body.dryRun === true) return json({ dryRun: true, payload, script, warnings });
    const source =
      typeof body.source === "string" && /^[a-z0-9_-]{1,32}$/i.test(body.source) ? body.source : ctx.auth!.via === "token" ? "api" : "dashboard";
    const rec = await ctx.store.insertForm({
      user_id: user.id,
      title: payload.title,
      description: payload.description,
      question_count: questionCount(payload),
      unanswered_count: unansweredCount(payload),
      payload,
      script_source: script,
      source,
    });
    return json({ form: formJson(await runCreate(ctx, user, rec)), warnings }, 201);
  });

  r.on("POST", "/api/forms/stats", async (_req, _p, ctx) => {
    const user = requireAuth(ctx);
    const { forms } = await ctx.store.listForms(user.id, { status: "created", limit: 100 });
    const ids = forms.map((f) => f.form_id).filter((x): x is string => !!x);
    const stats = ids.length ? await ctx.script.formStats(await ctx.tokens.accessToken(user), ids) : [];
    const unavailable: string[] = [];
    for (const s of stats) {
      if (s.ok) await ctx.store.updateStats(user.id, s.formId, { responses: s.responses ?? 0, accepting: !!s.accepting });
      else unavailable.push(s.formId);
    }
    const after = await ctx.store.listForms(user.id);
    return json({ updated: stats.length - unavailable.length, unavailable, forms: after.forms.map((f) => formJson(f)), total: after.total });
  });

  r.on("GET", "/api/forms/:id", async (_req, p, ctx) => {
    const user = requireAuth(ctx);
    return json({ form: formJson(await ownForm(ctx, user, p.id!), true) });
  });

  r.on("GET", "/api/forms/:id/script", async (_req, p, ctx) => {
    const user = requireAuth(ctx);
    const f = await ownForm(ctx, user, p.id!);
    const name = f.title.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60) || "form";
    return new Response(f.script_source, {
      headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": `inline; filename="${name}.gs"` },
    });
  });

  r.on("POST", "/api/forms/:id/retry", async (_req, p, ctx) => {
    const user = requireAuth(ctx);
    const f = await ownForm(ctx, user, p.id!);
    if (f.status === "created") throw new AppError(409, "already_created", "This form was already created. Running again would make a second copy.");
    return json({ form: formJson(await runCreate(ctx, user, f)) });
  });

  r.on("DELETE", "/api/forms/:id", async (_req, p, ctx) => {
    const user = requireAuth(ctx);
    if (!(await ctx.store.deleteForm(user.id, p.id!))) throw new AppError(404, "not_found", "No form with that id.");
    return new Response(null, { status: 204 });
  });

  r.on("GET", "/api/executor/ping", async (_req, _p, ctx) => {
    const user = requireAuth(ctx);
    const result = await ctx.script.ping(await ctx.tokens.accessToken(user));
    return json({ executor: ctx.cfg.executorScriptId, result });
  });

  if (cfg.apiTokens) {
    // API tokens, managed from the signed-in dashboard only
    r.on("GET", "/api/tokens", async (_req, _p, ctx) => {
      const user = requireAuth(ctx, { sessionOnly: true });
      return json({ tokens: (await ctx.store.listApiTokens(user.id)).map(tokenJson) });
    });
    r.on("POST", "/api/tokens", async (req, _p, ctx) => {
      const user = requireAuth(ctx, { sessionOnly: true });
      const body = await readJson(req);
      const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 60) : "API token";
      const { token, record } = await ctx.store.createApiToken(user.id, name);
      return json({ token, record: tokenJson(record) }, 201);
    });
    r.on("DELETE", "/api/tokens/:id", async (_req, p, ctx) => {
      const user = requireAuth(ctx, { sessionOnly: true });
      if (!(await ctx.store.deleteApiToken(user.id, p.id!))) throw new AppError(404, "not_found", "No token with that id.");
      return new Response(null, { status: 204 });
    });
  }

  registerSchoolRoutes(r, requireAuth);

  if (cfg.connector) {
    // Apps connected through OAuth (e.g. the Claude connector), managed from the dashboard
    r.on("GET", "/api/connections", async (_req, _p, ctx) => {
      const user = requireAuth(ctx, { sessionOnly: true });
      const grants = await ctx.store.listGrants(user.id);
      return json({ connections: grants.map((g) => ({ id: g.id, name: g.client_name, connectedAt: iso(g.created_at), lastUsedAt: iso(g.last_used_at) })) });
    });
    r.on("DELETE", "/api/connections/:id", async (_req, p, ctx) => {
      const user = requireAuth(ctx, { sessionOnly: true });
      if (!(await ctx.store.deleteGrant(user.id, p.id!))) throw new AppError(404, "not_found", "No connection with that id.");
      return new Response(null, { status: 204 });
    });

    // OAuth authorization server + MCP endpoint for claude.ai connectors
    registerOAuthRoutes(r);
    r.on("POST", "/mcp", (req, _p, ctx) => {
      if (!ctx.auth || ctx.auth.via === "session") return mcpChallenge(ctx.cfg);
      return handleMcp(req, ctx, ctx.auth.user);
    });
  }

  return r;
}

/** The page a person sees when a browser request fails: wording by status family and code. */
function pageForError(e: unknown, req: Request): Response {
  if (e instanceof AppError) {
    if (e.status === 401) return redirect("/login?return_to=" + encodeURIComponent(new URL(req.url).pathname));
    if (e.status >= 500) console.error(e);
    // 4xx carry a specific reason worth showing; for 5xx the family wording is clearer than internals.
    return statusPage(e.status, e.status < 500 ? e.message : undefined);
  }
  if (isDatabaseUnavailable(e)) {
    console.error("Database unavailable:", e);
    return PAGES.databaseUnavailable();
  }
  const reference = randomToken(6);
  console.error(`Unhandled error (reference ${reference}):`, e);
  return PAGES.serverError(reference);
}

/** 401 that tells MCP clients where to start OAuth (RFC 9728). */
function mcpChallenge(cfg: Config, error = "invalid_token") {
  return json({ error: { code: "unauthenticated", message: "Connect with OAuth to use this MCP server." } }, 401, {
    "www-authenticate": `Bearer error="${error}", resource_metadata="${resourceMetadataUrl(cfg.baseUrl)}"`,
  });
}

/** Filled in while a request is handled, for its log line. */
interface Seen {
  route?: string;
}

/** Endpoints called by OAuth/MCP clients: bearer or client credentials only, never cookies. */
const isProtocolPath = (path: string) => path === "/mcp" || path.startsWith("/.well-known/") || ["/oauth/token", "/oauth/register", "/oauth/revoke"].includes(path);

export async function createApp(cfg: Config, deps: { store?: Store } = {}): Promise<App> {
  const store = deps.store ?? new Store(cfg.databaseUrl, { max: cfg.dbPoolMax });
  await store.migrate();
  const schools = new SchoolStore(store.sql);
  const tokens = new TokenService(cfg, store, new Sealer(cfg.sessionSecret));
  const script = new AppsScriptClient(cfg);
  const answers = answerProviderFromEnv(cfg);
  const router = buildRouter(cfg);
  const appOrigin = new URL(cfg.baseUrl).origin;
  const allowAnyOrigin = cfg.corsOrigins.includes("*");

  function corsHeaders(req: Request, path: string): Record<string, string> {
    const origin = req.headers.get("origin");
    if (origin && isProtocolPath(path))
      return {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": "authorization, content-type, mcp-protocol-version, mcp-session-id",
        "access-control-expose-headers": "www-authenticate, mcp-session-id",
        "access-control-max-age": "600",
      };
    if (!origin || !path.startsWith("/api/") || origin === appOrigin) return {};
    if (!allowAnyOrigin && !cfg.corsOrigins.includes(origin)) return {};
    // Cross-origin callers use bearer tokens; cookies are never allowed cross-origin.
    return {
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
      "access-control-allow-headers": "authorization, content-type",
      "access-control-max-age": "600",
      vary: "Origin",
    };
  }

  const answer = async (req: Request) => secureHeaders(await respond(req), isHttps(cfg));

  let working = 0;
  async function respond(req: Request): Promise<Response> {
    const path = new URL(req.url).pathname;
    // These come from memory.
    if (path.startsWith("/assets/")) return handle(req, {});
    const startedAt = performance.now();
    const seen: Seen = {};
    let response: Response;
    if (working >= cfg.maxRequests) {
      response = wantsHtml(req) ? pageForError(busyError(), req) : errorResponse(busyError());
      for (const [name, value] of Object.entries(corsHeaders(req, path))) response.headers.set(name, value);
    } else {
      working++;
      try {
        response = await handle(req, seen);
      } finally {
        working--;
      }
    }
    // The route's pattern, never the address: that can hold ids and email addresses.
    if (cfg.logRequests) console.log(JSON.stringify({ request: `${req.method} ${seen.route ?? "other"}`, status: response.status, ms: Math.round(performance.now() - startedAt), working }));
    return response;
  }

  async function handle(req: Request, seen: Seen): Promise<Response> {
    const path = new URL(req.url).pathname;
    const cors = corsHeaders(req, path);
    if (req.method === "OPTIONS") return new Response(null, { status: cors["access-control-allow-origin"] ? 204 : 403, headers: cors });
    const withCors = (res: Response) => {
      for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
      return res;
    };

    try {
      const m = router.match(req.method, path);
      if (!m) return wantsHtml(req) ? PAGES.notFound() : withCors(json({ error: { code: "not_found", message: "No such endpoint. Check the path against the API docs." } }, 404));
      if ("allowed" in m)
        return wantsHtml(req)
          ? PAGES.notFound()
          : withCors(json({ error: { code: "method_not_allowed", message: "Use " + m.allowed.join(", ") + "." } }, 405, { allow: m.allowed.join(", ") }));

      // An API token wins over the session cookie.
      let auth: Auth | null = null;
      let sessionToken: string | null = null;
      const authz = req.headers.get("authorization") || "";
      if (authz.startsWith("Bearer ")) {
        const bearer = authz.slice(7).trim();
        if (isMobileSession(bearer)) {
          if (path === "/mcp") return withCors(mcpChallenge(cfg));
          if (!path.startsWith("/api/") && path !== "/auth/mobile/logout") throw new AppError(403, "wrong_endpoint", "Mobile sessions are for the REST API.");
          const user = await store.userForSession(bearer);
          if (!user) throw new AppError(401, "invalid_token", "Mobile session expired. Sign in again.");
          sessionToken = bearer;
          auth = { user, via: "mobile" };
        } else {
          const oauth = bearer.startsWith("fbo_");
          const user = oauth ? await store.userForAccessToken(bearer) : cfg.apiTokens ? await store.userForApiToken(bearer) : null;
          if (!user) {
            if (path === "/mcp") return withCors(mcpChallenge(cfg));
            throw new AppError(401, "invalid_token", cfg.apiTokens ? "That API token is not valid. Create a new one on the dashboard." : "API tokens are switched off.");
          }
          auth = { user, via: oauth ? "oauth" : "token" };
        }
      } else if (isProtocolPath(path)) {
        // No cookies here: these are called by OAuth/MCP clients, not the browser session.
      } else {
        const cookies = parseCookies(req);
        // The native shell installs a host-only session cookie. It shares the web UI and
        // CSRF checks, but must never acquire browser-only or connector privileges.
        const mobile = isMobileSession(cookies[MOBILE_COOKIE] || "");
        sessionToken = mobile ? cookies[MOBILE_COOKIE]! : cookies[sessionCookie(cfg)] || null;
        if (!mobile && sessionToken && isMobileSession(sessionToken)) sessionToken = null;
        // Static files never need to know who is asking: skip the session lookup (a database trip).
        const needsUser = !path.startsWith("/assets/") && path !== "/healthz";
        // Reading a school may use a recent answer; everything else asks the database.
        const isSchoolRead = req.method === "GET" && /^\/api\/schools(\/|$)/.test(path);
        const user = sessionToken && needsUser ? await (isSchoolRead ? store.recentUserForSession(sessionToken) : store.userForSession(sessionToken)) : null;
        if (user) auth = { user, via: mobile ? "mobile" : "session" };
        // Cookie-authenticated writes must come from this site (CSRF guard).
        if (!["GET", "HEAD"].includes(req.method)) {
          const origin = req.headers.get("origin");
          const site = req.headers.get("sec-fetch-site");
          if ((origin && origin !== appOrigin) || (site && !["same-origin", "none"].includes(site))) {
            throw new AppError(403, "cross_site", "For your security, changes can only be made from this app's own pages.");
          }
        }
      }

      seen.route = m.pattern;
      return withCors(await m.handler(req, m.params, { cfg, store, schools, tokens, script, answers, auth, sessionToken }));
    } catch (e) {
      return wantsHtml(req) ? pageForError(e, req) : withCors(errorResponse(e));
    }
  }

  return { fetch: answer, store, close: () => store.close() };
}
