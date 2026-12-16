import { clvSliceReport, type ClvSliceReport } from "../lib/forecast/clv-slices.ts";
import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { logger } from "../lib/logger.ts";
import { sharedCache } from "../lib/shared-cache.ts";
import { requireCronSecret } from "../middleware/cron-auth.ts";
import { forecastsCsv, readScoredRecords } from "../lib/forecast/calibration-read.ts";
import { hitlReport, type HitlReport } from "../lib/forecast/hitl.ts";
import { homeGapReport, homeViews, type HomeGapReport } from "../lib/forecast/home-gap.ts";
import { candidateGrid, type CandidateGrid } from "../lib/forecast/calibration-blend.ts";
import { clvReport, type ClvReport } from "../lib/forecast/clv.ts";
import { simulateTrades, type SimReport } from "../lib/forecast/trade-sim.ts";
import {
  coverageReport,
  type CoverageReport,
  type ResolvedGame,
} from "../lib/forecast/coverage.ts";
import { confidenceReport, type ConfidenceReport } from "../lib/forecast/confidence.ts";
import { readResolvedGames } from "../lib/forecast/coverage-read.ts";
import {
  CHECKPOINT_SOURCE,
  EVALUATION_SOURCES,
  SHADOW_SOURCES,
  shadowReport,
  type ShadowModelReport,
} from "../lib/forecast/team-strength/shadow-report.ts";
import { autonomyReadiness, type ReadinessReport } from "../lib/forecast/autonomy-readiness.ts";
import { isScoreable, type ScoredRecord } from "../lib/forecast/scoring.ts";
import { sliceReport, uniqueViews, type SliceReport } from "../lib/forecast/slices.ts";

/**
 * Task 077 — the calibration view (public, like the agent's public ledger)
 * and the ledger export (owner, Bearer CRON_SECRET).
 *
 *   GET /api/calibration        scores and slices over the whole ledger
 *   GET /api/ops/forecasts.csv  every record, for posting results publicly
 */
