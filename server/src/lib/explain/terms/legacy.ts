/**
 * Task 009 — terms of the five Task 003 estimator versions. The estimator
 * adds its evidence in probability points from 5,000 bps, rounds, clamps
 * to [500, 9,500] and only then becomes a probability, so its log-odds is
 * not additive in the terms; exact Shapley values split logit(p_raw)
 * − logit(0.5) among the terms (interactions included, no residual). The
 * terms come from the same `analyzeSide` call the forecaster makes, with
 * the version's weights. A post-hoc calibrator adds one term,
 * logit(p) − logit(p_raw), factor "other" (calibration map).
 */

import type { BenchGame } from "../../benchmark/forecaster.ts";
import { knownFinalsAt } from "../../benchmark/model-adapters.ts";
import { analyzeSide } from "../../agent/sports-intelligence.ts";
import { factsAt, type GameRow } from "../../forecast/reconstruct.ts";
import { toLogit } from "../../synthesis/terms.ts";
import { shapley } from "../shapley.ts";
import type { ModelTerms, Term } from "../vocabulary.ts";
import { ESTIMATOR_FACTOR } from "./inputs.ts";

/** The same game row the Task 003 adapter builds (benchmark/model-adapters.ts). */
const toRow = (g: BenchGame): GameRow => ({
  id: g.gameId,
  startsAt: g.kickoffMs,
  home: g.home,
  away: g.away,
  homeScore: g.homeScore ?? 0,
  awayScore: g.awayScore ?? 0,
  final: g.homeScore !== null && g.awayScore !== null,
  week: g.week,
  neutral: g.neutral,
});

const clampBps = (s: number) => Math.min(9500, Math.max(500, Math.round(s)));
const lg = (bps: number) => Math.log(bps / (10000 - bps));

/**
 * @param overrides the version's estimator weights
 * @param p the version's final (possibly calibrated) probability
 * @param rawP the estimator's probability before calibration
 */
export function legacyTerms(
  model: string,
  games: readonly BenchGame[],
  game: BenchGame,
  asOf: number,
  overrides: Readonly<Partial<Record<string, number>>>,
  p: number,
  rawP: number,
): ModelTerms {
  const known = knownFinalsAt(
    games.filter((g) => g.season === game.season),
    asOf,
  ).map(toRow);
  const a = analyzeSide(factsAt(known, { ...toRow(game), startsAt: asOf }), overrides).attribution;
  const t = a.terms;
  const phi = shapley(t.length, (mask) =>
    lg(clampBps(a.baselineBps + t.reduce((s, x, i) => s + (mask & (1 << i) ? x.effectBps : 0), 0))),
  );
  const terms: Term[] = t.map((x, i) => {
    const factor = ESTIMATOR_FACTOR[x.factor];
    if (!factor) throw new Error(`estimator factor ${x.factor} has no vocabulary entry`);
    return { factor, source: `${model}:${x.factor}`, value: phi[i] };
  });
  terms.push({
    factor: "other",
    source: `${model}:calibration map`,
    value: toLogit(p) - toLogit(rawP),
  });
  return { model, logit: toLogit(p), terms };
}
