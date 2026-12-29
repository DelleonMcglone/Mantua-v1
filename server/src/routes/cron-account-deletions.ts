/**
 * The daily pass over account deletions (D-191). The schedule sync also runs
 * them on each of its passes; this one does not depend on that sync working.
 */
import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { runDeletions } from "../lib/account-deletion/run.ts";
import { logger } from "../lib/logger.ts";
import { requireCronSecret } from "../middleware/cron-auth.ts";

export const cronAccountDeletionsRouter = Router();

cronAccountDeletionsRouter.get(
  "/api/cron/account-deletions",
  requireCronSecret,
  async (_req: Request, res: Response) => {
    try {
      res.status(200).json(await runDeletions(db, undefined, 25));
    } catch (err) {
      logger.error({ err }, "account-deletions: pass failed");
      res.status(500).json({ error: "Account deletions failed", code: "INTERNAL" });
    }
  },
);
