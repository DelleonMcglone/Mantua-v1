/**
 * Task 006 — skill against a reference forecaster on the same games: the
 * Brier and log-loss skill scores (1 − score / reference score) and the
 * mean per-game loss difference with a seeded bootstrap interval. The
 * references are the market at the same decision time and the base-rate
 * forecaster. Games where the reference has no forecast are left out and
 * the count says how many were scored. Pure.
 */

import { bootstrapMeanCi } from "./bootstrap.ts";
import type { GameForecast, Skill } from "./scorecard-types.ts";
import { brier, lossBrier, lossLog, skillScore } from "./scores.ts";

/**
 * @param ref the reference forecast for a game, or null when it has none
 * @returns skill scores and paired loss differences on the games the reference covers
 */
export function skillVs(
  rows: readonly GameForecast[],
  ref: (r: GameForecast) => number | null,
  seed: number,
  resamples: number,
): Skill {
  const paired = rows.flatMap((r) => {
    const q = ref(r);
    return q === null ? [] : [{ p: r.p, q, y: r.y }];
  });
  const mine = brier(paired);
  const theirs = brier(paired.map((x) => ({ p: x.q, y: x.y })));
  const ll = (xs: readonly { p: number; y: 0 | 1 }[]) =>
    xs.reduce((s, x) => s + lossLog(x.p, x.y), 0);
  const llTheirs = ll(paired.map((x) => ({ p: x.q, y: x.y })));
  const opts = { seed, resamples };
  return {
    n: paired.length,
    brierSkill: mine === null || theirs === null ? null : skillScore(mine, theirs),
    logLossSkill: paired.length ? skillScore(ll(paired), llTheirs) : null,
    deltaBrier: bootstrapMeanCi(
      paired.map((x) => lossBrier(x.p, x.y) - lossBrier(x.q, x.y)),
      opts,
    ),
    deltaLogLoss: bootstrapMeanCi(
      paired.map((x) => lossLog(x.p, x.y) - lossLog(x.q, x.y)),
      opts,
    ),
  };
}
