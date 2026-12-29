import { waitUntil } from "@vercel/functions";
import { Router, type NextFunction, type Request, type Response } from "express";
import type { ZodType } from "zod";
import { db } from "../db/client.ts";
import { capabilityOn } from "../lib/capabilities.ts";
import { followConfirm, followRefresh } from "../lib/decisions/follow.ts";
import { errorText } from "../lib/error-text.ts";
import { logger } from "../lib/logger.ts";
import { confirmPaperOrder } from "../lib/preview/confirm.ts";
import { abandonPreview, createPreview, refreshPreview } from "../lib/preview/create.ts";
import { currentOf } from "../lib/preview/current-read.ts";
import { validity } from "../lib/preview/freeze.ts";
import { measureVenueOf } from "../lib/preview/measure-venue.ts";
import { recordChange } from "../lib/preview/portfolio-change-activity.ts";
import { portfolioChangeOf, type SentPreview } from "../lib/preview/portfolio-change.ts";
import { recordRouting } from "../lib/preview/routing-activity.ts";
import { runRouting, storedRouting } from "../lib/preview/routing.ts";
import { previewSettingsAt, readPreviewSettings } from "../lib/preview/settings.ts";
import { decisionsOf, getPreview } from "../lib/preview/store.ts";
import type { Preview } from "../lib/preview/types.ts";
import { requireOpsAuth } from "../middleware/ops-auth.ts";
import { confirmSchema, createSchema, refreshSchema } from "./ops-preview-schema.ts";

/**
 * Task 028 — the trade preview API, behind the operator key
 * (`MANTUA_OPS_KEY`), like the other operator endpoints: venue data is
 * operator-only (D-139). Paper accounts only; there is no live option.
 *
 *   POST /api/ops/preview                 create_preview {contractId, accountId, kind, limitPrice?, size?} → Preview
 *   GET  /api/ops/preview/:id             the stored preview, its decisions and whether it is valid now
 *   POST /api/ops/preview/:id/refresh     refresh_preview {size?, limitPrice?, kind?} → the new Preview, with what changed
 *   POST /api/ops/preview/:id/confirm     confirm_paper_order {side, size, limitPrice, totalCostUsd, maxLossUsd, acknowledgePass?}
 *   POST /api/ops/preview/:id/abandon     record that the preview was left
 *
 * Plan B2, with PORTFOLIO_INTEL=operator: a preview is sent with one more
 * field, `portfolioChange: { status: "pending" }`, never recorded, and the
 * screen then asks for the change itself, so the preview is not held back
 * (`lib/preview/portfolio-change.ts`). Off, neither exists.
 *
 *   GET  /api/ops/preview/:id/portfolio-change   also leaves one line on /ops/events
 *
 * Plan B3, with EXEC_SIM_ROUTING=operator: the simulated routing of a
 * confirmed preview (`lib/preview/routing.ts`), and `simulatedRouting: true`
 * beside a confirmation and a confirmed preview. Off, neither path is found.
 *
 *   POST /api/ops/preview/:id/routing     run it once, or give the run there is
 *   GET  /api/ops/preview/:id/routing     the stored run, or null
 */
export const opsPreviewRouter = Router();

function body<T>(schema: ZodType<T>, req: Request, res: Response): T | null {
  const r = schema.safeParse(req.body);
  if (r.success) return r.data;
  res.status(400).json({
    error: r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
    code: "BAD_REQUEST",
  });
  return null;
}
const changeOn = (): boolean => capabilityOn("PORTFOLIO_INTEL", "operator");
/** The preview as it is sent: itself, or with word that its portfolio change can be asked for. */
const sent = (p: Preview): SentPreview =>
  changeOn() ? { ...p, portfolioChange: { status: "pending" } } : p;
/** What tells the page that simulated routing can be asked for; nothing when the switch is off. */
const routing = (confirmed: boolean): { simulatedRouting?: true } =>
  confirmed && capabilityOn("EXEC_SIM_ROUTING", "operator") ? { simulatedRouting: true } : {};
/**
 * Off: this path is passed over, so the operator gets the answer any unknown
 * path gets. The key is checked before it: every operator path refuses a
 * caller without one (`security-audit.test.ts`, V01), this one also when off.
 */
const ifRouting = (_req: Request, _res: Response, next: NextFunction): void => {
  if (capabilityOn("EXEC_SIM_ROUTING", "operator")) next();
  else next("route");
};
const id = (req: Request): string => String(req.params["id"]);
const fail = (res: Response, e: unknown) => {
  const msg = errorText(e);
  const status = /^unknown /.test(msg)
    ? 404
    : /already|must be/.test(msg)
      ? 409
      : /settings in force|order book is busy/.test(msg)
        ? 503
        : 500;
  res.status(status).json({
    error: msg,
    code: status === 404 ? "NOT_FOUND" : status === 409 ? "CONFLICT" : "ERROR",
  });
};
/** A run that failed: logged here, and a fixed text for the page. Asking again finishes or repeats it. */
const failRouting = (res: Response, e: unknown): void => {
  logger.error({ err: e }, "simulated routing failed");
  res.status(500).json({
    error: "the simulated run failed: ask again, a run that started is finished and not repeated",
    code: "ERROR",
  });
};

