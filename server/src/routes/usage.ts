/**
 * Homepage and agent UX spec, P2 — anonymous usage counts.
 *
 *   POST /api/usage      public; one event from the fixed list
 *   GET  /api/ops/usage  owner (Bearer CRON_SECRET); counts over `?days=`
 *
 * The write is anonymous by design: only the event's name, phone or
 * desktop and an optional elapsed time are read from the body, and nothing
 * is taken from the request itself (no IP, user agent, cookie or session).
 * Stored only while the owner's USAGE_EVENTS switch is "1"; otherwise the
 * event is accepted and dropped. The answer is always an empty 204, so a
 * page never waits on or reacts to it. 60 a minute per IP, on top of the
 * global limiter.
 */
import { Router, type Request, type Response } from "express";
import { gte } from "drizzle-orm";
import { db } from "../db/client.ts";
import { usageEvents } from "../db/schema/usage-events.ts";
import { env } from "../env.ts";
import { logger } from "../lib/logger.ts";
import { parseUsageEvent, summarizeUsage, type UsageEvent } from "../lib/usage/usage-core.ts";
import { requireCronSecret } from "../middleware/cron-auth.ts";
import { usageRateLimiter } from "../middleware/rate-limit.ts";

export interface UsageDeps {
  enabled: () => boolean;
  save: (event: UsageEvent) => Promise<void>;
}

export function createUsageRouter(overrides: Partial<UsageDeps> = {}): Router {
  const deps: UsageDeps = {
    enabled: () => env.USAGE_EVENTS === "1",
    save: async (event) => {
      await db.insert(usageEvents).values(event);
    },
    ...overrides,
  };
  const router = Router();
  router.post("/api/usage", usageRateLimiter, async (req: Request, res: Response) => {
    const event = parseUsageEvent(req.body);
    if (!event) {
      res.status(400).json({ error: "Not a usage event.", code: "BAD_REQUEST" });
      return;
    }
    if (deps.enabled()) {
      try {
        await deps.save(event);
      } catch (err) {
        // A lost count is not the visitor's problem.
        logger.warn({ err }, "usage event not stored");
      }
    }
    res.status(204).end();
  });
  return router;
}

export const usageRouter = createUsageRouter();

export interface UsageSummaryDeps {
  since: (from: Date) => Promise<{ name: string; surface: string; elapsedMs: number | null }[]>;
  now: () => Date;
}

export function createUsageSummaryRouter(overrides: Partial<UsageSummaryDeps> = {}): Router {
  const deps: UsageSummaryDeps = {
    since: (from) =>
      db
        .select({
          name: usageEvents.name,
          surface: usageEvents.surface,
          elapsedMs: usageEvents.elapsedMs,
        })
        .from(usageEvents)
        .where(gte(usageEvents.createdAt, from)),
    now: () => new Date(),
    ...overrides,
  };
  const router = Router();
  router.get("/api/ops/usage", requireCronSecret, async (req: Request, res: Response) => {
    const asked = Number(req.query.days ?? 30);
    if (!Number.isInteger(asked) || asked < 1 || asked > 365) {
      res.status(400).json({ error: "days is a whole number from 1 to 365.", code: "BAD_REQUEST" });
      return;
    }
    try {
      const from = new Date(deps.now().getTime() - asked * 86_400_000);
      res.json(summarizeUsage(await deps.since(from), asked));
    } catch (err) {
      logger.warn({ err }, "usage summary failed");
      res.status(500).json({ error: "Could not read usage.", code: "INTERNAL" });
    }
  });
  return router;
}

export const usageSummaryRouter = createUsageSummaryRouter();
