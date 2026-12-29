import { mayTrainOn, SHADOW_ELO_TRAINING_SOURCES } from "../lib/data-sources/training-gate.ts";
import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { env } from "../env.ts";
import { runDeletions } from "../lib/account-deletion/run.ts";
import { recordScheduleShadow } from "../lib/forecast/schedule-elo/shadow.ts";
import { pruneGuestQuestions } from "../lib/guest-access/meter.ts";
import { logger } from "../lib/logger.ts";
import { eventStatuses } from "../lib/push/live-alerts-db.ts";
import { runGameEventAlerts } from "../lib/push/live-alerts-run.ts";
import { pushDeps } from "../lib/push/push-store.ts";
import { withGameAlerts } from "../lib/push/schedule-game-alerts.ts";
import { EspnScheduleFeed } from "../lib/schedule/espn-schedule.ts";
import { HistoryRangeError, runHistory, type HistoryRange } from "../lib/schedule/history.ts";
import { registryLeague } from "../lib/schedule/registry.ts";
import { EspnStandingsFeed, runStandingsSync } from "../lib/schedule/standings.ts";
import { makeStandingsStore } from "../lib/schedule/standings-store.ts";
import { makeScheduleStore, PROVIDER } from "../lib/schedule/store.ts";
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
 * price. It stores games and seasons, records the schedule leagues' shadow
 * forecasts when the owner's switch is on, and sends the kickoff and final
 * alerts of a game someone holds a position in (D-183). It also carries out
 * the account deletions that are due (D-191). So the kill switch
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
    // D-183: a kickoff or a final sends its game event to everyone holding
    // a position in it, as the NFL's live-sync tick does.
    const push = pushDeps(db);
    const store = withGameAlerts(makeScheduleStore(db), {
      statuses: (ids) => eventStatuses(db, PROVIDER, ids),
      alert: (league, before, after, schedule) =>
        runGameEventAlerts(db, push, league, before, after, schedule),
      warn: (detail, message) => {
        logger.warn(detail, message);
      },
    });
    const run = await runScheduleSync(feed, store, mode, Date.now(), only);
    const failed = Object.keys(run.errors).length;
    if (failed > 0) logger.warn({ errors: run.errors }, "schedule-sync: leagues failed");
    // The daily pass also refreshes the standings tables, one call a league.
    // It never changes the pass's own status: the games are what matter.
    const standings = mode === "daily" ? await syncStandings(only) : undefined;
    // The schedule leagues' Elo in shadow (D-163): forecasts recorded at
    // each game's 24 h and 1 h checkpoints, evaluation only. A failure is
    // logged and never changes the pass's status.
    const shadow =
      env.SCHEDULE_SHADOW_MODELS === "1" &&
      // D-191 E-2: the registry decides whether a model may be fitted on ESPN results.
      mayTrainOn("schedule-elo-shadow", SHADOW_ELO_TRAINING_SOURCES)
        ? await recordScheduleShadow(db, new Date(), only).catch((err: unknown) => {
            logger.error({ err }, "schedule-sync: shadow models failed");
            return undefined;
          })
        : undefined;
    if (shadow && Object.keys(shadow.errors).length > 0) {
      logger.warn({ errors: shadow.errors }, "schedule-sync: shadow models failed for leagues");
    }
    // The guest question counts are kept only as long as they are looked at.
    await pruneGuestQuestions(db).catch((err: unknown) => {
      logger.error({ err }, "schedule-sync: guest question counts were not pruned");
    });
    // Account deletions whose waiting period is over (D-191), a few a pass.
    const deletions = await runDeletions(db).catch((err: unknown) => {
      logger.error({ err }, "schedule-sync: account deletions did not run");
      return undefined;
    });
    // A partial run still stored the leagues that answered; only a pass
    // where every league failed is an error for the scheduler to see.
    const total = run.results.length + failed;
    res.status(total > 0 && failed === total ? 502 : 200).json({
      ok: failed === 0,
      ...run,
      gameAlerts: store.sent(),
      ...(standings ? { standings } : {}),
      ...(shadow ? { shadowModels: shadow } : {}),
      ...(deletions ? { deletions } : {}),
    });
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
