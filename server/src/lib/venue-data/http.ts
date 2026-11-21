/**
 * Task 012 (D-164) — the REST transport for venue reads: JSON GET or POST
 * with an honest User-Agent (D-139 condition 1), a timeout, and backoff on
 * throttling (429, honouring `Retry-After`), server errors and network
 * failures. No cache: a venue read is a point-in-time observation, and a
 * cached value must never be served as current. A 4xx other than 429 is
 * not retried. Never an authenticated or trading endpoint.
 */

export interface HttpDeps {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  sleep: (ms: number) => Promise<void>;
  userAgent: string;
}

export interface RequestOptions {
  /** A JSON body makes the request a POST. */
  body?: unknown;
  /** Retries after the first attempt. */
  retries?: number;
  baseDelayMs?: number;
  timeoutMs?: number;
}

/** The longest backoff, whatever the attempt or the venue's Retry-After. */
export const MAX_BACKOFF_MS = 30_000;

class HttpStatusError extends Error {
  readonly status: number;
  constructor(status: number, url: string) {
    super(`venue responded ${String(status)} for ${url}`);
    this.status = status;
  }
}

const retryable = (e: unknown): boolean =>
  !(e instanceof HttpStatusError) || e.status === 429 || e.status >= 500;

/**
 * One JSON request with retries.
 * @param deps fetch, sleep and the User-Agent (injected; tests never touch the network)
 * @param url the full URL of a documented public endpoint
 * @param opts body, retries (default 3), base delay (default 500 ms), timeout (default 12 s)
 * @returns the parsed JSON body
 * @throws the last error once retries are spent, or at once on a non-retryable status
 */
export async function requestJson(
  deps: HttpDeps,
  url: string,
  opts: RequestOptions = {},
): Promise<unknown> {
  const retries = opts.retries ?? 3;
  const base = opts.baseDelayMs ?? 500;
  const headers: Record<string, string> = {
    "user-agent": deps.userAgent,
    accept: "application/json",
  };
  const init: RequestInit =
    opts.body === undefined
      ? { method: "GET", headers }
      : {
          method: "POST",
          headers: { ...headers, "content-type": "application/json" },
          body: JSON.stringify(opts.body),
        };
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    let wait = Math.min(base * 2 ** attempt, MAX_BACKOFF_MS);
    try {
      const res = await deps.fetch(url, {
        ...init,
        signal: AbortSignal.timeout(opts.timeoutMs ?? 12_000),
      });
      if (res.ok) return await res.json();
      const after = Number(res.headers.get("retry-after"));
      if (res.status === 429 && Number.isFinite(after) && after > 0)
        wait = Math.min(after * 1000, MAX_BACKOFF_MS);
      throw new HttpStatusError(res.status, url);
    } catch (e) {
      lastError = e;
      if (!retryable(e) || attempt === retries) break;
      await deps.sleep(wait);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/** Production dependencies: global fetch and a real timer. */
export const realHttp = (userAgent: string): HttpDeps => ({
  fetch: (url, init) => fetch(url, init),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  userAgent,
});
