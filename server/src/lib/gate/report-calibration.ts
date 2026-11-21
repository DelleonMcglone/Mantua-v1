/**
 * Task 011 — the calibration section of the Stage 1 report: the vault
 * scorecards (2006–2009), the development scorecards (Task 006, 2021–2025)
 * and the Task 003 favourite bands before and after the fix. A result
 * that uses an excluded input shows its verdict only. Pure.
 */

import { excludedBy, type Exclusion } from "./exclusions.ts";
import { count, est, link, num, table, WITHHELD } from "./report-format.ts";
import type { Source, VaultRun } from "./report-types.ts";

export interface DevCalibration extends Source {
  comparison: {
    forecaster: string;
    kind: string;
    decision: string;
    seasons: string;
    n: number;
    brier: number;
    deltaBrierVsMarket: { mean: number; lo: number; hi: number } | null;
    slope: number;
    slopeCi: [number, number];
    verdict: string;
  }[];
}

interface Band {
  band: string;
  n: number;
  modelMinusActual: { mean: number; ci95: { lo: number; hi: number } };
}

export interface Favourites extends Source {
  results: {
    version: { name: string };
    bias: Band[];
    slopeCi95: { mean: number; lo: number; hi: number };
    promotion: { ready: boolean; failed: string[] };
  }[];
}

function vaultTable(run: VaultRun, excl: readonly Exclusion[]): string {
  const rows = run.lines.map((l, i) => {
    const w = (s: string) => (excludedBy(excl, l.model, l.mode) ? WITHHELD : s);
    const s = l.scorecard;
    return [
      l.model,
      l.mode,
      count(s.n),
      w(num(s.brier.value)),
      w(est(s.slope.value, ...s.slope.ci, 2)),
      s.verdict?.verdict ?? "—",
      link(run, `lines[${String(i)}].scorecard`),
    ];
  });
  return table(
    [
      "Model",
      "Decision",
      "Games",
      "Brier",
      "Calibration slope [95%] (1 = calibrated)",
      "Verdict",
      "Source",
    ],
    rows,
  );
}

function devTable(dev: DevCalibration, excl: readonly Exclusion[]): string {
  const rows = dev.comparison.map((r, i) => {
    const w = (s: string) => (excludedBy(excl, r.forecaster, r.decision) ? WITHHELD : s);
    const d = r.deltaBrierVsMarket;
    return [
      r.forecaster,
      r.kind,
      r.decision,
      r.seasons,
      count(r.n),
      w(num(r.brier)),
      w(d ? est(d.mean, d.lo, d.hi) : "—"),
      w(est(r.slope, ...r.slopeCi, 2)),
      r.verdict,
      link(dev, `comparison[${String(i)}]`),
    ];
  });
  return table(
    [
      "Forecaster",
      "Kind",
      "Decision",
      "Seasons",
      "Games",
      "Brier",
      "Brier − market [95%]",
      "Slope [95%]",
      "Verdict",
      "Source",
    ],
    rows,
  );
}

function favouritesTable(f: Favourites): string {
  const rows = f.results.flatMap((r, i) =>
    r.bias.map((b, j) => [
      r.version.name,
      b.band,
      count(b.n),
      est(b.modelMinusActual.mean, b.modelMinusActual.ci95.lo, b.modelMinusActual.ci95.hi, 3),
      r.promotion.ready ? "meets the bias rule" : r.promotion.failed.join("; "),
      link(f, `results[${String(i)}].bias[${String(j)}]`),
    ]),
  );
  return table(
    [
      "Version",
      "Favourite band",
      "Games",
      "Model − actual favourite win rate [95%]",
      "Task 003 promotion rule",
      "Source",
    ],
    rows,
  );
}

export function calibrationSection(
  vault: VaultRun | null,
  dev: DevCalibration | null,
  fav: Favourites | null,
  excl: readonly Exclusion[],
): string {
  return [
    "## Calibration",
    vault ? `### On the vault (2006–2009, unseen)\n\n${vaultTable(vault, excl)}` : "",
    dev
      ? `### In development (Task 006 scorecards; a positive Brier difference means worse than the market)\n\n${devTable(dev, excl)}`
      : "",
    fav
      ? `### Task 003 favourite bands, held-out 2025 at kickoff − 1 h\n\n${favouritesTable(fav)}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
