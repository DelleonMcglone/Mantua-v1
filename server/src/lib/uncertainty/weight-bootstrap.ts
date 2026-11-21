/**
 * Task 015 — the estimation source of a synthesis, moved from Task 008
 * unchanged: the uncertainty of the weight fit. the training games are
 * resampled with replacement (seeded, Mulberry32) and the weights refitted
 * with λ held at its chosen value. Each resample gives one probability per
 * game; their percentile interval is the synthesized probability's
 * interval. No eligible model: no resamples. λ = ∞: one all-zero sample
 * (the weights cannot move). Pure and deterministic for a seed.
 */

import { seededRandom } from "../calibration/random.ts";
import { synthP } from "../synthesis/combine.ts";
import { fitWeights, usable, type FitOptions } from "../synthesis/fit.ts";
import type { SynthRow, Weights } from "../synthesis/types.ts";
import { measure } from "./measure.ts";
import { simulate } from "./simulate.ts";
import { empiricalSource, excluded } from "./sources.ts";
import { percentileInterval } from "./summarize.ts";
import type { Source, Uncertainty } from "./types.ts";

export interface BootOptions {
  seed: number;
  resamples: number;
}

/** @returns refitted weights, one per successful resample */
export function bootstrapWeights(
  rows: readonly SynthRow[],
  o: FitOptions,
  b: BootOptions,
): Weights[] {
  if (o.models.length === 0) return [];
  if (o.lambda === Infinity) return [fitWeights(rows, o)];
  const pool = rows.filter(usable);
  const rnd = seededRandom(b.seed);
  const out: Weights[] = [];
  for (let r = 0; r < b.resamples; r += 1) {
    const sample = Array.from({ length: pool.length }, () => pool[Math.floor(rnd() * pool.length)]);
    try {
      out.push(fitWeights(sample, o));
    } catch {
      // a degenerate resample (e.g. one outcome only) is skipped, not invented
    }
  }
  return out;
}

/** Task 008's interval level, which the evidence flag reads. */
export const INTERVAL_LEVEL = 0.95;

/**
 * The estimation source: the synthesized probability under each refitted
 * weight sample, drawn in order.
 * @param samples the weight samples
 * @param market the market probability
 * @param terms the eligible models' terms
 * @param central the synthesized probability
 */
export function weightEstimation(
  samples: readonly Weights[],
  market: number,
  terms: Readonly<Record<string, number>>,
  central: number,
): Source {
  if (samples.length === 0) return excluded("estimation", "no weight samples");
  return empiricalSource(
    "estimation",
    samples.map((w) => synthP(w, market, terms)),
    central,
    `the weight fit (${String(samples.length)} bootstrap refits)`,
  );
}

/**
 * The synthesized probability's 95% interval with the estimation source
 * only, one draw per weight sample: Task 008's interval, from the module.
 * @returns the interval, or null with no samples
 */
export function probInterval(
  samples: readonly Weights[],
  market: number,
  terms: Readonly<Record<string, number>>,
): [number, number] | null {
  if (samples.length === 0) return null;
  const src = weightEstimation(samples, market, terms, market);
  const draws = simulate(
    { pHome: market, tie: 0, sources: [src], draws: samples.length, seed: 0 },
    (d) => d.pHome,
  );
  return percentileInterval(draws, INTERVAL_LEVEL);
}

/**
 * The uncertainty object of a synthesized probability: the weight fit
 * (one draw per sample, so its 95% interval is Task 008's), and the model
 * source recorded as covered by it.
 * @param samples the weight samples
 * @param market the market probability
 * @param terms the eligible models' terms
 * @param central the synthesized probability
 */
export function synthesisUncertainty(
  samples: readonly Weights[],
  market: number,
  terms: Readonly<Record<string, number>>,
  central: number,
): Uncertainty {
  return measure(
    {
      pHome: central,
      tie: 0,
      sources: [
        weightEstimation(samples, market, terms, central),
        excluded(
          "model",
          "the weight bootstrap refits every eligible model's weight: model disagreement is inside it",
        ),
        excluded(
          "input",
          "the eligible models' inputs are as of the forecast; staleness is refused, not widened",
        ),
      ],
      draws: Math.max(samples.length, 1),
      seed: SYNTHESIS_SEED,
    },
    (d) => d.pHome,
  );
}

const SYNTHESIS_SEED = 8008;
