/**
 * GET /api/sports/featured?from=<ms> — the home page's Featured Matchup:
 * one game on the reader's day, from any league, chosen by what the stored
 * data says about it (lib/schedule/featured.ts). `featured` is null when
 * no game is still to come or being played. Database only; never a feed
 * call. Facts only.
 */
import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import type { FeaturedMatchup } from "../lib/schedule/featured.ts";
import { readFeatured } from "../lib/schedule/featured-store.ts";
import { logger } from "../lib/logger.ts";
import { dayEnd, parseDayStart } from "../lib/schedule/today.ts";
import { sharedCache } from "../lib/shared-cache.ts";

export const sportsFeaturedRouter = Router();

const FEATURED_CACHE_MS = 60_000;

sportsFeaturedRouter.get("/api/sports/featured", async (req: Request, res: Response) => {
  const now = Date.now();
  const from = parseDayStart(req.query.from, now);
  if (from === null) {
    res.status(400).json({ error: "from must be the start of a local day", code: "BAD_DAY" });
    return;
  }
  try {
    const featured = await sharedCache.getOrCompute<FeaturedMatchup | null>(
      `schedule-featured:${String(from)}`,
      FEATURED_CACHE_MS,
      () => readFeatured(db, from, dayEnd(from), Date.now()),
    );
    res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=120");
    res.json({ from: new Date(from).toISOString(), featured });
  } catch (err) {
    logger.warn({ err }, "sports-featured: read failed");
    res.status(503).json({ error: "Temporarily unavailable", code: "FEATURED_UNAVAILABLE" });
  }
});
