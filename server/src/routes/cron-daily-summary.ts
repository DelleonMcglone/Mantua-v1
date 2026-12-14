/**
 * The daily portfolio summary tick (owner, 2026-12-14).
 *
 * Secret-guarded like the other cron endpoints; called once a day from the
 * `daily-summary` Actions workflow. Writes one inbox notification for each
 * user with recorded activity in the last 24 hours. Inbox only: nothing is
 * pushed, no money moves, and a second call the same day writes nothing.
 */
import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { logger } from "../lib/logger.ts";
import { runDailySummary } from "../lib/notifications/daily-summary.ts";
import { requireCronSecret } from "../middleware/cron-auth.ts";

export const cronDailySummaryRouter = Router();

cronDailySummaryRouter.get(
  "/api/cron/daily-summary",
  requireCronSecret,
  async (_req: Request, res: Response) => {
    try {
      res.status(200).json(await runDailySummary(db));
    } catch (err) {
      logger.error({ err }, "daily-summary: tick failed");
      res.status(500).json({ error: "Daily summary failed", code: "INTERNAL" });
    }
  },
);
