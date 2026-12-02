/**
 * Task 003 (D-155) — the before-and-after report in Markdown: baseline
 * bias with intervals, every version's scores and skill against the
 * market, per-band gaps, the overcorrection check, season stability, the
 * disagreement distribution, and the promotion verdicts. Pure.
 */

import { overcorrectedBands, type VersionResult } from "./favourites-eval.ts";
import type { StabilityRow } from "./favourites-stability.ts";
import { type MeanCi } from "../calibration/bootstrap.ts";

const f = (n: number | null | undefined, d = 4): string =>
  n === null || n === undefined ? "—" : n.toFixed(d);
const ci = (c: MeanCi | { lo: number; hi: number } | null | undefined, d = 4): string =>
  c ? `[${f(c.lo, d)}, ${f(c.hi, d)}]` : "—";
const pct = (n: number): string => `${(n * 100).toFixed(1)}%`;

export function renderBias(r: VersionResult): string {
  const out = [
    `| Band | n | Model on fav. | Market on fav. | Fav. won | Model − actual [95%] | Model − market [95%] | Market − actual [95%] |`,
    `| --- | --- | --- | --- | --- | --- | --- | --- |`,
  ];
  for (const b of r.bias)
    out.push(
      `| ${b.band} | ${String(b.n)} | ${f(b.meanModelFav, 3)} | ${f(b.meanMarketFav, 3)} | ${pct(b.actualFavRate)} | ${f(b.modelMinusActual.mean, 3)} ${ci(b.modelMinusActual.ci95, 3)} | ${f(b.modelMinusMarket.mean, 3)} ${ci(b.modelMinusMarket.ci95, 3)} | ${f(b.marketMinusActual.mean, 3)} ${ci(b.marketMinusActual.ci95, 3)} |`,
    );
  return out.join("\n");
}

export function renderComparison(results: readonly VersionResult[]): string {
  const out = [
    `| Version | n | Brier | Log loss | Slope [95%] | Intercept | ECE | BSS vs market | Δ Brier vs market [95%] | Δ Brier vs v_current [95%] | Δ log loss vs v_current [95%] |`,
    `| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |`,
  ];
  for (const r of results) {
    const e = r.evaluation;
    out.push(
      `| ${r.version.name} | ${String(e.n)} | ${f(e.overall.model.brier)} | ${f(e.overall.model.logLoss)} | ${f(r.slopeCi95?.mean, 3)} ${ci(r.slopeCi95, 2)} | ${f(e.calibration.model.fit?.intercept, 3)} | ${f(e.calibration.model.ece)} | ${f(e.overall.brierSkill, 3)} | ${f(e.significance.brier.mean)} ${ci(e.significance.brier.ci95)} | ${r.vsCurrent ? `${f(r.vsCurrent.brier?.mean)} ${ci(r.vsCurrent.brier)}` : "reference"} | ${r.vsCurrent ? `${f(r.vsCurrent.logLoss?.mean)} ${ci(r.vsCurrent.logLoss)}` : "reference"} |`,
    );
  }
  const m = results.length > 0 ? results[0].evaluation : null;
  if (m)
    out.push(
      `| market consensus | ${String(m.n)} | ${f(m.overall.market.brier)} | ${f(m.overall.market.logLoss)} | ${f(m.calibration.market.fit?.slope, 3)} | ${f(m.calibration.market.fit?.intercept, 3)} | ${f(m.calibration.market.ece)} | — | — | — | — |`,
    );
  return out.join("\n");
}

export function renderStability(rows: readonly StabilityRow[]): string {
  const seasons = rows[0]?.seasons.map((s) => s.season) ?? [];
  const out = [
    `| Version | ${seasons.map((s) => `${String(s)} Brier / slope`).join(" | ")} |`,
    `| --- | ${seasons.map(() => "---").join(" | ")} |`,
  ];
  for (const r of rows)
    out.push(
      `| ${r.version} | ${r.seasons.map((s) => `${f(s.brier)} / ${f(s.slope, 2)}`).join(" | ")} |`,
    );
  return out.join("\n");
}

export function renderDisagreement(results: readonly VersionResult[]): string {
  const out = [
    `| Version | Mean |model − market| | Underdog edges ≥ 0.10 (model's side won) | Favourite edges ≥ 0.10 (model's side won) |`,
    `| --- | --- | --- | --- |`,
  ];
  for (const r of results) {
    const d = r.disagreement;
    out.push(
      `| ${r.version.name} | ${f(d.meanAbsGap, 3)} | ${String(d.underdogEdges.n)} (${String(d.underdogEdges.modelSideWon)}) | ${String(d.favouriteEdges.n)} (${String(d.favouriteEdges.modelSideWon)}) |`,
    );
  }
  return out.join("\n");
}

export function renderPromotion(results: readonly VersionResult[]): string {
  const out = [
    `| Version | Ready for shadow mode | Failed conditions | Overcorrected bands |`,
    `| --- | --- | --- | --- |`,
  ];
  for (const r of results.slice(1)) {
    const over = overcorrectedBands(r.bias);
    out.push(
      `| ${r.version.name} | ${r.promotion.ready ? "yes" : "no"} | ${r.promotion.failed.join("; ") || "—"} | ${over.join(", ") || "none"} |`,
    );
  }
  return out.join("\n");
}
