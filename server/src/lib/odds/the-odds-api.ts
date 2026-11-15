/**
 * Task 001 (D-152) — The Odds API v4 as a `HistoricalOddsProvider`.
 *
 * Two calls: the historical board at or before a timestamp (10 credits per
 * region per market) and the current board (1 per region per market). The
 * key travels only as the `apiKey` query parameter and never appears in an
 * error. 429 and 5xx are retried with the repository's full-jitter backoff
 * up to `maxAttempts`; any other non-2xx fails at once. The credit headers
 * the provider returns ride along so the backfill can stop at a floor.
 */

import { backoffMs } from "../sports/resilience.ts";
import { OddsProviderError, type HistoricalOddsProvider, type OddsSnapshot } from "./provider.ts";
import { parseEvents, parseHistoricalEnvelope } from "./the-odds-api-parse.ts";

export const THE_ODDS_API_NAME = "the-odds-api";
const SPORT = "americanfootball_nfl";
const DEFAULT_BASE_URL = "https://api.the-odds-api.com";
const REQUEST_TIMEOUT_MS = 30_000;

export interface TheOddsApiOptions {
  apiKey: string;
  /** Provider regions, e.g. ["us", "eu"]; never "us_ex" (D-139). */
  regions: readonly string[];
  /** Market keys, e.g. ["h2h", "spreads", "totals"]. */
  markets: readonly string[];
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  maxAttempts?: number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const header = (res: Response, name: string): number | null => {
  const v = Number(res.headers.get(name));
  return res.headers.has(name) && Number.isFinite(v) ? v : null;
};

export class TheOddsApi implements HistoricalOddsProvider {
  readonly name = THE_ODDS_API_NAME;
  private readonly opts: TheOddsApiOptions;
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;
  private readonly maxAttempts: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(opts: TheOddsApiOptions) {
    this.opts = opts;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.baseUrl = opts.baseUrl ?? DEFAULT_BASE_URL;
    this.maxAttempts = opts.maxAttempts ?? 5;
    this.sleep = opts.sleep ?? defaultSleep;
  }

  private url(path: string, extra: Record<string, string>): string {
    const u = new URL(path, this.baseUrl);
    u.searchParams.set("apiKey", this.opts.apiKey);
    u.searchParams.set("regions", this.opts.regions.join(","));
    u.searchParams.set("markets", this.opts.markets.join(","));
    u.searchParams.set("oddsFormat", "american");
    u.searchParams.set("dateFormat", "iso");
    for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
    return u.toString();
  }

  /** GET with retries; resolves to the parsed JSON and the response headers. */
  private async get(url: string): Promise<{ json: unknown; res: Response }> {
    for (let attempt = 0; ; attempt += 1) {
      const res: Response | null = await this.fetchImpl(url, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }).catch(() => null);
      if (res?.ok) {
        try {
          return { json: await res.json(), res };
        } catch {
          throw new OddsProviderError("the-odds-api: response was not JSON", res.status);
        }
      }
      const status = res?.status;
      const retryable = status === undefined || status === 429 || status >= 500;
      if (!retryable) {
        throw new OddsProviderError(`the-odds-api: HTTP ${String(status)}`, status);
      }
      if (attempt + 1 >= this.maxAttempts) {
        const last = status === undefined ? "network error" : String(status);
        throw new OddsProviderError(
          `the-odds-api: gave up after ${String(this.maxAttempts)} attempts (last ${last})`,
          status,
        );
      }
      await this.sleep(backoffMs(attempt + 1));
    }
  }

  async historicalSnapshot(at: Date): Promise<OddsSnapshot> {
    const requested = at.toISOString().replace(/\.\d{3}Z$/, "Z");
    const { json, res } = await this.get(
      this.url(`/v4/historical/sports/${SPORT}/odds`, { date: requested }),
    );
    const env = parseHistoricalEnvelope(json);
    if (!env) throw new OddsProviderError("the-odds-api: not a historical snapshot envelope", 200);
    const { events, rejected } = parseEvents(env.data);
    return {
      provider: this.name,
      mode: "historical",
      requestedAt: at.getTime(),
      snapshotAt: env.snapshotMs,
      previousSnapshotAt: env.previousMs,
      nextSnapshotAt: env.nextMs,
      events,
      rejected,
      creditsRemaining: header(res, "x-requests-remaining"),
      creditsUsed: header(res, "x-requests-used"),
    };
  }

  async currentOdds(): Promise<OddsSnapshot> {
    const now = Date.now();
    const { json, res } = await this.get(this.url(`/v4/sports/${SPORT}/odds`, {}));
    const { events, rejected } = parseEvents(json);
    return {
      provider: this.name,
      mode: "live",
      requestedAt: now,
      snapshotAt: now,
      previousSnapshotAt: null,
      nextSnapshotAt: null,
      events,
      rejected,
      creditsRemaining: header(res, "x-requests-remaining"),
      creditsUsed: header(res, "x-requests-used"),
    };
  }
}
