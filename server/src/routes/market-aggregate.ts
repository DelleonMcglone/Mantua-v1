/**
 * Beta iteration 1 (2026-12) — the market aggregator's two public reads.
 *
 *   GET /api/markets/aggregate?q=<team | matchup>[&stake=100][&side=home|away]
 *     the same team's market on Mantua, Polymarket and Kalshi: price,
 *     fees, cost for the stake, spread, liquidity, last update, link.
 *   GET /api/markets/aggregate/history?providerEventId=…[&side=…][&format=csv]
 *     each platform's price series for that team in one shape; CSV to
 *     backtest on.
 *
 * Public like the slate and Discover: every number is public market data.
 * Read-only; nothing here can place an order (D-167).
 */
import { Router, type Request, type RequestHandler, type Response } from "express";
import { z } from "zod";
import {
  aggregateHistory,
  aggregateMarkets,
  AGGREGATOR_LEAGUES,
  DEFAULT_STAKE_USD,
  MAX_STAKE_USD,
  MIN_STAKE_USD,
  type AggregatorDeps,
} from "../lib/aggregator/aggregate.ts";
import { productionAggregatorDeps } from "../lib/aggregator/production.ts";
import { seriesToCsv } from "../lib/aggregator/series.ts";
import type { HistoryResult } from "../lib/aggregator/types.ts";
import { logger } from "../lib/logger.ts";
import { sharedCache } from "../lib/shared-cache.ts";
import { aggregateRateLimiter } from "../middleware/rate-limit.ts";

// D-183 — "draw" is a soccer game's Draw; a league other than the NFL is
// read from its stored games. No league: the NFL, then every other league.
const side = z.enum(["home", "away", "draw"]).optional();
const league = z.enum(AGGREGATOR_LEAGUES).optional();

const searchSchema = z.object({
  q: z.string().trim().min(2).max(80),
  stake: z.coerce.number().int().min(MIN_STAKE_USD).max(MAX_STAKE_USD).default(DEFAULT_STAKE_USD),
  side,
  league,
});

const historySchema = z.object({
  providerEventId: z.string().regex(/^[\w:-]{1,64}$/),
  side,
  league,
  format: z.enum(["json", "csv"]).default("json"),
});

const HISTORY_TTL_MS = 5 * 60_000;

export function createMarketAggregateRouter(
  overrides?: AggregatorDeps,
  /** Tests pass `false` so one case cannot answer the next from the cache. */
  useCache = true,
  /** The reads' limiter; tests pass their own so they do not depend on NODE_ENV. */
  limiter: RequestHandler = aggregateRateLimiter,
): Router {
  const deps = (): AggregatorDeps => overrides ?? productionAggregatorDeps();
  const cache = <T>(key: string, ttl: number, compute: () => Promise<T>): Promise<T> =>
    useCache ? sharedCache.getOrCompute(key, ttl, compute) : compute();
  const router = Router();

  // The search is not cached here by its text: any spelling would be a new
  // key. `aggregateMarkets` caches what a caller cannot multiply (the
  // schedule, a game and side, Mantua's quote per whole-dollar stake)
  // through `deps.memo`, and the limiter bounds what is left.
  router.use(["/api/markets/aggregate", "/api/markets/aggregate/history"], limiter);

  router.get("/api/markets/aggregate", async (req: Request, res: Response) => {
    const parsed = searchSchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid search", code: "BAD_REQUEST" });
      return;
    }
    const { q, stake, side: s, league: l } = parsed.data;
    try {
      const body = await aggregateMarkets(deps(), {
        query: q,
        stakeUsd: stake,
        ...(l ? { league: l } : {}),
        ...(s ? { side: s } : {}),
      });
      res.setHeader("Cache-Control", "public, max-age=15, stale-while-revalidate=30");
      res.json(body);
    } catch (err) {
      logger.error({ err }, "market-aggregate: search failed");
      res.status(503).json({ error: "Comparison unavailable", code: "UNAVAILABLE" });
    }
  });

  router.get("/api/markets/aggregate/history", async (req: Request, res: Response) => {
    const parsed = historySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid query", code: "BAD_REQUEST" });
      return;
    }
    const { providerEventId, side: s, league: l, format } = parsed.data;
    try {
      const body = await cache<HistoryResult>(
        `aggregate-history:${l ?? "nfl"}:${providerEventId}:${s ?? "auto"}`,
        HISTORY_TTL_MS,
        () =>
          aggregateHistory(deps(), {
            providerEventId,
            ...(l ? { league: l } : {}),
            ...(s ? { side: s } : {}),
          }),
      );
      if (body.status !== "ok") {
        res.status(404).json({ error: body.note, code: "NOT_FOUND" });
        return;
      }
      res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=120");
      if (format === "csv") {
        const name = `mantua-price-history-${providerEventId.replace(/[^\w-]/g, "_")}-${body.side}.csv`;
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
        res.send(seriesToCsv(body.team, body.series));
        return;
      }
      res.json(body);
    } catch (err) {
      logger.error({ err, providerEventId }, "market-aggregate: history failed");
      res.status(503).json({ error: "History unavailable", code: "UNAVAILABLE" });
    }
  });

  return router;
}

export const marketAggregateRouter = createMarketAggregateRouter();
