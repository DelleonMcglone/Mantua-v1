import { Redis } from "@upstash/redis";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import type { Options, Store } from "express-rate-limit";
import type { Request, RequestHandler } from "express";
import { env } from "../env.ts";
import { createRedisRateLimitStore } from "./rate-limit-redis-store.ts";
import { secretsEqual } from "./cron-auth.ts";

const FIFTEEN_MIN_MS = 15 * 60 * 1000;
const ONE_MIN_MS = 60 * 1000;

/**
 * Skip rate limits in `development` so a single dev user running the
 * full polling loop (portfolio every 15s + history + positions +
 * max-input + …) doesn't trip the prod ceilings inside a 15-min
 * window. Test/prod still enforce the limits.
 */
const skipInDev = () => env.NODE_ENV === "development";

/**
 * Phase 7 / R-008 — the load test drives hundreds of virtual users from one
 * IP, which the per-IP limiters would (correctly) refuse. Requests carrying
 * the configured secret skip them. No secret configured → no bypass.
 */
export const LOAD_TEST_HEADER = "x-mantua-load-test";
function loadTestBypass(req: Request): boolean {
  const secret = env.LOAD_TEST_SECRET;
  const presented = req.get(LOAD_TEST_HEADER);
  return (
    typeof secret === "string" &&
    secret.length > 0 &&
    typeof presented === "string" &&
    secretsEqual(presented, secret)
  );
}
const skipLimiter = (req: Request): boolean => skipInDev() || loadTestBypass(req);

/**
 * C-021 — the shared counter store. Every limiter below used to count in
 * process memory, so each Vercel lambda instance kept its own windows and a
 * recycle reset them. With Upstash's REST credentials configured, all four
 * limiters count into one Redis-backed fixed window shared by every
 * instance. Unconfigured → per-instance MemoryStore (the old behavior),
 * with a production warning so the gap is visible in logs. The choice of
 * Upstash and the provisioning steps live in docs/ops/incident-runbook.md.
 */
function sharedRateLimitStore(prefix: string, windowMs: number): Store | undefined {
  const { UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN } = env;
  if (!UPSTASH_REDIS_REST_URL || !UPSTASH_REDIS_REST_TOKEN) {
    if (env.NODE_ENV === "production") {
      console.warn(
        "[rate-limit] shared store not configured (UPSTASH_REDIS_REST_URL/TOKEN unset): counters are per-lambda-instance and reset on recycle — see docs/ops/incident-runbook.md",
      );
    }
    return undefined;
  }
  return createRedisRateLimitStore({
    client: new Redis({ url: UPSTASH_REDIS_REST_URL, token: UPSTASH_REDIS_REST_TOKEN }),
    prefix,
    windowMs,
  });
}

/** express-rate-limit's Logger contract (error/warn taking the error first). */
const rateLimitLogger = {
  error: (error: unknown, message?: string): void => {
    console.error("[rate-limit]", error, message);
  },
  warn: (error: unknown, message?: string): void => {
    console.warn("[rate-limit]", error, message);
  },
};

/**
 * Attach the shared store to a limiter's options when Redis is configured.
 * passOnStoreError keeps a Redis outage from converting every API request
 * into a 500: the request passes uncounted and the error is logged (limits
 * fail open — same availability profile as the old memory store; the
 * runbook covers the operational picture).
 */
function withSharedStore(
  prefix: string,
  windowMs: number,
  options: Partial<Options>,
): Partial<Options> {
  const store = sharedRateLimitStore(prefix, windowMs);
  if (!store) return options;
  return { ...options, store, passOnStoreError: true, logger: rateLimitLogger };
}

/**
 * P1-007 — generic per-IP limiter for any API route. 1000 req / 15 min.
 * This is the global ceiling — sized so ONE legitimate user's polling loop
 * (portfolio every 15s + prices + positions + pool state + charts ≈ several
 * hundred requests per window) never trips it, while still stopping floods.
 * The 100/15min it replaced was below a single active session's traffic and
 * rate-limited normal usage. Chain-touching paths keep the much tighter
 * writeRateLimiter on top.
 */
