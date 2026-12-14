import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { logger } from "../lib/logger.ts";
import { EspnScheduleFeed } from "../lib/schedule/espn-schedule.ts";
import { registryLeague } from "../lib/schedule/registry.ts";
import { makeScheduleStore } from "../lib/schedule/store.ts";
import { runScheduleSync } from "../lib/schedule/sync.ts";
import { requireCronSecret } from "../middleware/cron-auth.ts";

export const cronScheduleSyncRouter = Router();

/** One feed instance so its cache and breaker survive across invocations. */
const feed = new EspnScheduleFeed();

/**
 * GET /api/cron/schedule-sync[?mode=daily|live][&league=nba] — the
 * multi-sport schedule sync (lib/schedule/sync.ts).
 *
 * `daily` (the default) refreshes every registry league's season and its
 * window of games. `live` refreshes today's games for leagues with a game
 * in its window, and reads nothing from the feed when there is none.
 *
 * Read-only for money: no signer, no market creation, no settlement, no
 * price. It stores games and seasons, nothing else, so the kill switch
 * (which exempts read-only crons) leaves it running. GET because Vercel
 * Cron uses GET; guarded by the shared cron secret.
 */
cronScheduleSyncRouter.get(
  "/api/cron/schedule-sync",
  requireCronSecret,
  async (req: Request, res: Response) => {
    const mode = req.query.mode === "live" ? "live" : "daily";
    const only = req.query.league;
    if (only !== undefined && (typeof only !== "string" || !registryLeague(only))) {
      res.status(400).json({ error: "Unknown league", code: "BAD_LEAGUE" });
      return;
    }
    const run = await runScheduleSync(feed, makeScheduleStore(db), mode, Date.now(), only);
    const failed = Object.keys(run.errors).length;
    if (failed > 0) logger.warn({ errors: run.errors }, "schedule-sync: leagues failed");
    // A partial run still stored the leagues that answered; only a pass
    // where every league failed is an error for the scheduler to see.
    const total = run.results.length + failed;
    res.status(total > 0 && failed === total ? 502 : 200).json({ ok: failed === 0, ...run });
  },
);