/** `?from=YYYY-MM-DD&to=YYYY-MM-DD` → a UTC window on kickoff, or null, or "invalid". */
export function kickoffWindow(
  from: unknown,
  to: unknown,
): { from: Date; to: Date } | null | "invalid" {
  if (from === undefined && to === undefined) return null;
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (typeof from !== "string" || !day.test(from)) return "invalid";
  if (to !== undefined && (typeof to !== "string" || !day.test(to))) return "invalid";
  const start = new Date(`${from}T00:00:00Z`);
  const end =
    to === undefined ? new Date(start.getTime() + 86_400_000) : new Date(`${to}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start)
    return "invalid";
  return { from: start, to: end };
}

export interface CalibrationReport extends SliceReport {
  generatedAt: number;
  /** Task 081 — the home-team gap and the paired comparison with the book. */
  homeGap: HomeGapReport;
  /** Task 082 — log-odds shrinkage candidates, scored chronologically; off in production. */
  calibrationCandidates: CandidateGrid;
  /** Task 083 — signed closing-line value, executable vs reference-only. */
  clv: ClvReport;
  /** Track C1 — CLV by league, horizon, probability band and model, week-resampled intervals. */
  clvSlices: ClvSliceReport;
  /** Task 083 — historical simulation on executable pool quotes only; nothing executed. */
  tradeSimulation: SimReport;
  /** Task 087 — shadow models paired with the legacy view, against the predeclared criteria. */
  shadow: ShadowModelReport[];
  totals: {
    records: number;
    views: number;
    scoreable: number;
    pending: number;
    voided: number;
    afterKickoff: number;
    /** Task 089 — outcome rows whose closing reference was captured at or after kickoff and replaced at read time. */
    closingCapturedAfterKickoff: number;
    /** Task 090 — shadow-model rows, counted here and scored only in `shadow`. */
    shadowRows: number;
    /** Task 103 — legacy checkpoint rows, counted here and used only by the shadow pairing. */
    checkpointRows: number;
  };
  hitl: HitlReport;
  readiness: ReadinessReport;
  /** Task 104 — resolved games against the ledger; absent when the games were not read. */
  coverage?: CoverageReport;
  /** Task 108 — does the legacy model sit too close to 50%? Legacy rows only. */
  confidence: ConfidenceReport;
}

export const CALIBRATION_CACHE_MS = 60_000;

export function buildCalibrationReport(
  all: readonly ScoredRecord[],
  now: number = Date.now(),
  resolvedGames?: readonly ResolvedGame[],
): CalibrationReport {
  // Task 090 — shadow rows (Task 087) are forecasts too, but of another
  // model: they are scored in `shadow` and nowhere else, so the legacy
  // slices, the home-gap pairing, CLV, the simulation and the autonomy
  // rules read only the legacy model's rows. Task 103 — the scheduled
  // legacy checkpoint rows are evaluation rows too: they feed the shadow
  // pairing and nothing a trading gate reads.
  const records = all.filter((r) => !EVALUATION_SOURCES.has(r.source));
  const slices = sliceReport(records);
  return {
    generatedAt: now,
    totals: {
      records: records.length,
      views: uniqueViews(records).length,
      scoreable: records.filter(isScoreable).length,
      pending: records.filter((r) => r.outcome === null && !r.voided).length,
      voided: records.filter((r) => r.voided).length,
      afterKickoff: records.filter((r) => r.afterKickoff).length,
      closingCapturedAfterKickoff: records.filter((r) => r.closingCapturedAfterKickoff).length,
      shadowRows: all.filter((r) => SHADOW_SOURCES.has(r.source)).length,
      checkpointRows: all.filter((r) => r.source === CHECKPOINT_SOURCE).length,
    },
    ...slices,
    homeGap: homeGapReport(records),
    // Task 082 — the shrinkage candidates on the ledger's own pairs
    // (forecast-time book line), chronological half split. Read-only.
    calibrationCandidates: candidateGrid(
      homeViews(records)
        .filter((v): v is typeof v & { bookHomeBps: number } => v.bookHomeBps !== null)
        .map((v) => ({
          at: v.eventStartsAt.getTime(),
          pIndependent: v.agentHomeBps / 10_000,
          pMarket: v.bookHomeBps / 10_000,
          y: v.homeWon,
        })),
    ),
    clv: clvReport(records),
    // Track C1 — CLV by league, horizon, probability band and model version,
    // week-resampled intervals and missing-quote counts. Supporting evidence only.
    clvSlices: clvSliceReport(records, { resamples: 500 }),
    tradeSimulation: simulateTrades(records).report,
    shadow: shadowReport(all),
    hitl: hitlReport(records),
    readiness: autonomyReadiness(slices.all, slices.byLeague),
    confidence: confidenceReport(records),
    ...(resolvedGames ? { coverage: coverageReport(resolvedGames, all) } : {}),
  };
}

export interface CalibrationDeps {
  read: () => Promise<ScoredRecord[]>;
  /** Task 104 — the resolved games the coverage block counts against. */
  readResolvedGames: () => Promise<ResolvedGame[]>;
}

export function createCalibrationRouter(overrides: Partial<CalibrationDeps> = {}): Router {
  const deps: CalibrationDeps = {
    read: () => readScoredRecords(db),
    readResolvedGames: () => readResolvedGames(db),
    ...overrides,
  };
  const router = Router();

  router.get("/api/calibration", async (req: Request, res: Response) => {
    // Task 081 — an optional kickoff-date window (UTC, [from, to)) so one
    // slate can be reproduced: ?from=2026-11-01&to=2026-11-02.
    const window = kickoffWindow(req.query["from"], req.query["to"]);
    if (window === "invalid") {
      res.status(400).json({ error: "from/to must be YYYY-MM-DD", code: "BAD_REQUEST" });
      return;
    }
    try {
      const body = await sharedCache.getOrCompute(
        `calibration:v3:${window ? `${window.from.toISOString()}-${window.to.toISOString()}` : "all"}`,
        CALIBRATION_CACHE_MS,
        async () => {
          const [all, games] = await Promise.all([deps.read(), deps.readResolvedGames()]);
          const records = window
            ? all.filter((r) => r.eventStartsAt >= window.from && r.eventStartsAt < window.to)
            : all;
          const resolved = window
            ? games.filter((g) => g.startsAt >= window.from && g.startsAt < window.to)
            : games;
          return buildCalibrationReport(records, Date.now(), resolved);
        },
      );
      res.setHeader("Cache-Control", "public, max-age=60");
      res.json(body);
    } catch (err) {
      logger.warn({ err }, "calibration report failed");
      res.status(500).json({ error: "Failed to build the calibration report", code: "INTERNAL" });
    }
  });

  router.get("/api/ops/forecasts.csv", requireCronSecret, async (_req: Request, res: Response) => {
    try {
      const rows = await deps.read();
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="mantua-forecasts.csv"');
      res.send(forecastsCsv(rows));
    } catch (err) {
      logger.warn({ err }, "forecast export failed");
      res.status(500).json({ error: "Failed to export the forecast ledger", code: "INTERNAL" });
    }
  });

  return router;
}

export const calibrationRouter = createCalibrationRouter();
