/**
 * GET /api/sports/team-league?team=<name> — D-183: which league a team
 * named without one plays in, so the chat's "bet on the Celtics" opens the
 * NBA's page rather than the NFL's. The NFL wins when it has a team of
 * that name (the chat's behaviour before); otherwise the league whose
 * matching team plays soonest. Database only; never a feed call.
 */
import { and, eq, gte, inArray, or, sql } from "drizzle-orm";
import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { events, leagues, teams } from "../db/schema/markets.ts";
import { logger } from "../lib/logger.ts";

export const sportsTeamLeagueRouter = Router();

/** Letters of any alphabet, digits, spaces and the marks team names use. */
const TEAM_NAME = /^[\p{L}\p{N} .,'&()/-]{2,96}$/u;

/** The rows a lookup reads: each matching team with its league. */
export interface TeamLeagueCandidate {
  teamId: string;
  league: string;
}

/**
 * @param candidates the teams whose name fits, each with its league's id
 * @param soonest the league of the soonest live or upcoming game among them, if any
 * @returns the league to open, or null when no team fits
 */
export function chooseTeamLeague(
  candidates: readonly TeamLeagueCandidate[],
  soonest: string | null,
): string | null {
  const first = candidates.at(0);
  if (!first) return null;
  if (candidates.some((c) => c.league === "nfl")) return "nfl";
  return soonest ?? first.league;
}

sportsTeamLeagueRouter.get("/api/sports/team-league", async (req: Request, res: Response) => {
  const team = req.query.team;
  if (typeof team !== "string" || !TEAM_NAME.test(team.trim())) {
    res.status(400).json({ error: "Unknown team", code: "BAD_TEAM" });
    return;
  }
  const q = team.trim().toLowerCase();
  const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  try {
    const rows = await db
      .select({ teamId: teams.id, league: leagues.slug })
      .from(teams)
      .innerJoin(leagues, eq(teams.leagueId, leagues.id))
      .where(
        or(
          sql`lower(${teams.name}) like ${like}`,
          sql`lower(coalesce(${teams.shortName}, '')) like ${like}`,
          sql`lower(coalesce(${teams.abbreviation}, '')) = ${q}`,
        ),
      )
      .limit(50);
    let soonest: string | null = null;
    const ids = rows.map((r) => r.teamId);
    if (ids.length > 0 && !rows.some((r) => r.league === "nfl")) {
      const next = await db
        .select({ league: leagues.slug })
        .from(events)
        .innerJoin(leagues, eq(events.leagueId, leagues.id))
        .where(
          and(
            or(inArray(events.homeTeamId, ids), inArray(events.awayTeamId, ids)),
            inArray(events.status, ["scheduled", "in_progress"]),
            gte(events.startsAt, new Date(Date.now() - 4 * 3_600_000)),
          ),
        )
        .orderBy(events.startsAt)
        .limit(1);
      soonest = next[0]?.league ?? null;
    }
    const league = chooseTeamLeague(rows, soonest);
    if (league === null) {
      res.status(404).json({ error: "Team not found", code: "NOT_FOUND" });
      return;
    }
    res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
    res.json({ league });
  } catch (err) {
    logger.warn({ err }, "sports-team-league: read failed");
    res.status(503).json({ error: "Team lookup temporarily unavailable", code: "UNAVAILABLE" });
  }
});
