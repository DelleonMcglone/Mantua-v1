/**
 * GET /api/sports/team-games?league=<id>&team=<name>[&abbr=<abbr>] — one
 * team's latest stored results and next stored games in a schedule
 * league. Database only; never a feed call. Facts only. The NFL is not
 * served here.
 */
import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { logger } from "../lib/logger.ts";
import { isScheduleLeagueId, registryLeague } from "../lib/schedule/registry.ts";
import { readTeamGames } from "../lib/schedule/team-games-store.ts";

export const sportsTeamGamesRouter = Router();

/** Letters of any alphabet, digits, spaces and the marks team names use. */
const TEAM_NAME = /^[\p{L}\p{N} .,'&()/-]{1,96}$/u;
const TEAM_ABBR = /^[\p{L}\p{N}&.-]{1,8}$/u;

sportsTeamGamesRouter.get("/api/sports/team-games", async (req: Request, res: Response) => {
  const id = req.query.league;
  const league = isScheduleLeagueId(id) ? registryLeague(id) : undefined;
  if (!league || league.fetch === "none") {
    res.status(400).json({ error: "Unknown league", code: "BAD_LEAGUE" });
    return;
  }
  const team = req.query.team;
  const abbr = req.query.abbr;
  if (typeof team !== "string" || !TEAM_NAME.test(team.trim())) {
    res.status(400).json({ error: "Unknown team", code: "BAD_TEAM" });
    return;
  }
  const abbreviation = typeof abbr === "string" && TEAM_ABBR.test(abbr.trim()) ? abbr.trim() : null;
  const name = team.trim();
  try {
    // Not held in the shared cache: its key would be the caller's text.
    // The answer is cached at the edge for five minutes instead.
    const games = await readTeamGames(db, league, { name, abbreviation });
    if (!games) {
      res.status(404).json({ error: "Team not found", code: "NOT_FOUND" });
      return;
    }
    res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
    res.json(games);
  } catch (err) {
    logger.warn({ league: league.leagueId, err }, "sports-team-games: read failed");
    res
      .status(503)
      .json({ error: "Team games temporarily unavailable", code: "TEAM_GAMES_UNAVAILABLE" });
  }
});
