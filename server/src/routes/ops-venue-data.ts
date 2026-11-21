import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { logger } from "../lib/logger.ts";
import { requireOpsAuth } from "../middleware/ops-auth.ts";
import { buildCoverage } from "../lib/venue-data/coverage-read.ts";
import { renderCoverage } from "../lib/venue-data/coverage-render.ts";
import {
  parseAsOf,
  parseDay,
  parseId,
  parseTake,
  type Parsed,
} from "../lib/venue-data/ops-params.ts";
import { getMarket } from "../lib/venue-data/read.ts";
import { getCrossVenue } from "../lib/venue-data/read-cross-venue.ts";
import { getExecutablePrice } from "../lib/venue-data/read-executable.ts";
import { reviewQueueByTemplate } from "../lib/venue-data/review-read.ts";

/**
 * Task 012 (D-164) — the venue data, operator-only (D-139 condition 2).
 * Every route needs `Authorization: Bearer MANTUA_OPS_KEY`; none is public,
 * none trades. Read-only.
 *
 *   GET /api/ops/venue-data/market?gameId=&asOf=        cross-venue view + contracts
 *   GET /api/ops/venue-data/executable?contractId=&side=&size=&asOf=
 *   GET /api/ops/venue-data/review-queue                the owner's queue by template
 *   GET /api/ops/venue-data/coverage?date=&format=md    the daily coverage report
 */
export interface OpsVenueDataDeps {
  now: () => number;
  crossVenue: (gameId: string, asOf: number) => Promise<unknown>;
  market: (gameId: string, asOf: number) => Promise<unknown>;
  executable: (
    contractId: string,
    side: "buy" | "sell",
    size: number,
    asOf: number,
  ) => Promise<unknown>;
  review: () => Promise<unknown>;
  coverage: (dayStart: number) => Promise<Parameters<typeof renderCoverage>[0]>;
}

const DEFAULT_DEPS: OpsVenueDataDeps = {
  now: () => Date.now(),
  crossVenue: (g, t) => getCrossVenue(db, g, t),
  market: (g, t) => getMarket(db, g, t),
  executable: (c, s, n, t) => getExecutablePrice(db, c, s, n, t),
  review: () => reviewQueueByTemplate(db, "polymarket"),
  coverage: (d) => buildCoverage(db, "polymarket", d),
};

/** Send 400 for the first invalid parameter; true when all are valid. */
function valid(res: Response, ...ps: Parsed<unknown>[]): boolean {
  for (const p of ps) {
    if (!p.ok) {
      res.status(400).json({ error: p.error, code: "BAD_PARAMS" });
      return false;
    }
  }
  return true;
}

function handle(name: string, fn: (req: Request, res: Response) => Promise<void>) {
  return async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (err) {
      logger.error({ err }, `venue-data ${name}: failed`);
      res.status(500).json({ error: "Venue data unavailable", code: "VENUE_DATA_FAILED" });
    }
  };
}

/** @param deps the reads (injectable for tests) */
export function createOpsVenueDataRouter(deps: OpsVenueDataDeps = DEFAULT_DEPS): Router {
  const r = Router();
  r.get(
    "/api/ops/venue-data/market",
    requireOpsAuth,
    handle("market", async (req, res) => {
      const gameId = parseId(req.query["gameId"], "gameId");
      const asOf = parseAsOf(req.query["asOf"], deps.now());
      if (!valid(res, gameId, asOf) || !gameId.ok || !asOf.ok) return;
      const view = await deps.crossVenue(gameId.value, asOf.value);
      if (view === null) {
        res.status(404).json({ error: "Unknown game", code: "UNKNOWN_GAME" });
        return;
      }
      res.json({ crossVenue: view, market: await deps.market(gameId.value, asOf.value) });
    }),
  );
  r.get(
    "/api/ops/venue-data/executable",
    requireOpsAuth,
    handle("executable", async (req, res) => {
      const id = parseId(req.query["contractId"], "contractId");
      const take = parseTake({ side: req.query["side"], size: req.query["size"] });
      const asOf = parseAsOf(req.query["asOf"], deps.now());
      if (!valid(res, id, take, asOf) || !id.ok || !take.ok || !asOf.ok) return;
      const v = await deps.executable(id.value, take.value.side, take.value.size, asOf.value);
      if (v === null) res.status(404).json({ error: "Unknown contract", code: "UNKNOWN_CONTRACT" });
      else res.json(v);
    }),
  );
  r.get(
    "/api/ops/venue-data/review-queue",
    requireOpsAuth,
    handle("review", async (_req, res) => {
      res.json({ templates: await deps.review() });
    }),
  );
  r.get(
    "/api/ops/venue-data/coverage",
    requireOpsAuth,
    handle("coverage", async (req, res) => {
      const day = parseDay(req.query["date"], deps.now());
      if (!valid(res, day) || !day.ok) return;
      const report = await deps.coverage(day.value);
      if (req.query["format"] === "md") res.type("text/markdown").send(renderCoverage(report));
      else res.json(report);
    }),
  );
  return r;
}
