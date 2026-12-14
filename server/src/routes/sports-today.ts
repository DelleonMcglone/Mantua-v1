/**
 * GET /api/sports/today?from=<ms> — the schedule leagues with a game on
 * the reader's day, counted. Database only; never a feed call. The NFL is
 * not here: its board is the home page's own.
 */
import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { logger } from "../lib/logger.ts";
import { readDayCounts } from "../lib/schedule/store.ts";
import { dayEnd, parseDayStart, todayLeagues, type TodayLeague } from "../lib/schedule/today.ts";
import { sharedCache } from "../lib/shared-cache.ts";

export const sportsTodayRouter = Router();

const TODAY_CACHE_MS = 60_000;

sportsTodayRouter.get("/api/sports/today", async (req: Request, res: Response) => {
  const now = Date.now();
  const from = parseDayStart(req.query.from, now);
  if (from === null) {
    res.status(400).json({ error: "from must be the start of a local day", code: "BAD_DAY" });
    return;
  }
  try {
    const leagues = await sharedCache.getOrCompute<TodayLeague[]>(
      `schedule-today:${String(from)}`,
      TODAY_CACHE_MS,
      async () => todayLeagues(await readDayCounts(db, from, dayEnd(from), Date.now())),
    );
    res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=120");
    res.json({ from: new Date(from).toISOString(), leagues });
  } catch (err) {
    logger.warn({ err }, "sports-today: read failed");
    res.status(503).json({ error: "Temporarily unavailable", code: "TODAY_UNAVAILABLE" });
  }
});
