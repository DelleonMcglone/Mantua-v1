/**
 * Task 114 (PT-010) — the unprompted agent paper-trading tick.
 *
 * Secret-guarded like the other cron endpoints; called hourly from the
 * `paper-loop` Actions workflow. For every opted-in user with an active
 * paper portfolio it places the simulated buys the slate's briefs justify,
 * under that user's paper limits. Simulated only: no USDC, no agent
 * wallet, no real execution path.
 */
import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { forecastModelVersion } from "../lib/agent-chat.ts";
import { coalescedInsert, makeForecastSink } from "../lib/forecast/forecast-sink.ts";
import { logger } from "../lib/logger.ts";
import { runPaperLoop } from "../lib/paper/paper-loop.ts";
import { makeSportsToolsDb } from "../lib/sports/agent-sports-tools.ts";
import { readProductionVenues } from "../lib/sports/venue-fetchers.ts";
import { requireCronSecret } from "../middleware/cron-auth.ts";

export const cronPaperLoopRouter = Router();

cronPaperLoopRouter.get(
  "/api/cron/paper-loop",
  requireCronSecret,
  async (_req: Request, res: Response) => {
    const started = Date.now();
    try {
      const result = await runPaperLoop(db, makeSportsToolsDb(db), new Date(), {
        venues: readProductionVenues,
        sink: makeForecastSink(
          db,
          {
            userId: null,
            sessionId: null,
            source: "scan",
            action: "no_trade",
            modelVersion: forecastModelVersion(),
            toolName: "paper_loop",
          },
          { insert: coalescedInsert() },
        ),
      });
      const placed = result.users.reduce((n, u) => n + u.placed.length, 0);
      res.status(200).json({ ...result, placed, durationMs: Date.now() - started });
    } catch (err) {
      logger.error({ err }, "paper-loop: tick failed");
      res.status(500).json({ error: "Paper loop failed", code: "INTERNAL" });
    }
  },
);
