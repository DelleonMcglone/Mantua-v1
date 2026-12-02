/**
 * Task 007 — the evidence report's tables: verdicts with raw and
 * FDR-adjusted p-values, coverage, calibration, playoffs (described only)
 * and the economic check (labelled illustrative). The segment map has its
 * own file. Pure.
 */

import { ci, f, pct, table } from "../calibration/md-kit.ts";
import type { BetResult } from "./economic.ts";
import type { EvalLine } from "./evaluate.ts";
import type { Adjusted } from "./family.ts";

const d = (s: { mean: number; ci: [number, number] } | undefined, k = 4) =>
  s ? `${f(s.mean, k)} ${ci(s.ci, k)}` : "—";

/** The verdict table: one row per candidate and decision time. */
export function verdictTable(lines: readonly EvalLine[], adj: readonly Adjusted[]): string {
  return table(
    [
      "Candidate",
      "Decision",
      "Games tested",
      "Model coefficient beyond market [95%]",
      "p / q",
      "Combination gain, log loss [95%]",
      "p / q",
      "Combination gain, Brier [95%]",
      "Model − market, log loss [95%]",
      "p / q (two-sided)",
      "Verdict",
    ],
    lines.map((l, i) => {
      const a = adj[i];
      return [
        l.model,
        l.mode,
        String(l.encompassing?.n ?? 0),
        l.encompassing ? `${f(l.encompassing.modelCoef, 3)} ${ci(l.encompassing.ci, 3)}` : "—",
        `${f(a.raw.encompassing, 3)} / ${f(a.q.encompassing, 3)}`,
        d(l.gain?.logLoss),
        `${f(a.raw.gain, 3)} / ${f(a.q.gain, 3)}`,
        d(l.gain?.brier),
        d(l.paired?.logLoss),
        `${f(a.raw.paired, 3)} / ${f(a.q.paired, 3)}`,
        `**${a.verdict}**`,
      ];
    }),
  );
}

/** Coverage and calibration of each candidate on the tested games. */
export function coverageTable(lines: readonly EvalLine[]): string {
  return table(
    [
      "Candidate",
      "Decision",
      "Scored games",
      "Forecast",
      "With market",
      "Brier",
      "Log loss",
      "ECE",
      "Slope [95%]",
      "Calibration verdict",
    ],
    lines.map((l) => {
      const s = l.scorecard;
      return [
        l.model,
        l.mode,
        String(l.coverage.games),
        String(l.coverage.forecast),
        String(l.coverage.withMarket),
        f(s.brier.value),
        f(s.logLoss.value),
        f(s.reliability.fixed.ece.value),
        `${f(s.slope.value, 2)} ${ci(s.slope.ci, 2)}`,
        s.verdict.verdict,
      ];
    }),
  );
}

/** Playoff games, described only. */
export function playoffTable(lines: readonly EvalLine[]): string {
  return table(
    [
      "Candidate",
      "Decision",
      "Playoff games with market",
      "Model − market, log loss [95%]",
      "Model − market, Brier [95%]",
    ],
    lines.map((l) => [
      l.model,
      l.mode,
      String(l.playoffs.n),
      d(l.playoffs.paired?.logLoss),
      d(l.playoffs.paired?.brier),
    ]),
  );
}

/** The economic check, one row per candidate and fee. */
export function economicTable(
  rows: readonly { model: string; fee: number; r: BetResult }[],
): string {
  return table(
    [
      "Candidate",
      "Fee on winnings",
      "Games",
      "Bets",
      "Hit rate",
      "Profit (units)",
      "Return per unit staked [95%]",
    ],
    rows.map(({ model, fee, r }) => [
      model,
      pct(fee),
      String(r.games),
      String(r.bets),
      pct(r.hitRate),
      f(r.profit, 1),
      r.roi === null
        ? "—"
        : `${pct(r.roi)} ${r.roiCi ? `[${pct(r.roiCi[0])}, ${pct(r.roiCi[1])}]` : ""}`,
    ]),
  );
}
