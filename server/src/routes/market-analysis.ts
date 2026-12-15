/**
 * Phase 11 (D-003) — `GET /api/markets/analysis?providerEventId=…&outcomeIndex=0|1|2`:
 * the analyst's own research for one side of a market, the same
 * `mantua_analyze_market` the agent runs (`sports_intelligence`). It is a
 * deterministic read over the canonical database — no model call — so it
 * is public, cached per side for a minute, and labelled by the client as an
 * agent estimate, never as a market price (T-021).
 *
 * D-183 — a schedule league's game (every league but the NFL) has no
 * Mantua model: its read is the side's market price, the sportsbook line
 * and the stored facts (`kind: "schedule"`, lib/schedule/research.ts), and
 * no forecast is recorded. Outcome 2 is a soccer game's Draw.
 */
import { readProductionWeather } from "../lib/weather/game-weather.ts";
import { readProductionDepthChart } from "../lib/sports/espn-depth.ts";
import { readProductionRoster } from "../lib/sports/espn-roster.ts";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { db } from "../db/client.ts";
import { logger } from "../lib/logger.ts";
import { sharedCache } from "../lib/shared-cache.ts";
import {
  analyzeMarket,
  getMarketOverview,
  makeSportsToolsDb,
} from "../lib/sports/agent-sports-tools.ts";
import { scheduleResearchFor } from "../lib/schedule/research-store.ts";
import { forecastModelVersion } from "../lib/agent-chat.ts";
import { coalescedInsert, makeForecastSink } from "../lib/forecast/forecast-sink.ts";

const querySchema = z.object({
  providerEventId: z.string().regex(/^\d{1,32}$/),
  outcomeIndex: z.enum(["0", "1", "2"]).default("0"),
});
const ANALYSIS_TTL_MS = 60_000;

export type AnalysisResult = Record<string, unknown> & { status: string };

export interface MarketAnalysisDeps {
  analyze: (providerEventId: string, outcomeIndex: 0 | 1 | 2) => Promise<AnalysisResult>;
}

export function createMarketAnalysisRouter(overrides: Partial<MarketAnalysisDeps> = {}): Router {
  const deps: MarketAnalysisDeps = {
    analyze: (id, outcomeIndex) =>
      sharedCache.getOrCompute(
        `market-analysis:${id}:${String(outcomeIndex)}`,
        ANALYSIS_TTL_MS,
        async () => {
          const sportsDb = makeSportsToolsDb(db);
          const schedule = await scheduleResearchFor(db, id, outcomeIndex, {
            overview: (pe) => getMarketOverview(sportsDb, { providerEventId: pe }),
            weather: readProductionWeather,
          });
          if (schedule) return schedule as AnalysisResult;
          if (outcomeIndex === 2) {
            return { status: "not_found", reason: "Only a soccer game has a Draw market." };
          }
          return (await analyzeMarket(
            sportsDb,
            { providerEventId: id, outcomeIndex },
            new Date(),
            // Task 079 (F-1) — the number the page shows is a forecast too:
            // one ledger row per side, per model version, per hour.
            makeForecastSink(
              db,
              {
                userId: null,
                sessionId: null,
                source: "page",
                action: "no_trade",
                modelVersion: forecastModelVersion(),
                toolName: "market_page",
              },
              { insert: coalescedInsert() },
            ),
            {
              weather: readProductionWeather,
              depthChart: readProductionDepthChart,
              roster: readProductionRoster,
            },
          )) as AnalysisResult;
        },
      ),
    ...overrides,
  };
  const router = Router();
  router.get("/api/markets/analysis", async (req: Request, res: Response) => {
    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid query", code: "BAD_REQUEST" });
      return;
    }
    const raw = parsed.data.outcomeIndex;
    const outcomeIndex: 0 | 1 | 2 = raw === "2" ? 2 : raw === "1" ? 1 : 0;
    try {
      const result = await deps.analyze(parsed.data.providerEventId, outcomeIndex);
      if (result.status === "ok") {
        res.setHeader("Cache-Control", "public, max-age=60");
        res.json(result);
        return;
      }
      res.status(result.status === "not_found" ? 404 : 503).json(result);
    } catch (err) {
      logger.error({ err, query: parsed.data }, "market analysis failed");
      res
        .status(503)
        .json({ status: "unavailable", error: "Analysis unavailable", code: "UNAVAILABLE" });
    }
  });
  return router;
}

export const marketAnalysisRouter = createMarketAnalysisRouter();