export const ipRateLimiter: RequestHandler = rateLimit(
  withSharedStore("mantua:rl:ip:", FIFTEEN_MIN_MS, {
    windowMs: FIFTEEN_MIN_MS,
    limit: 1000,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: skipLimiter,
    message: { error: "Too many requests from this IP.", code: "RATE_LIMITED" },
  }),
);

/**
 * The market aggregator's public reads (`/api/markets/aggregate` and its
 * history): 60 a minute per IP. A page load is two requests and a change of
 * stake or side one more, so a person comparing games stays far below it;
 * a loop over stakes or spellings, each of which can cost a pool quote on
 * chain, does not.
 *
 * A factory so a test can build one whose `skip` does not read NODE_ENV
 * (the limiters here are skipped in development, which is also what an
 * unset NODE_ENV means). Production uses `aggregateRateLimiter` below,
 * with the same skip rule as every other limiter.
 */
export function makeAggregateRateLimiter(
  opts: { skip?: (req: Request) => boolean } = {},
): RequestHandler {
  return rateLimit(
    withSharedStore("mantua:rl:aggregate:", ONE_MIN_MS, {
      windowMs: ONE_MIN_MS,
      limit: 60,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      skip: opts.skip ?? skipLimiter,
      handler: (_req, res) => {
        res.status(429).json({
          error: "Too many comparisons in a minute. Try again shortly.",
          code: "RATE_LIMITED",
        });
      },
    }),
  );
}

export const aggregateRateLimiter: RequestHandler = makeAggregateRateLimiter();

/**
 * Tighter limiter for write paths that touch the chain (swap, LP, agent).
 * 20 req / minute per IP. Intended to short-circuit obvious abuse before
 * any of the more expensive checks (cap lookup, quote fetch) run.
 */
export const writeRateLimiter: RequestHandler = rateLimit(
  withSharedStore("mantua:rl:write:", ONE_MIN_MS, {
    windowMs: ONE_MIN_MS,
    limit: 20,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: skipLimiter,
    message: { error: "Too many write requests.", code: "RATE_LIMITED" },
  }),
);

/**
 * SEC-006 residual — the Circle webhook is mounted before `ipRateLimiter`
 * (it needs the raw body), so it had no limit. This counts only REFUSED
 * deliveries (status >= 400: bad signature, unknown key, malformed body)
 * per IP, 30 a minute. Circle's signed deliveries answer 200 and are never
 * counted, so a burst of real notifications is not throttled, while a flood
 * of unsigned posts stops reaching signature checks and key fetches.
 * A factory so a test can build one that does not skip in development.
 */
export function makeWebhookFailureRateLimiter(
  opts: { skip?: (req: Request) => boolean; limit?: number } = {},
): RequestHandler {
  return rateLimit(
    withSharedStore("mantua:rl:circle-webhook:", ONE_MIN_MS, {
      windowMs: ONE_MIN_MS,
      limit: opts.limit ?? 30,
      skipSuccessfulRequests: true,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      skip: opts.skip ?? skipLimiter,
      message: { error: "Too many rejected webhook deliveries.", code: "RATE_LIMITED" },
    }),
  );
}

export const webhookFailureRateLimiter: RequestHandler = makeWebhookFailureRateLimiter();

/**
 * Anonymous usage counts (routes/usage.ts): 60 a minute per IP. A person
 * using the assistant sends a handful; a loop trying to pad the counts
 * does not get far.
 */
export const usageRateLimiter: RequestHandler = rateLimit(
  withSharedStore("mantua:rl:usage:", ONE_MIN_MS, {
    windowMs: ONE_MIN_MS,
    limit: 60,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: skipLimiter,
    message: { error: "Too many usage events.", code: "RATE_LIMITED" },
  }),
);

/**
 * The landing page's private-beta access code (routes/beta-access.ts):
 * 10 tries / 15 minutes per IP, so the six-digit code cannot be walked
 * from one address in any useful time.
 */