opsPreviewRouter.post("/api/ops/preview", requireOpsAuth, async (req: Request, res: Response) => {
  const b = body(createSchema, req, res);
  if (!b) return;
  try {
    res.setHeader("Cache-Control", "no-store");
    // before the preview's moment, so that its 60 seconds and its prices start after the slow reads
    await measureVenueOf(db, b.contractId);
    res.status(201).json(sent(await createPreview(db, { ...b, side: "yes" }, Date.now())));
  } catch (e) {
    fail(res, e);
  }
});

opsPreviewRouter.get(
  "/api/ops/preview/:id",
  requireOpsAuth,
  async (req: Request, res: Response) => {
    const s = await getPreview(db, id(req));
    if (!s) {
      res.status(404).json({ error: `unknown trade preview ${id(req)}`, code: "NOT_FOUND" });
      return;
    }
    const now = Date.now();
    const tolerance = previewSettingsAt(readPreviewSettings(), s.preview.createdAt).settings
      .priceTolerance;
    const current = await currentOf(
      db,
      s.preview.input.contractId,
      s.preview.input.size,
      now,
      id(req),
    );
    const decisions = await decisionsOf(db, id(req));
    res.setHeader("Cache-Control", "no-store");
    res.json({
      preview: sent(s.preview),
      decisions,
      validity: validity(s.frozen, current, tolerance),
      ...routing(decisions.at(0)?.decision === "confirmed"),
    });
  },
);

opsPreviewRouter.get(
  "/api/ops/preview/:id/portfolio-change",
  requireOpsAuth,
  // off, this is a path that does not exist
  (_req: Request, _res: Response, next: NextFunction) => {
    next(changeOn() ? undefined : "route");
  },
  async (req: Request, res: Response) => {
    const gone = new AbortController();
    res.on("close", () => {
      gone.abort();
    });
    try {
      const change = await portfolioChangeOf(
        db,
        async (one) => (await getPreview(one, id(req)))?.preview ?? null,
        { signal: gone.signal },
      );
      if (!change) {
        res.status(404).json({ error: `unknown trade preview ${id(req)}`, code: "NOT_FOUND" });
        return;
      }
      res.setHeader("Cache-Control", "no-store");
      const left = gone.signal.aborted; // before the answer: it closes the response too
      res.json(change);
      // its line on /ops/events; the answer does not wait for it, and nobody saw one after leaving
      if (!left) waitUntil(recordChange(db, id(req), change, Date.now()));
    } catch (e) {
      fail(res, e);
    }
  },
);

opsPreviewRouter.post(
  "/api/ops/preview/:id/refresh",
  requireOpsAuth,
  async (req: Request, res: Response) => {
    const b = body(refreshSchema, req, res);
    if (!b) return;
    try {
      const edits = Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined));
      const old = await getPreview(db, id(req));
      if (old) await measureVenueOf(db, old.preview.input.contractId);
      const now = Date.now();
      const p = await refreshPreview(db, id(req), edits, now);
      // Task 033: the decision that made the old preview follows the new one
      await followRefresh(db, id(req), { id: p.id, size: p.input.size, call: p.call }, now);
      res.status(201).json(sent(p));
    } catch (e) {
      fail(res, e);
    }
  },
);

opsPreviewRouter.post(
  "/api/ops/preview/:id/confirm",
  requireOpsAuth,
  async (req: Request, res: Response) => {
    const b = body(confirmSchema, req, res);
    if (!b) return;
    const { acknowledgePass, ...rest } = b;
    const now = Date.now();
    try {
      const r = await confirmPaperOrder(
        db,
        id(req),
        { ...rest, ...(acknowledgePass === undefined ? {} : { acknowledgePass }) },
        now,
      );
      // Task 033: an order placed from a decision's preview joins its timeline
      await followConfirm(db, id(req), r, now);
      const status =
        r.status === "placed" || r.status === "rejected" ? 201 : r.status === "blocked" ? 422 : 409;
      res.status(status).json({ ...r, ...routing(status === 201) });
    } catch (e) {
      fail(res, e);
    }
  },
);

opsPreviewRouter.post(
  "/api/ops/preview/:id/abandon",
  requireOpsAuth,
  async (req: Request, res: Response) => {
    try {
      await abandonPreview(db, id(req), Date.now());
      res.json({ abandoned: id(req) });
    } catch (e) {
      fail(res, e);
    }
  },
);

opsPreviewRouter.post(
  "/api/ops/preview/:id/routing",
  requireOpsAuth,
  ifRouting,
  async (req: Request, res: Response) => {
    try {
      res.setHeader("Cache-Control", "no-store");
      const r = await runRouting(db, id(req), capabilityOn("MARKET_INTEL", "operator"));
      if (r.status === "ran") res.json({ run: r.run });
      else
        res.status(r.status === "unknown" ? 404 : r.status === "busy" ? 503 : 409).json({
          error: r.reason,
          code: r.status === "unknown" ? "NOT_FOUND" : r.status === "busy" ? "BUSY" : "CONFLICT",
        });
      // its line on /ops/events; the answer does not wait for it
      waitUntil(recordRouting(db, id(req), r, Date.now()));
    } catch (e) {
      failRouting(res, e);
    }
  },
);

opsPreviewRouter.get(
  "/api/ops/preview/:id/routing",
  requireOpsAuth,
  ifRouting,
  async (req: Request, res: Response) => {
    try {
      res.setHeader("Cache-Control", "no-store");
      const r = await storedRouting(db, id(req));
      if (r) res.json(r);
      else res.status(404).json({ error: `unknown trade preview ${id(req)}`, code: "NOT_FOUND" });
    } catch (e) {
      failRouting(res, e);
    }
  },
);
