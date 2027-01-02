export const GOOGLE_SCOPES = [
  "openid",
  "email",
  "profile",
  // Create and read Google Forms (what the executor script does as the user).
  "https://www.googleapis.com/auth/forms",
  // Apps Script API: create/update script projects and deployments in the user's Drive.
  "https://www.googleapis.com/auth/script.projects",
  "https://www.googleapis.com/auth/script.deployments",
] as const;

/** Scopes without which the app cannot run Apps Script for the user. */
export const REQUIRED_SCOPES = ["https://www.googleapis.com/auth/forms"];

export interface Config {
  port: number;
  baseUrl: string;
  googleClientId: string;
  googleClientSecret: string;
  sessionSecret: string;
  /** Script ID (or deployment ID) of the API-executable executor script. */
  executorScriptId: string;
  /** postgres:// URL, e.g. the Supabase pooler connection string. */
  databaseUrl: string;
  /** Max Postgres connections per instance (serverless: keep small). */
  dbPoolMax: number;
  /** Requests one instance works on at a time. More are turned away at once, so that the rest stay quick. */
  maxRequests: number;
  /** One line per request with its route, status and time. */
  logRequests: boolean;
  /** The Claude connector: its OAuth and MCP endpoints. Off unless asked for, and then they don't exist. */
  connector: boolean;
  /** API tokens, for programs that call the API. Off unless asked for, and then none are accepted. */
  apiTokens: boolean;
  corsOrigins: string[];
  allowedEmails: string[];
  sessionDays: number;
  google: {
    authUrl: string;
    tokenUrl: string;
    userinfoUrl: string;
    revokeUrl: string;
    scriptApiBase: string;
  };
}

function list(v: string | undefined): string[] {
  return (v || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const port = Number(env.PORT || 3000);
  // On Vercel, default to the project's production domain.
  const vercelHost = env.VERCEL_PROJECT_PRODUCTION_URL;
  const baseUrl = (env.BASE_URL || (vercelHost ? `https://${vercelHost}` : `http://localhost:${port}`)).replace(/\/$/, "");
  const cfg: Config = {
    port,
    baseUrl,
    googleClientId: env.GOOGLE_CLIENT_ID || "",
    googleClientSecret: env.GOOGLE_CLIENT_SECRET || "",
    sessionSecret: env.SESSION_SECRET || "",
    executorScriptId: env.APPS_SCRIPT_EXECUTOR_ID || "",
    databaseUrl: env.DATABASE_URL || "",
    dbPoolMax: Math.max(1, Number(env.DB_POOL_MAX || 3)),
    maxRequests: Math.max(1, Number(env.MAX_REQUESTS || 20)),
    logRequests: env.LOG_REQUESTS ? env.LOG_REQUESTS === "true" : !!env.VERCEL,
    connector: env.CONNECTOR_ENABLED === "true",
    apiTokens: env.API_TOKENS_ENABLED === "true",
    corsOrigins: list(env.CORS_ORIGINS),
    allowedEmails: list(env.ALLOWED_EMAILS).map((e) => e.toLowerCase()),
    sessionDays: Number(env.SESSION_DAYS || 30),
    google: {
      authUrl: env.GOOGLE_AUTH_URL || "https://accounts.google.com/o/oauth2/v2/auth",
      tokenUrl: env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token",
      userinfoUrl: env.GOOGLE_USERINFO_URL || "https://openidconnect.googleapis.com/v1/userinfo",
      revokeUrl: env.GOOGLE_REVOKE_URL || "https://oauth2.googleapis.com/revoke",
      scriptApiBase: (env.GOOGLE_SCRIPT_API_BASE || "https://script.googleapis.com").replace(/\/$/, ""),
    },
  };
  const missing: string[] = [];
  if (!cfg.googleClientId) missing.push("GOOGLE_CLIENT_ID");
  if (!cfg.googleClientSecret) missing.push("GOOGLE_CLIENT_SECRET");
  if (!cfg.databaseUrl) missing.push("DATABASE_URL");
  if (cfg.sessionSecret.length < 32) missing.push("SESSION_SECRET (at least 32 characters)");
  if (missing.length) throw new Error("Missing configuration: " + missing.join(", ") + ". See .env.example.");
  return cfg;
}
