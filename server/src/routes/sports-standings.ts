/**
 * GET /api/sports/standings?league=<id> — a schedule league's standings
 * as last stored by the daily sync. Database only; never a feed call.
 * Facts only. The NFL is not served here: it has its own standings read.
 */
import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { logger } from "../lib/logger.ts";
import { isScheduleLeagueId, registryLeague } from "../lib/schedule/registry.ts";
import { readStandings } from "../lib/schedule/standings-store.ts";
import type { LeagueStandings } from "../lib/schedule/standings.ts";
import { sharedCache } from "../lib/shared-cache.ts";

export const sportsStandingsRouter = Router();

const STANDINGS_CACHE_MS = 5 * 60_000;

sportsStandingsRouter.get("/api/sports/standings", async (req: Request, res: Response) => {
  const id = req.query.league;
  const league = isScheduleLeagueId(id) ? registryLeague(id) : undefined;
  if (!league || league.fetch === "none") {
    res.status(400).json({ error: "Unknown league", code: "BAD_LEAGUE" });
    return;
  }
  try {
    const standings = await sharedCache.getOrCompute<LeagueStandings | null>(
      `schedule-standings:${league.leagueId}`,
      STANDINGS_CACHE_MS,
      () => readStandings(db, league.leagueId),
    );
    res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
    // No table stored yet is an answer, not an error: the page says so.
    res.json({
      league: league.leagueId,
      standings: standings
        ? {
            season: standings.season,
            updatedAt: new Date(standings.fetchedAt).toISOString(),
            groups: standings.groups,
          }
        : null,
    });
  } catch (err) {
    logger.warn({ league: league.leagueId, err }, "sports-standings: read failed");
    res
      .status(503)
      .json({ error: "Standings temporarily unavailable", code: "STANDINGS_UNAVAILABLE" });
  }
});
