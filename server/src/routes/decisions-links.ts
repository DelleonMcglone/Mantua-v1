import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { db } from "../db/client.ts";
import { decisionOfPreview, decisionsOnContract } from "../lib/decisions/links.ts";
import { stepTimings } from "../lib/decisions/timing-read.ts";
import { windowStart } from "../lib/decisions/timing.ts";
import { slateRows, watchlistView } from "../lib/decisions/slate.ts";
import { watch } from "../lib/decisions/watchlist.ts";
import { requireOpsAuth } from "../middleware/ops-auth.ts";

/**
 * Task 033 — the watchlist and the links back to decisions, behind the
 * operator key.
 *
 *   GET  /api/ops/watchlist                          what is on it now, with each entry's call and events
 *   GET  /api/ops/decisions/slate                    this week's contracts and calls, to open a decision from
 *   POST /api/ops/watchlist                          {action, gameId, contractId?}
 *   GET  /api/ops/decisions/by-contract/:contractId  decisions on a position's contract, newest first
 *   GET  /api/ops/decisions/by-preview/:previewId    the decision that made a preview
 *   GET  /api/ops/decisions/timing?hours=168          step durations: 95th percentile per kind vs target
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
  res.json({ watchlist: await watchlistView(db, Date.now()) });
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
    res.status(201).json({ watchlist: await watchlistView(db, Date.now()) });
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

decisionLinksRouter.get(
  "/api/ops/decisions/timing",
  requireOpsAuth,
  async (req: Request, res: Response) => {
    const h = z.coerce.number().int().min(1).max(2_160).default(168).safeParse(req.query["hours"]);
    if (!h.success) {
      res.status(400).json({ error: "hours: 1 to 2160", code: "BAD_REQUEST" });
      return;
    }
    res.json(await stepTimings(db, windowStart(Date.now(), h.data)));
  },
);

decisionLinksRouter.get(
  "/api/ops/decisions/slate",
  requireOpsAuth,
  async (_req: Request, res: Response) => {
    res.json(await slateRows(db, Date.now()));
  },
);
