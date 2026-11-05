import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { logger } from "../lib/logger.ts";
import { requireOpsAuth } from "../middleware/ops-auth.ts";
import { buildVenueBenchmark } from "../lib/venues/venue-benchmark-read.ts";

/**
 * Task 101 (D-141) — the venue benchmark, operator-only.
 *
 *   GET /api/ops/venue-benchmark   Bearer MANTUA_OPS_KEY
 *
 * Comparison statistics about Mantua's own forecaster against the
 * Polymarket evaluation ledger, per checkpoint. Never public, never a
 * price: the report carries Brier differences, gaps and agreement rates,
 * not the venue's quotes (D-139 condition 2). Read-only.
 */
export const opsVenueBenchmarkRouter = Router();

opsVenueBenchmarkRouter.get(
  "/api/ops/venue-benchmark",
  requireOpsAuth,
  async (_req: Request, res: Response) => {
    try {
      res.json(await buildVenueBenchmark(db));
    } catch (err) {
      logger.error({ err }, "venue-benchmark: failed");
      res
        .status(500)
        .json({ error: "Venue benchmark unavailable", code: "VENUE_BENCHMARK_FAILED" });
    }
  },
);
