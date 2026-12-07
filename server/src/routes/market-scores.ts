/**
 * Beta iteration 5 — GET /api/markets/scores: the Mantua score (the model's
 * home-win probability) for every upcoming NFL game, so the markets page
 * can show one comparable number and its edge on every game. Public like
 * the slate: a model's forecast, no user data. `status: "off"` while the
 * owner's switch (`MANTUA_SCORE`) is off or the model is not registered.
 */
import { Router, type Request, type Response } from "express";
import { inArray } from "drizzle-orm";
import { db } from "../db/client.ts";
import { events } from "../db/schema/markets.ts";
import { env } from "../env.ts";
import {
  publicScores,
  type PublicScores,
  type ScoredGame,
} from "../lib/lifecycle/public-scores.ts";
import type { ServingRow } from "../lib/lifecycle/serving-forecast.ts";
import { listServingForecasts } from "../lib/lifecycle/serving-store.ts";
import { readScoreModel } from "../lib/lifecycle/slot-db.ts";
import type { ModelRef } from "../lib/lifecycle/types.ts";
import { logger } from "../lib/logger.ts";
import { sharedCache } from "../lib/shared-cache.ts";

export interface ScoreDeps {
  scoreModel: () => Promise<ModelRef | null>;
  forecasts: (ref: ModelRef) => Promise<ServingRow[]>;
  games: (providerEventIds: string[]) => Promise<ScoredGame[]>;
  now: () => number;
}

const productionDeps = (): ScoreDeps => ({
  scoreModel: () => (env.MANTUA_SCORE === "1" ? readScoreModel(db) : Promise.resolve(null)),
  forecasts: (ref) => listServingForecasts(db, ref),
  games: async (ids) =>
    ids.length === 0
      ? []
      : (
          await db
            .select({
              providerEventId: events.providerEventId,
              status: events.status,
              startsAt: events.startsAt,
            })
            .from(events)
            .where(inArray(events.providerEventId, ids))
        ).map((e) => ({
          providerEventId: e.providerEventId,
          status: e.status,
          kickoffMs: e.startsAt.getTime(),
        })),
  now: () => Date.now(),
});

const TTL_MS = 60_000;

export async function readScores(deps: ScoreDeps): Promise<PublicScores> {
  const ref = await deps.scoreModel();
  if (ref === null) return publicScores(null, [], [], deps.now());
  const rows = await deps.forecasts(ref);
  const games = await deps.games(rows.map((r) => r.providerEventId));
  return publicScores(ref, rows, games, deps.now());
}

export function createMarketScoresRouter(overrides?: ScoreDeps, useCache = true): Router {
  const router = Router();
  router.get("/api/markets/scores", async (_req: Request, res: Response) => {
    try {
      const deps = overrides ?? productionDeps();
      const body = useCache
        ? await sharedCache.getOrCompute("market-scores", TTL_MS, () => readScores(deps))
        : await readScores(deps);
      res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
      res.json(body);
    } catch (err) {
      logger.error({ err }, "market-scores: read failed");
      res.status(503).json({ error: "Scores unavailable", code: "UNAVAILABLE" });
    }
  });
  return router;
}

export const marketScoresRouter = createMarketScoresRouter();
