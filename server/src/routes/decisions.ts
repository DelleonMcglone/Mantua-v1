import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { db } from "../db/client.ts";
import { assistantSettingsAt, defaultAccount } from "../lib/assistant/conversation.ts";
import { monitorView } from "../lib/decisions/monitor.ts";
import { nextStep, statusOf } from "../lib/decisions/state.ts";
import { RUNNABLE, runStep } from "../lib/decisions/steps.ts";
import { getDecision, openDecision, recentDecisions, stepsOf } from "../lib/decisions/store.ts";
import { windowStart } from "../lib/decisions/timing.ts";
import { decisionView } from "../lib/decisions/view.ts";
import { errorText } from "../lib/error-text.ts";
import { requireOpsAuth } from "../middleware/ops-auth.ts";

/**
 * Task 033 — the connected flow's API, behind the operator key like the
 * other analytics endpoints. The UI and the assistant read and write the
 * same decisions, so either can pick up where the other left off.
 *
 *   POST /api/ops/decisions              {gameId, contractId?, side?, origin, conversationId?} → open or resume
 *   GET  /api/ops/decisions?hours=168    recent decisions with status and next step
 *   GET  /api/ops/decisions/:id          the decision's view: timeline, latest, next, previews, orders, position
 *   POST /api/ops/decisions/:id/steps    {kind, contractId?} → run one step, then the view
 *   GET  /api/ops/decisions/:id/monitor  position, P&L, exposure, risk, events, wait, thesis checklist, review
 */
export const decisionsRouter = Router();

const gameId = z.string().regex(/^\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}$/);
const contractId = z.string().min(1).max(120);
const openSchema = z
  .object({
    gameId,
    contractId: contractId.nullable().default(null),
    side: z.enum(["yes", "no"]).nullable().default(null),
    origin: z.enum(["slate", "opportunity", "alert", "watchlist", "chat", "position"]),
    conversationId: z.string().min(1).max(40).nullable().default(null),
  })
  .strict();
const stepSchema = z
  .object({ kind: z.enum(RUNNABLE), contractId: contractId.nullable().default(null) })
  .strict();

const bad = (res: Response, e: z.ZodError) =>
  res.status(400).json({
    error: e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
    code: "BAD_REQUEST",
  });
const id = (req: Request) => String(req.params["id"]);

decisionsRouter.post("/api/ops/decisions", requireOpsAuth, async (req: Request, res: Response) => {
  const p = openSchema.safeParse(req.body);
  if (!p.success) return void bad(res, p.error);
  const now = Date.now();
  const o = await openDecision(db, p.data, now);
  res.status(o.resumed ? 200 : 201).json({
    resumed: o.resumed,
    view: await decisionView(db, o.decision.id, now),
  });
});

decisionsRouter.get("/api/ops/decisions", requireOpsAuth, async (req: Request, res: Response) => {
  const hours = z.coerce
    .number()
    .int()
    .min(1)
    .max(2_160)
    .default(168)
    .safeParse(req.query["hours"]);
  if (!hours.success) return void bad(res, hours.error);
  const now = Date.now();
  const list = [];
  for (const d of await recentDecisions(db, windowStart(now, hours.data))) {
    const steps = await stepsOf(db, d.id);
    list.push({
      ...d,
      createdAt: new Date(d.createdMs).toISOString(),
      status: statusOf(steps),
      next: nextStep(steps),
      last: steps.at(-1)?.summary ?? null,
    });
  }
  res.json({ decisions: list, account: "paper" });
});

decisionsRouter.get(
  "/api/ops/decisions/:id",
  requireOpsAuth,
  async (req: Request, res: Response) => {
    const v = await decisionView(db, id(req), Date.now());
    if (!v) return void res.status(404).json({ error: "no such decision", code: "NOT_FOUND" });
    res.json(v);
  },
);

decisionsRouter.post(
  "/api/ops/decisions/:id/steps",
  requireOpsAuth,
  async (req: Request, res: Response) => {
    const p = stepSchema.safeParse(req.body);
    if (!p.success) return void bad(res, p.error);
    const d = await getDecision(db, id(req));
    if (!d) return void res.status(404).json({ error: "no such decision", code: "NOT_FOUND" });
    const now = Date.now();
    try {
      const accountId = await defaultAccount(db, assistantSettingsAt(now));
      const r = await runStep(db, d, p.data.kind, p.data.contractId, {
        now,
        actor: "user",
        accountId,
      });
      if (!r.ok) return void res.status(409).json({ error: r.reason, code: "NEEDS_CONTRACT" });
      res.status(201).json({ result: r.result, view: await decisionView(db, d.id, now) });
    } catch (e) {
      res.status(503).json({ error: errorText(e), code: "UNAVAILABLE" });
    }
  },
);

decisionsRouter.get(
  "/api/ops/decisions/:id/monitor",
  requireOpsAuth,
  async (req: Request, res: Response) => {
    const m = await monitorView(db, id(req), Date.now());
    if (!m) return void res.status(404).json({ error: "no such decision", code: "NOT_FOUND" });
    res.json(m);
  },
);
