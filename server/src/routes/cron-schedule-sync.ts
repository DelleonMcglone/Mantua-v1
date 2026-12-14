import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { logger } from "../lib/logger.ts";
import { EspnScheduleFeed } from "../lib/schedule/espn-schedule.ts";
import { HistoryRangeError, runHistory, type HistoryRange } from "../lib/schedule/history.ts";
import { registryLeague } from "../lib/schedule/registry.ts";
import { EspnStandingsFeed, runStandingsSync } from "../lib/schedule/standings.ts";
import { makeStandingsStore } from "../lib/schedule/standings-store.ts";
import { makeScheduleStore } from "../lib/schedule/store.ts";
import { runScheduleSync } from "../lib/schedule/sync.ts";
import { requireCronSecret } from "../middleware/cron-auth.ts";

export const cronScheduleSyncRouter = Router();

/** One feed instance so its cache and breaker survive across invocations. */
const feed = new EspnScheduleFeed();
const standingsFeed = new EspnStandingsFeed();

/**
 * GET /api/cron/schedule-sync[?mode=daily|live|history][&league=nba] — the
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
    const only = req.query.league;
    if (only !== undefined && (typeof only !== "string" || !registryLeague(only))) {
      res.status(400).json({ error: "Unknown league", code: "BAD_LEAGUE" });
      return;
    }
    if (req.query.mode === "history") {
      await history(req, res, only);
      return;
    }
    if (req.query.mode === "standings") {
      const standings = await syncStandings(only);
      const tried = Object.keys(standings.stored).length + Object.keys(standings.errors).length;
      const allFailed = tried > 0 && Object.keys(standings.stored).length === 0;
      res
        .status(allFailed ? 502 : 200)
        .json({ ok: Object.keys(standings.errors).length === 0, ...standings });
      return;
    }
    const mode = req.query.mode === "live" ? "live" : "daily";
    const run = await runScheduleSync(feed, makeScheduleStore(db), mode, Date.now(), only);
    const failed = Object.keys(run.errors).length;
    if (failed > 0) logger.warn({ errors: run.errors }, "schedule-sync: leagues failed");
    // The daily pass also refreshes the standings tables, one call a league.
    // It never changes the pass's own status: the games are what matter.
    const standings = mode === "daily" ? await syncStandings(only) : undefined;
    // A partial run still stored the leagues that answered; only a pass
    // where every league failed is an error for the scheduler to see.
    const total = run.results.length + failed;
    res
      .status(total > 0 && failed === total ? 502 : 200)
      .json({ ok: failed === 0, ...run, ...(standings ? { standings } : {}) });
  },
);

/**
 * `?mode=history&league=<id>` with `from=YYYYMM[&to=YYYYMM]`, or
 * `season=YYYY` for a weekly league: store a league's past games
 * (lib/schedule/history.ts). One league and one bounded range per call;
 * games only, never a league's season dates or state.
 */
async function syncStandings(only: string | undefined) {
  const run = await runStandingsSync(standingsFeed, makeStandingsStore(db), only);
  if (Object.keys(run.errors).length > 0) {
    logger.warn({ errors: run.errors }, "schedule-sync: standings failed");
  }
  return run;
}

async function history(req: Request, res: Response, only: string | undefined): Promise<void> {
  const league = only === undefined ? undefined : registryLeague(only);
  if (!league) {
    res.status(400).json({ error: "History needs one league", code: "BAD_LEAGUE" });
    return;
  }
  const { from, to, season } = req.query;
  const range: HistoryRange | null =
    typeof season === "string"
      ? { kind: "season", year: season }
      : typeof from === "string"
        ? { kind: "months", from, to: typeof to === "string" ? to : from }
        : null;
  if (!range) {
    res.status(400).json({ error: "Give from=YYYYMM or season=YYYY", code: "BAD_RANGE" });
    return;
  }
  try {
    const result = await runHistory(feed, makeScheduleStore(db), league, range);
    if (result.failedCalls > 0) logger.warn({ result }, "schedule-sync: history calls failed");
    // Every call failing is an error for the caller to see; a partial run
    // stored what answered and says how many calls did not.
    const allFailed = result.calls > 0 && result.failedCalls === result.calls;
    res
      .status(allFailed ? 502 : 200)
      .json({ ok: result.failedCalls === 0, mode: "history", result });
  } catch (err) {
    if (err instanceof HistoryRangeError) {
      res.status(400).json({ error: err.message, code: "BAD_RANGE" });
      return;
    }
    throw err;
  }
}
