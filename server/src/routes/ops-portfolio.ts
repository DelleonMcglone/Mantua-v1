import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { audit } from "../lib/ledger/access.ts";
import { getBalances, getPositions } from "../lib/ledger/read.ts";
import { getExposure, getPortfolioRisk } from "../lib/exposure/get-exposure.ts";
import { ALLOCATION_KEYS } from "../lib/exposure/types.ts";
import type { AccountType } from "../lib/ledger/types.ts";
import { getPnl } from "../lib/pnl/get-pnl.ts";
import { GROUP_KEYS } from "../lib/pnl/group.ts";
import type { PeriodKind } from "../lib/pnl/periods.ts";
import { requireOpsAuth } from "../middleware/ops-auth.ts";

/**
 * Task 022 — the operator's portfolio reads. Behind the operator key
 * (Bearer MANTUA_OPS_KEY), as the other operator pages' endpoints; never public. The account type
 * is required, so paper and live are never returned together, and every
 * read of live account data is written to the audit log before it is
 * answered. Read-only: nothing here places an order or moves money.
 *
 *   GET /api/ops/portfolio/balances?type=paper|live&as_of=<unix ms>
 *   GET /api/ops/portfolio/positions?type=paper|live&as_of=<unix ms>
 *   GET /api/ops/portfolio/exposure?type=paper|live&as_of=<unix ms>&group_by=<key>
 *   GET /api/ops/portfolio/risk?type=paper|live&as_of=<unix ms>&correlated=true|false
 *   GET /api/ops/portfolio/pnl?type=paper|live&period=day|nfl_week|season|all&group_by=<key>&as_of=<unix ms>&mark=exit|mid
 */
export const opsPortfolioRouter = Router();

function query(req: Request, res: Response): { type: AccountType; asOf: number } | null {
  const type = req.query["type"];
  const raw = req.query["as_of"];
  const asOf = typeof raw === "string" && raw !== "" ? Number(raw) : Date.now();
  if ((type !== "paper" && type !== "live") || !Number.isFinite(asOf)) {
    res.status(400).json({
      error: "type must be paper or live, and as_of a time in unix ms.",
      code: "BAD_REQUEST",
    });
    return null;
  }
  return { type, asOf };
}

opsPortfolioRouter.get(
  "/api/ops/portfolio/balances",
  requireOpsAuth,
  async (req: Request, res: Response) => {
    const q = query(req, res);
    if (!q) return;
    await audit(db, "operator", q.type, "read balances", { asOf: q.asOf });
    res.setHeader("Cache-Control", "no-store");
    res.json(await getBalances(db, q.type, q.asOf));
  },
);

opsPortfolioRouter.get(
  "/api/ops/portfolio/positions",
  requireOpsAuth,
  async (req: Request, res: Response) => {
    const q = query(req, res);
    if (!q) return;
    await audit(db, "operator", q.type, "read positions", { asOf: q.asOf });
    const { info: _info, ...body } = await getPositions(db, q.type, q.asOf);
    res.setHeader("Cache-Control", "no-store");
    res.json(body);
  },
);

const PERIODS: readonly string[] = ["day", "nfl_week", "season", "all"];

/** Task 023 — `get_pnl`. Every result names the account type, the lot method and the mark method. */
opsPortfolioRouter.get(
  "/api/ops/portfolio/pnl",
  requireOpsAuth,
  async (req: Request, res: Response) => {
    const q = query(req, res);
    if (!q) return;
    const raw = req.query["period"];
    const period = typeof raw === "string" ? raw : "all";
    const by = GROUP_KEYS.find((k) => k === req.query["group_by"]) ?? null;
    const mark = req.query["mark"] === "mid" ? "mid" : "exit";
    if (!PERIODS.includes(period)) {
      res
        .status(400)
        .json({ error: "period must be day, nfl_week, season or all.", code: "BAD_REQUEST" });
      return;
    }
    await audit(db, "operator", q.type, "read P&L", { asOf: q.asOf, period });
    const { states: _states, ...body } = await getPnl(
      db,
      q.type,
      period as PeriodKind,
      by,
      q.asOf,
      mark,
    );
    res.setHeader("Cache-Control", "no-store");
    res.json(body);
  },
);

/** Task 024 — `get_exposure`. States paper or live, the as_of time and the correlation model version. */
opsPortfolioRouter.get(
  "/api/ops/portfolio/exposure",
  requireOpsAuth,
  async (req: Request, res: Response) => {
    const q = query(req, res);
    if (!q) return;
    const by = ALLOCATION_KEYS.find((k) => k === req.query["group_by"]) ?? null;
    await audit(db, "operator", q.type, "read exposure", { asOf: q.asOf });
    res.setHeader("Cache-Control", "no-store");
    res.json(await getExposure(db, q.type, q.asOf, by));
  },
);

/** Task 024 — `get_portfolio_risk`, with the correlation model or, for comparison, without. */
opsPortfolioRouter.get(
  "/api/ops/portfolio/risk",
  requireOpsAuth,
  async (req: Request, res: Response) => {
    const q = query(req, res);
    if (!q) return;
    await audit(db, "operator", q.type, "read portfolio risk", { asOf: q.asOf });
    res.setHeader("Cache-Control", "no-store");
    res.json(await getPortfolioRisk(db, q.type, q.asOf, req.query["correlated"] !== "false"));
  },
);
