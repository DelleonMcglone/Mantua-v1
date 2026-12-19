/**
 * Review F-8 follow-up — the halt watchdog on its own route.
 *
 * The watchdog also runs inside live-sync, after the feed ingest and the
 * keeper. A live-sync tick that times out or throws early skips it. This
 * route runs it alone, so it can be scheduled on its own (a Vercel daily
 * cron as a backstop; cron-job.org every few minutes is the owner's
 * setting). It answers 500 when a finished pool was left unpaused, so the
 * scheduler's own failure notice is a second alert channel that does not
 * depend on our logs.
 */
import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { ARC_CHAIN_ID } from "../lib/chains.ts";
import { logger } from "../lib/logger.ts";
import { logWatchdogAlert, runHaltWatchdog } from "../lib/sports/halt-watchdog.ts";
import { requireCronSecret } from "../middleware/cron-auth.ts";
import { HALT_WATCHDOG_HEARTBEAT, recordHeartbeat } from "../lib/ops/heartbeat.ts";

export const cronHaltWatchdogRouter = Router();

cronHaltWatchdogRouter.get(
  "/api/cron/halt-watchdog",
  requireCronSecret,
  async (_req: Request, res: Response) => {
    try {
      // Any alert (blocked with unpaused pools, or a failed read or pause)
      // fails the route.
      let alerts = 0;
      const result = await runHaltWatchdog(db, ARC_CHAIN_ID, {
        alert: (a) => {
          alerts += 1;
          logWatchdogAlert(a);
        },
      });
      const ok = alerts === 0;
      // Dead-man's switch: only a real run (not "disabled …") counts as
      // success, so a watchdog that cannot act pages like one that stopped.
      await recordHeartbeat(db, HALT_WATCHDOG_HEARTBEAT, ok && typeof result === "object", {
        via: "route",
        alerts,
        result,
      }).catch((err: unknown) => {
        logger.error({ err }, "halt watchdog: heartbeat write failed");
      });
      res.status(ok ? 200 : 500).json({ ok, alerts, result });
    } catch (err) {
      logger.error({ err }, "halt watchdog route failed");
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  },
);
