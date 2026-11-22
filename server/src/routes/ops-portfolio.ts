import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { audit } from "../lib/ledger/access.ts";
import { getBalances, getPositions } from "../lib/ledger/read.ts";
import type { AccountType } from "../lib/ledger/types.ts";
import { requireCronSecret } from "../middleware/cron-auth.ts";

/**
 * Task 022 — the operator's portfolio reads. Authenticated like the other
 * operator endpoints (Bearer CRON_SECRET); never public. The account type
 * is required, so paper and live are never returned together, and every
 * read of live account data is written to the audit log before it is
 * answered. Read-only: nothing here places an order or moves money.
 *
 *   GET /api/ops/portfolio/balances?type=paper|live&as_of=<unix ms>
 *   GET /api/ops/portfolio/positions?type=paper|live&as_of=<unix ms>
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
  requireCronSecret,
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
  requireCronSecret,
  async (req: Request, res: Response) => {
    const q = query(req, res);
    if (!q) return;
    await audit(db, "operator", q.type, "read positions", { asOf: q.asOf });
    const { info: _info, ...body } = await getPositions(db, q.type, q.asOf);
    res.setHeader("Cache-Control", "no-store");
    res.json(body);
  },
);
