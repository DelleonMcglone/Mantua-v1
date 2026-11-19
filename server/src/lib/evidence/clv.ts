/**
 * Task 007 — closing line value: does the market later move toward the
 * model? For each game, the model's disagreement with the market at the
 * decision time, d = logit(model) − logit(market at decision), and the
 * market's move to the close, m = logit(close) − logit(market at
 * decision). An ordinary least-squares slope of m on d above 0 means the
 * line moves toward the model, i.e. the model saw something the market
 * priced in later. Reported with its standard error, a 95% interval, a
 * one-sided p-value (H1: slope > 0) and the share of moved lines that
 * moved toward the model. It needs no outcomes, so far fewer games than
 * the outcome tests. Pure.
 */

import { logit } from "../calibration/logistic.ts";
import { normalCdf } from "../calibration/spiegelhalter.ts";

export interface ClvRow {
  pModel: number;
  pDecision: number;
  pClose: number;
}

export interface Clv {
  n: number;
  slope: number;
  se: number;
  ci: [number, number];
  p: number;
  /** Among games where both the model disagreed and the line moved: share that moved toward the model. */
  towardShare: number | null;
  moved: number;
}

/** @returns null below three games or with no spread in disagreement */
export function clvTest(rows: readonly ClvRow[]): Clv | null {
  const n = rows.length;
  if (n < 3) return null;
  const d = rows.map((r) => logit(r.pModel) - logit(r.pDecision));
  const m = rows.map((r) => logit(r.pClose) - logit(r.pDecision));
  const md = d.reduce((s, x) => s + x, 0) / n;
  const mm = m.reduce((s, x) => s + x, 0) / n;
  const sxx = d.reduce((s, x) => s + (x - md) ** 2, 0);
  if (sxx === 0) return null;
  const slope = d.reduce((s, x, i) => s + (x - md) * (m[i] - mm), 0) / sxx;
  const rss = d.reduce((s, x, i) => s + (m[i] - mm - slope * (x - md)) ** 2, 0);
  const se = Math.sqrt(rss / (n - 2) / sxx);
  const both = d.map((x, i) => [x, m[i]] as const).filter(([x, y]) => x !== 0 && y !== 0);
  const toward = both.filter(([x, y]) => Math.sign(x) === Math.sign(y)).length;
  return {
    n,
    slope,
    se,
    ci: [slope - 1.959963984540054 * se, slope + 1.959963984540054 * se],
    p: se > 0 ? 1 - normalCdf(slope / se) : slope > 0 ? 0 : 1,
    towardShare: both.length ? toward / both.length : null,
    moved: both.length,
  };
}