export const accessCodeRateLimiter: RequestHandler = rateLimit(
  withSharedStore("mantua:rl:access:", FIFTEEN_MIN_MS, {
    windowMs: FIFTEEN_MIN_MS,
    limit: 10,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: skipLimiter,
    message: { error: "Too many tries — wait a few minutes.", code: "RATE_LIMITED" },
  }),
);

/**
 * Per-wallet rate limiter. Until Phase 2 wires Privy auth, the wallet is
 * unknown at this layer — so this falls back to per-IP. After Phase 2,
 * `req.walletAddress` will be populated and the limiter will key on that.
 */
export const walletRateLimiter: RequestHandler = rateLimit(
  withSharedStore("mantua:rl:wallet:", ONE_MIN_MS, {
    windowMs: ONE_MIN_MS,
    limit: 30,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: skipLimiter,
    keyGenerator: (req: Request) => {
      const wallet = (req as Request & { walletAddress?: string }).walletAddress;
      if (wallet) return `wallet:${wallet.toLowerCase()}`;
      return `ip:${ipKeyGenerator(req.ip ?? "")}`;
    },
    message: { error: "Too many requests for this wallet.", code: "RATE_LIMITED" },
  }),
);

/**
 * Task 069 (V-001) — the voice token mint. Each push-to-talk press costs
 * one token and one slice of the transcription allowance, so this is
 * keyed on the signed-in user rather than the IP: the route already
 * requires auth, and a shared office IP must not throttle everyone. The
 * ceiling is generous for a person holding a button and tight enough that
 * a loop cannot drain the allowance.
 */
export const voiceTokenRateLimiter: RequestHandler = rateLimit(
  withSharedStore("mantua:rl:voice-token:", ONE_MIN_MS, {
    windowMs: ONE_MIN_MS,
    limit: 30,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: skipLimiter,
    keyGenerator: (req: Request) => {
      const user = req.privyUserId;
      if (user) return `user:${user}`;
      return `ip:${ipKeyGenerator(req.ip ?? "")}`;
    },
    message: { error: "Too many voice sessions. Try again in a moment.", code: "RATE_LIMITED" },
  }),
);

/**
 * Task 070 (AE-007) — the anonymous support quota: ten questions per IP per
 * day, then the login gate. Support must answer a signed-out user, but
 * every turn spends model tokens, so the unauthenticated surface is
 * bounded the way the analyst's is; a signed-in user skips it.
 */
export const supportQuota: RequestHandler = rateLimit(
  withSharedStore("mantua:rl:support:", 24 * 60 * 60 * 1000, {
    windowMs: 24 * 60 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: (req: Request) => skipInDev() || Boolean(req.privyUserId),
    keyGenerator: (req: Request) => `support:${ipKeyGenerator(req.ip ?? "")}`,
    handler: (_req, res) => {
      res.status(401).json({
        error: "You've used today's free support questions — log in to keep chatting.",
        code: "LOGIN_REQUIRED",
      });
    },
  }),
);

/**
 * The anonymous analyst quota (owner decision 2026-08-18): three free
 * questions per IP per day, then the login gate. Logged-in users skip it
 * entirely (their traffic is governed by walletRateLimiter). Counted
 * through the shared Redis store (C-021) when configured, so the quota
 * survives instance recycles; without Redis it degrades to per-instance
 * memory — see sharedRateLimitStore.
 */
export const freeAnalystQuota: RequestHandler = rateLimit(
  withSharedStore("mantua:rl:free-analyst:", 24 * 60 * 60 * 1000, {
    windowMs: 24 * 60 * 60 * 1000,
    limit: 3,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: (req: Request) => skipInDev() || Boolean(req.privyUserId),
    keyGenerator: (req: Request) => `free:${ipKeyGenerator(req.ip ?? "")}`,
    handler: (_req, res) => {
      res.status(401).json({
        error: "You've used your 3 free analyst questions — log in to keep chatting.",
        code: "LOGIN_REQUIRED",
      });
    },
  }),
);
