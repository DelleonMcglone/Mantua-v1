/**
 * Task 010 — the shadow evaluation's shared constants and input shape:
 * the two decision times (live-store key, label, ledger checkpoint), the
 * candidates recorded in the forecast ledger rather than the live store,
 * a Task 007 vault line, and everything the evaluation reads. Types and
 * constants only.
 */

import type { StoredForecast, StoredOutcome } from "../calibration/live.ts";
import type { ScoredRecord } from "../forecast/scoring.ts";
import type { RunLogRow } from "./shadow-ops.ts";
import type { Opts } from "./shadow-stats.ts";
import type { LifecycleEvent } from "./types.ts";

export const DECISIONS = [
  { key: "report", label: "kickoff − 24 h", checkpoint: "t24" },
  { key: "inactives", label: "kickoff − 1 h", checkpoint: "t1" },
] as const;
export const LEDGER_MODELS: ReadonlySet<string> = new Set(["shadow-elo"]);

export interface VaultLine {
  model: string;
  mode: string;
  scorecard: { slope: { ci: [number, number] | null } };
  paired: { logLoss: { mean: number } };
}

export interface ShadowInput {
  slot: string;
  events: readonly LifecycleEvent[];
  forecasts: readonly StoredForecast[];
  outcomes: readonly StoredOutcome[];
  ledger: readonly ScoredRecord[];
  log: readonly RunLogRow[];
  market: Record<"report" | "inactives", ReadonlyMap<string, number>>;
  close: ReadonlyMap<string, number>;
  vault: readonly VaultLine[];
  nowMs: number;
  opts: Opts;
}
