/**
 * D-191 item 6 — a signed-in person deletes their own account.
 *
 * GET    /api/account/deletion  the open request, if any
 * POST   /api/account/deletion  { confirm: "DELETE" } schedule it
 * DELETE /api/account/deletion  change one's mind before it starts
 *
 * The account is always the session's own: no id is read from the request.
 */
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { db } from "../db/client.ts";
import { BLOCKERS, GRACE_DAYS, type Blocker } from "../lib/account-deletion/rules.ts";
import { checkAccount } from "../lib/account-deletion/run.ts";
import {
  cancel,
  openRequest,
  schedule,
  type DeletionRequest,
} from "../lib/account-deletion/store.ts";
import { logger } from "../lib/logger.ts";
import { ensureUser } from "../lib/users.ts";
import { requireAuth } from "../middleware/auth.ts";
import { writeRateLimiter } from "../middleware/rate-limit.ts";

type Open = Pick<DeletionRequest, "status" | "requestedAt" | "executeAfter" | "blockers">;

export interface AccountDeletionDeps {
  ensureUser: (privyUserId: string) => Promise<string>;
  open: (userId: string) => Promise<Open | null>;
  blockers: (userId: string) => Promise<Blocker[]>;
  schedule: (userId: string) => Promise<Open>;
  cancel: (userId: string) => Promise<boolean>;
}

const explain = (codes: readonly Blocker[]) =>
  codes.map((code) => ({ code, message: BLOCKERS[code] }));

const view = (r: Open | null) => ({
  graceDays: GRACE_DAYS,
  request: r && {
    status: r.status,
    requestedAt: r.requestedAt.toISOString(),
    deletesAfter: r.executeAfter.toISOString(),
    waitingFor: explain(r.blockers as Blocker[]),
  },
});

export function createAccountDeletionRouter(overrides: Partial<AccountDeletionDeps> = {}): Router {
  const deps: AccountDeletionDeps = {
    ensureUser,
    open: (id) => openRequest(db, id),
    blockers: async (id) => (await checkAccount(db, id)).blockers,
    schedule: (id) => schedule(db, id),
    cancel: (id) => cancel(db, id),
    ...overrides,
  };
  const router = Router();
  const handle =
    (work: (userId: string, req: Request, res: Response) => Promise<void>) =>
    async (req: Request, res: Response) => {
      res.setHeader("Cache-Control", "no-store");
      try {
        await work(await deps.ensureUser(req.privyUserId ?? ""), req, res);
      } catch (err) {
        logger.error({ err }, "account deletion: request failed");
        res.status(500).json({ error: "Something went wrong. Try again.", code: "INTERNAL" });
      }
    };

  router.get(
    "/api/account/deletion",
    requireAuth,
    handle(async (userId, _req, res) => {
      res.json(view(await deps.open(userId)));
    }),
  );

  router.post(
    "/api/account/deletion",
    requireAuth,
    writeRateLimiter,
    handle(async (userId, req, res) => {
      if (!z.object({ confirm: z.literal("DELETE") }).safeParse(req.body).success) {
        res.status(400).json({ error: "Type DELETE to confirm.", code: "BAD_REQUEST" });
        return;
      }
      const existing = await deps.open(userId);
      if (existing) {
        res.json(view(existing));
        return;
      }
      const blockers = await deps.blockers(userId);
      if (blockers.length > 0) {
        res.status(409).json({
          error: blockers.map((b) => BLOCKERS[b]).join(" "),
          code: "NOT_READY",
          details: explain(blockers),
        });
        return;
      }
      res.status(201).json(view(await deps.schedule(userId)));
    }),
  );

  router.delete(
    "/api/account/deletion",
    requireAuth,
    writeRateLimiter,
    handle(async (userId, _req, res) => {
      if (!(await deps.cancel(userId)) && (await deps.open(userId))) {
        res.status(409).json({
          error: "The deletion has started and can no longer be cancelled.",
          code: "ALREADY_STARTED",
        });
        return;
      }
      res.json(view(null));
    }),
  );
  return router;
}

export const accountDeletionRouter = createAccountDeletionRouter();
