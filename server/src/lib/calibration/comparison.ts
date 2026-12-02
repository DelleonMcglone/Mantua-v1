/**
 * Task 006 — every scorecard side by side. One row per (forecaster,
 * decision time, source), ranked by the mean per-game Brier difference to
 * the market on the same games (negative: better than the market), rows
 * without a market comparison last. Each row says how many games it rests
 * on, since game sets differ between forecasters; the paired difference is
 * the like-for-like measure. Backtest and live rows are never merged. Pure.
 */

import { ci, f, mci, table } from "./md-kit.ts";
import type { Scorecard } from "./scorecard-types.ts";

export interface ComparisonRow {
  forecaster: string;
  kind: string;
  decision: string;
  source: string;
  seasons: string;
  n: number;
  brier: number | null;
  logLoss: number | null;
  deltaBrierVsMarket: { mean: number; lo: number; hi: number } | null;
  marketGames: number;
  brierSkillVsBaseRate: number | null;
  auc: number | null;
  ece: number | null;
  eceQuantile: number | null;
  slope: number | null;
  slopeCi: [number, number] | null;
  spiegelhalterP: number | null;
  verdict: string;
  drift: boolean;
}

const span = (s: readonly number[]) =>
  s.length > 1 ? `${String(s[0])}–${String(s[s.length - 1])}` : s.map(String).join("");

/** @returns one row per scorecard, best paired Brier difference to the market first */
export function comparisonRows(cards: readonly Scorecard[]): ComparisonRow[] {
  return cards
    .map((c) => ({
      forecaster: c.meta.forecaster,
      kind: c.meta.kind,
      decision: c.meta.decision,
      source: c.meta.source,
      seasons: span(c.meta.seasons),
      n: c.n,
      brier: c.brier.value,
      logLoss: c.logLoss.value,
      deltaBrierVsMarket: c.skill.market.deltaBrier,
      marketGames: c.skill.market.n,
      brierSkillVsBaseRate: c.skill.baseRate.brierSkill,
      auc: c.auc.value,
      ece: c.reliability.fixed.ece.value,
      eceQuantile: c.reliability.quantile.ece.value,
      slope: c.slope.value,
      slopeCi: c.slope.ci,
      spiegelhalterP: c.spiegelhalter?.p ?? null,
      verdict: c.verdict.verdict,
      drift: c.rolling.drift.alert,
    }))
    .sort(
      (a, b) => (a.deltaBrierVsMarket?.mean ?? Infinity) - (b.deltaBrierVsMarket?.mean ?? Infinity),
    );
}

/** The comparison rows as a Markdown table. */
export function comparisonMd(rows: readonly ComparisonRow[]): string {
  return table(
    [
      "Forecaster",
      "Kind",
      "Decision",
      "Source",
      "Seasons",
      "Games",
      "Brier",
      "Log loss",
      "Δ Brier vs market [95%] (games)",
      "Brier skill vs base rate",
      "AUC",
      "ECE fixed",
      "ECE equal-count",
      "Slope [95%]",
      "Spiegelhalter p",
      "Verdict",
      "Drift",
    ],
    rows.map((r) => [
      r.forecaster,
      r.kind,
      r.decision,
      r.source,
      r.seasons,
      String(r.n),
      f(r.brier),
      f(r.logLoss),
      r.deltaBrierVsMarket ? `${mci(r.deltaBrierVsMarket)} (${String(r.marketGames)})` : "—",
      f(r.brierSkillVsBaseRate, 3),
      f(r.auc, 3),
      f(r.ece),
      f(r.eceQuantile),
      `${f(r.slope, 2)} ${ci(r.slopeCi, 2)}`,
      f(r.spiegelhalterP, 3),
      r.verdict,
      r.drift ? "alert" : "—",
    ]),
  );
}
