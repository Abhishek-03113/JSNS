/* Talking to the server. Reading is tried again when the connection drops; writing never is, so nothing is saved twice. */

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export type Method = "GET" | "POST" | "PUT" | "DELETE";
const RETRY_AFTER_MS = [500, 1500];
const READ_TIMEOUT_MS = 20_000;

export const isAborted = (error: unknown) => error instanceof DOMException && error.name === "AbortError";
/** The same request may work in a moment. */
export const isTemporary = (error: unknown) => error instanceof ApiError && [0, 429, 502, 503, 504].includes(error.status);

export async function api<T>(method: Method, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await once<T>(method, path, body, signal);
    } catch (error) {
      if (method !== "GET" || !isTemporary(error) || attempt >= RETRY_AFTER_MS.length) throw error;
      await pause(RETRY_AFTER_MS[attempt]!, signal);
    }
  }
}

async function once<T>(method: Method, path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const limits = [signal, method === "GET" ? AbortSignal.timeout(READ_TIMEOUT_MS) : undefined].filter((limit) => limit !== undefined);
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
      signal: limits.length ? AbortSignal.any(limits) : undefined,
    });
  } catch {
    signal?.throwIfAborted();
    throw new ApiError(0, "network", "");
  }
  if (response.status === 401) {
    // What was typed is kept on this device, so it is still there after signing in again.
    location.href = `/?return_to=${encodeURIComponent(location.pathname)}`;
    throw new ApiError(401, "unauthenticated", "");
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => ({}));
  signal?.throwIfAborted();
  if (!response.ok) throw new ApiError(response.status, data?.error?.code || "error", data?.error?.message || "", data?.error?.details);
  return data as T;
}

function pause(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => (clearTimeout(timer), reject(signal.reason)), { once: true });
  });
}
