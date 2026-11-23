import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { db } from "../db/client.ts";
import { decisionOfPreview, decisionsOnContract } from "../lib/decisions/links.ts";
import { watch, watchlistNow } from "../lib/decisions/watchlist.ts";
import { requireOpsAuth } from "../middleware/ops-auth.ts";

/**
 * Task 033 — the watchlist and the links back to decisions, behind the
 * operator key.
 *
 *   GET  /api/ops/watchlist                          what is on it now
 *   POST /api/ops/watchlist                          {action, gameId, contractId?}
 *   GET  /api/ops/decisions/by-contract/:contractId  decisions on a position's contract, newest first
 *   GET  /api/ops/decisions/by-preview/:previewId    the decision that made a preview
 */
export const decisionLinksRouter = Router();

const watchSchema = z
  .object({
    action: z.enum(["add", "remove"]),
    gameId: z.string().regex(/^\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}$/),
    contractId: z.string().min(1).max(120).nullable().default(null),
  })
  .strict();

decisionLinksRouter.get("/api/ops/watchlist", requireOpsAuth, async (_req, res: Response) => {
  res.json({ watchlist: await watchlistNow(db) });
});

decisionLinksRouter.post(
  "/api/ops/watchlist",
  requireOpsAuth,
  async (req: Request, res: Response) => {
    const p = watchSchema.safeParse(req.body);
    if (!p.success) {
      res.status(400).json({
        error: p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
        code: "BAD_REQUEST",
      });
      return;
    }
    await watch(db, p.data.action, p.data.gameId, p.data.contractId, Date.now());
    res.status(201).json({ watchlist: await watchlistNow(db) });
  },
);

decisionLinksRouter.get(
  "/api/ops/decisions/by-contract/:contractId",
  requireOpsAuth,
  async (req: Request, res: Response) => {
    res.json({ decisionIds: await decisionsOnContract(db, String(req.params["contractId"])) });
  },
);

decisionLinksRouter.get(
  "/api/ops/decisions/by-preview/:previewId",
  requireOpsAuth,
  async (req: Request, res: Response) => {
    res.json({ decisionId: await decisionOfPreview(db, String(req.params["previewId"])) });
  },
);
