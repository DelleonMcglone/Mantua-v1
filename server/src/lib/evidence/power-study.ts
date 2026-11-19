/**
 * Task 007 — the power study, from development seasons only (2021–2025,
 * walk-forward forecasts against the closing line). For every candidate
 * and decision time: the per-game standard deviation of (a) its own log
 * loss minus the market's and (b) the combination gain of a blend fitted
 * on 2021–2023 and applied to 2024–2025. The median of each σ across
 * candidates then gives, for a range of true improvements δ, the games
 * needed at α = 0.05 (and at a Bonferroni-strict α, the worst case the
 * FDR family can impose) with 80% power, and the smallest δ detectable
 * with the vault's and the prospective window's game counts. Pure.
 */

import { f, table } from "../calibration/md-kit.ts";
import { lossLog } from "../calibration/scores.ts";
import { combinationGain, fitCombination } from "./combination.ts";
import type { MarketRow } from "./encompassing.ts";
import { minDetectable, requiredN } from "./power.ts";

export interface SigmaLine {
  model: string;
  mode: string;
  n: number;
  pairedMean: number;
  pairedSd: number;
  gainN: number;
  gainMean: number | null;
  gainSd: number | null;
}

/** Sample standard deviation. */
export const sd = (xs: readonly number[]): number => {
  const m = xs.reduce((s, x) => s + x, 0) / xs.length;
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, xs.length - 1));
};

/** @param rows development rows with a market, seasons 2021–2025 */
export function sigmaLine(model: string, mode: string, rows: readonly MarketRow[]): SigmaLine {
  const paired = rows.map((r) => lossLog(r.model, r.y) - lossLog(r.market, r.y));
  const fit = fitCombination(rows.filter((r) => r.season <= 2023));
  const later = rows.filter((r) => r.season >= 2024);
  const gains = fit
    ? later.map((r) => combinationGain([r], fit, { seed: 1, resamples: 1 }).logLoss.mean)
    : [];
  return {
    model,
    mode,
    n: rows.length,
    pairedMean: paired.reduce((s, x) => s + x, 0) / Math.max(1, paired.length),
    pairedSd: sd(paired),
    gainN: gains.length,
    gainMean: gains.length ? gains.reduce((s, x) => s + x, 0) / gains.length : null,
    gainSd: gains.length > 1 ? sd(gains) : null,
  };
}

export const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export interface PowerPlan {
  sigma: number;
  deltas: number[];
  counts: { label: string; n: number }[];
  /** Tests in the verdict family, for the strict α. */
  family: number;
  sides: 1 | 2;
}

/** Games needed per δ, and the smallest detectable δ per game count, as Markdown. */
export function powerMd(title: string, p: PowerPlan): string {
  const strict = 0.05 / p.family;
  const need = (delta: number, alpha: number) =>
    requiredN({ sigma: p.sigma, delta, alpha, power: 0.8, sides: p.sides });
  const mde = (n: number, alpha: number) =>
    minDetectable({ sigma: p.sigma, n, alpha, power: 0.8, sides: p.sides });
  return [
    `**${title}** (σ per game ${f(p.sigma, 4)}, ${p.sides === 1 ? "one" : "two"}-sided, 80% power)`,
    ``,
    table(
      ["True improvement δ", "Games needed, α 0.05", `Games needed, α 0.05 / ${String(p.family)}`],
      p.deltas.map((d) => [f(d, 4), String(need(d, 0.05)), String(need(d, strict))]),
    ),
    ``,
    table(
      ["Games", "Smallest detectable δ, α 0.05", `… α 0.05 / ${String(p.family)}`],
      p.counts.map((c) => [
        `${c.label} (${String(c.n)})`,
        f(mde(c.n, 0.05), 4),
        f(mde(c.n, strict), 4),
      ]),
    ),
  ].join("\n");
}

/** Per-candidate σ table. */
export function sigmaMd(lines: readonly SigmaLine[]): string {
  return table(
    [
      "Candidate",
      "Decision",
      "Games",
      "Model − market log loss (mean)",
      "σ",
      "Combination gain 2024–25 (mean)",
      "σ",
    ],
    lines.map((l) => [
      l.model,
      l.mode,
      String(l.n),
      f(l.pairedMean),
      f(l.pairedSd),
      f(l.gainMean),
      f(l.gainSd),
    ]),
  );
}
