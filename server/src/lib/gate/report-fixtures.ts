/**
 * Task 011 — shared test fixtures for the Stage 1 report tests: a small
 * vault run (two lines, four segment cells) and one look-ahead exclusion.
 */

import type { Exclusion } from "./exclusions.ts";
import type { VaultLine, VaultRun } from "./report-types.ts";

const SRC = { runId: "vault-x", path: "benchmarks/vault-x/run.json" };

const line = (model: string, mode: string, verdict: string, paired = 0.02): VaultLine => ({
  model,
  kind: "specialist",
  mode,
  coverage: { withMarket: 890 },
  encompassing: { modelCoef: 0.05, ci: [-0.3, 0.4] },
  gain: { logLoss: { mean: 0.001, ci: [-0.001, 0.004] } },
  paired: { n: 890, logLoss: { mean: paired, ci: [paired - 0.01, paired + 0.01] } },
  adjusted: { q: { encompassing: 0.7, gain: 0.9, paired: 0.04 }, verdict },
  scorecard: { n: 1000, brier: { value: 0.22 }, slope: { value: 1.02, ci: [0.84, 1.25] } },
});

const cell = (model: string, reading: string, value = "50–60") => ({
  model,
  mode: "kickoff − 1 h",
  segment: "favourite band (market)",
  value,
  n: reading === "too few games" ? 20 : 215,
  gain: reading === "too few games" ? null : { mean: 0.002, p: 0.8, q: 0.9 },
  paired: reading === "too few games" ? null : { mean: 0.03, p: 0.001, q: 0.03 },
  reading,
});

export const RUN: VaultRun = {
  ...SRC,
  minN: 200,
  lines: [
    line("elo", "kickoff − 24 h", "market is more reliable"),
    line("qb", "kickoff − 1 h", "market is more reliable", 0.0123456),
  ],
  segmentMap: [
    cell("elo", "market more reliable"),
    cell("qb", "market more reliable", "60–70"),
    cell("elo", "too few games", "80+"),
    cell("elo", "—", "70–80"),
  ],
};
export const EXCL: Exclusion[] = [
  { model: "qb", mode: "kickoff − 1 h", reason: "look-ahead: recorded starters" },
];
