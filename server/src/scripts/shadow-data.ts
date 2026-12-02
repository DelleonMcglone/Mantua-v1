/**
 * Task 010 — everything the weekly shadow report reads, read-only: the
 * lifecycle log, the live forecasts and outcomes (Task 006 store), the
 * shadow run log, the forecast ledger's scored records (shadow Elo and the
 * production estimator's checkpoint views), and the Odds API consensus at
 * each decision time and at the close for every live game. Evaluation and
 * monitoring code only (the isolation test allows scripts/).
 */

import type { DB } from "../db/client.ts";
import { loadConsensus } from "../lib/benchmark/consensus-read.ts";
import type { StoredForecast, StoredOutcome } from "../lib/calibration/live.ts";
import { readForecasts, readOutcomes } from "../lib/calibration/live-store.ts";
import { readScoredRecords } from "../lib/forecast/calibration-read.ts";
import type { ScoredRecord } from "../lib/forecast/scoring.ts";
import type { RunLogRow } from "../lib/lifecycle/shadow-ops.ts";
import { readEvents, readRuns } from "../lib/lifecycle/store.ts";
import type { LifecycleEvent } from "../lib/lifecycle/types.ts";
import { closingConsensus, consensusAsOf } from "../lib/odds/as-of.ts";

const H = 3_600_000;

export interface ShadowData {
  events: LifecycleEvent[];
  forecasts: StoredForecast[];
  outcomes: StoredOutcome[];
  log: RunLogRow[];
  ledger: ScoredRecord[];
  /** decision ("report" / "inactives") → game id → consensus at that decision time. */
  market: Record<"report" | "inactives", Map<string, number>>;
  close: Map<string, number>;
  consensusVersion: string;
}

export async function loadShadowData(db: DB, slot: string): Promise<ShadowData> {
  const [events, forecasts, outcomes, runs, ledger] = await Promise.all([
    readEvents(db, slot),
    readForecasts(db),
    readOutcomes(db),
    readRuns(db, new Date(0)),
    readScoredRecords(db),
  ]);
  const kick = new Map(forecasts.map((f) => [f.gameId, f.kickoffMs]));
  const { loader, version } = await loadConsensus(db, [...kick.keys()]);
  const market = { report: new Map<string, number>(), inactives: new Map<string, number>() };
  const close = new Map<string, number>();
  for (const [id, k] of kick) {
    const pts = await loader(id);
    const a = consensusAsOf(pts, k - 24 * H);
    const b = consensusAsOf(pts, k - H);
    const c = closingConsensus(pts);
    if (a) market.report.set(id, a.homeProb);
    if (b) market.inactives.set(id, b.homeProb);
    if (c) close.set(id, c.homeProb);
  }
  return {
    events,
    forecasts,
    outcomes,
    log: runs.map((r) => ({ ...r, model: r.model, decision: r.decision })),
    ledger: ledger.filter((r) => r.league === "nfl" || r.league === null),
    market,
    close,
    consensusVersion: version,
  };
}
