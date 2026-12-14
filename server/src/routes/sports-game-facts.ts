import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { logger } from "../lib/logger.ts";
import type { GameFacts } from "../lib/schedule/game-facts.ts";
import { readGameFacts } from "../lib/schedule/game-facts-store.ts";
import { registryLeague } from "../lib/schedule/registry.ts";
import { sharedCache } from "../lib/shared-cache.ts";

export const sportsGameFactsRouter = Router();

/** Results change when a game ends; five minutes is fresh enough. */
const FACTS_CACHE_MS = 5 * 60_000;
const EVENT_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * GET /api/sports/game-facts?league=nba&event=<id> — what is known about
 * one game of a schedule league from the stored games: the venue, each
 * side's recent results, their recent meetings. Facts only: no
 * probability and no forecast. Public, like the slate. Reads the database
 * only. A league with markets (the NFL) is not served here.
 */
sportsGameFactsRouter.get("/api/sports/game-facts", async (req: Request, res: Response) => {
  const leagueId = req.query.league;
  const eventId = req.query.event;
  const league = typeof leagueId === "string" ? registryLeague(leagueId) : undefined;
  if (!league || league.fetch === "none") {
    res.status(400).json({ error: "Unknown league", code: "BAD_LEAGUE" });
    return;
  }
  if (typeof eventId !== "string" || !EVENT_ID.test(eventId)) {
    res.status(400).json({ error: "Unknown game", code: "BAD_EVENT" });
    return;
  }
  try {
    const facts = await sharedCache.getOrCompute<GameFacts | null>(
      `schedule-game-facts:${league.leagueId}:${eventId}`,
      FACTS_CACHE_MS,
      () => readGameFacts(db, league, eventId),
    );
    if (!facts) {
      res.status(404).json({ error: "Game not found", code: "NOT_FOUND" });
      return;
    }
    res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
    res.json(facts);
  } catch (err) {
    logger.warn({ err, league: league.leagueId }, "sports-game-facts: read failed");
    res
      .status(503)
      .json({ error: "Game facts temporarily unavailable", code: "FACTS_UNAVAILABLE" });
  }
});
