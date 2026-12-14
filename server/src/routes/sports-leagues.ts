import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { logger } from "../lib/logger.ts";
import { publicLeagues, type PublicLeague } from "../lib/schedule/leagues-read.ts";
import { registryLeague } from "../lib/schedule/registry.ts";
import {
  readGameWindows,
  readLeagueSeasons,
  readPastGameDays,
  readStoredRange,
} from "../lib/schedule/store.ts";
import { sharedCache } from "../lib/shared-cache.ts";

export const sportsLeaguesRouter = Router();

/** A season state changes on the scale of hours; a minute is plenty. */
const LEAGUES_CACHE_MS = 60_000;

/**
 * GET /api/sports/leagues[?league=nba] — the league registry with each
 * league's season state (lib/schedule). Public, like the slate: browsing
 * needs no login. Reads the database only; the feed is read by the
 * schedule sync and never from here. With `league`, the one league comes
 * back with its calendar of game days, weeks or rounds.
 */
sportsLeaguesRouter.get("/api/sports/leagues", async (req: Request, res: Response) => {
  const requested = req.query.league;
  if (requested !== undefined && (typeof requested !== "string" || !registryLeague(requested))) {
    res.status(400).json({ error: "Unknown league", code: "BAD_LEAGUE" });
    return;
  }
  try {
    const leagues = await sharedCache.getOrCompute<PublicLeague[]>(
      `schedule-leagues:${requested ?? "all"}`,
      LEAGUES_CACHE_MS,
      async () => {
        const now = Date.now();
        const [rows, windows, stored] = await Promise.all([
          readLeagueSeasons(db),
          readGameWindows(db, now),
          requested === undefined ? null : readStoredRange(db, requested),
        ]);
        const out = publicLeagues(rows, windows, now, requested, stored);
        // Between seasons a league's page offers the season just played.
        const only = requested === undefined ? undefined : out.at(0);
        if (
          only &&
          (only.seasonStatus === "OFFSEASON" || only.seasonStatus === "SCHEDULE_PENDING")
        ) {
          const days = await readPastGameDays(db, only.leagueId, now).catch(() => []);
          if (days.length > 0) only.pastGameDays = days;
        }
        return out;
      },
    );
    res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    res.json({ leagues });
  } catch (err) {
    logger.warn({ err }, "sports-leagues: read failed");
    res.status(503).json({ error: "Leagues temporarily unavailable", code: "LEAGUES_UNAVAILABLE" });
  }
});
