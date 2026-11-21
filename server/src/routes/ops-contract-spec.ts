import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { logger } from "../lib/logger.ts";
import { requireOpsAuth } from "../middleware/ops-auth.ts";
import { completeness } from "../lib/contract-spec/completeness.ts";
import { readSettlementHistory } from "../lib/contract-spec/settlement-store.ts";
import { getSpec, specsAwaitingReview } from "../lib/contract-spec/store.ts";
import { summarize } from "../lib/contract-spec/summary.ts";
import type { SpecRow } from "../lib/contract-spec/spec-sync.ts";
import { parseAsOf, parseId } from "../lib/venue-data/ops-params.ts";

/**
 * Task 013 — contract specifications, operator-only (Bearer MANTUA_OPS_KEY).
 * Read-only.
 *
 *   GET /api/ops/contract-spec?contractId=&asOf=   the spec in force, its completeness and summary
 *   GET /api/ops/contract-spec/review              versions whose rules text changed, with the diff
 *   GET /api/ops/contract-spec/settlements         settlement history per venue
 */
export interface OpsContractSpecDeps {
  now: () => number;
  spec: (contractId: string, asOf: number) => Promise<SpecRow | null>;
  review: () => ReturnType<typeof specsAwaitingReview>;
  history: () => ReturnType<typeof readSettlementHistory>;
}

const DEFAULT_DEPS: OpsContractSpecDeps = {
  now: () => Date.now(),
  spec: (id, asOf) => getSpec(db, id, asOf),
  review: () => specsAwaitingReview(db),
  history: () => readSettlementHistory(db),
};

function handle(name: string, fn: (req: Request, res: Response) => Promise<void>) {
  return async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (err) {
      logger.error({ err }, `contract-spec ${name}: failed`);
      res.status(500).json({ error: "Contract specs unavailable", code: "CONTRACT_SPEC_FAILED" });
    }
  };
}

/** @param deps the reads (injectable for tests) */
export function createOpsContractSpecRouter(deps: OpsContractSpecDeps = DEFAULT_DEPS): Router {
  const r = Router();
  r.get(
    "/api/ops/contract-spec",
    requireOpsAuth,
    handle("spec", async (req, res) => {
      const id = parseId(req.query["contractId"], "contractId");
      const asOf = parseAsOf(req.query["asOf"], deps.now());
      if (!id.ok || !asOf.ok) {
        res
          .status(400)
          .json({ error: !id.ok ? id.error : !asOf.ok ? asOf.error : "", code: "BAD_PARAMS" });
        return;
      }
      const row = await deps.spec(id.value, asOf.value);
      if (!row) {
        res.status(404).json({ error: "No spec in force at as_of", code: "NO_SPEC" });
        return;
      }
      res.json({
        version: row.version,
        validFrom: row.validFrom,
        reviewStatus: row.reviewStatus,
        completeness: completeness(row.spec),
        summary: summarize(row.spec),
        spec: row.spec,
      });
    }),
  );
  r.get(
    "/api/ops/contract-spec/review",
    requireOpsAuth,
    handle("review", async (_req, res) => {
      res.json({
        versions: (await deps.review()).map((v) => ({
          contractId: v.contractId,
          version: v.version,
          validFrom: v.validFrom,
          diff: v.diff,
        })),
      });
    }),
  );
  r.get(
    "/api/ops/contract-spec/settlements",
    requireOpsAuth,
    handle("settlements", async (_req, res) => {
      res.json({ venues: await deps.history() });
    }),
  );
  return r;
}
