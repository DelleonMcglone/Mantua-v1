import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { errorText } from "../lib/error-text.ts";
import { alertSettingsOf } from "../lib/events/log-read.ts";
import { alertSettingsSchema } from "../lib/events/alert-settings.ts";
import { alertsOf, operatorView, saveAlertSettings } from "../lib/events/view-read.ts";
import { ensureUser } from "../lib/users.ts";
import { requireAuth } from "../middleware/auth.ts";
import { requireOpsAuth } from "../middleware/ops-auth.ts";
import { writeRateLimiter } from "../middleware/rate-limit.ts";

/**
 * Task 031 — the event monitor's in-app views. Read-only, apart from a
 * user saving alert settings (a new version; nothing is edited).
 *
 *   GET /api/ops/events            operator: recent events, what each triggered, alerts, runs and latency
 *   GET /api/alerts                the signed-in user's alerts (last 7 days)
 *   GET /api/alerts/settings       the signed-in user's alert settings and version
 *   PUT /api/alerts/settings       save them as a new version
 */
export const eventsRouter = Router();

const DAY = 86_400_000;
const fail = (res: Response, e: unknown) =>
  res.status(500).json({ error: errorText(e), code: "INTERNAL" });
const userOf = (req: Request) => ensureUser(req.privyUserId ?? "");

eventsRouter.get("/api/ops/events", requireOpsAuth, async (req: Request, res: Response) => {
  const hours = Math.min(Math.max(Number(req.query["hours"] ?? 48) || 48, 1), 24 * 14);
  try {
    res.json(await operatorView(db, Date.now() - hours * 3_600_000));
  } catch (e) {
    fail(res, e);
  }
});

eventsRouter.get("/api/alerts", requireAuth, async (req: Request, res: Response) => {
  try {
    res.json({ alerts: await alertsOf(db, await userOf(req), Date.now() - 7 * DAY) });
  } catch (e) {
    fail(res, e);
  }
});

eventsRouter.get("/api/alerts/settings", requireAuth, async (req: Request, res: Response) => {
  try {
    res.json(await alertSettingsOf(db, await userOf(req)));
  } catch (e) {
    fail(res, e);
  }
});

eventsRouter.put(
  "/api/alerts/settings",
  requireAuth,
  writeRateLimiter,
  async (req: Request, res: Response) => {
    const parsed = alertSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
        code: "BAD_REQUEST",
      });
      return;
    }
    try {
      const version = await saveAlertSettings(db, await userOf(req), parsed.data, Date.now());
      res.status(201).json({ version, settings: parsed.data });
    } catch (e) {
      fail(res, e);
    }
  },
);
