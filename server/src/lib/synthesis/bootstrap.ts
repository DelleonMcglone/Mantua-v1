/**
 * Task 008 — uncertainty of the weight fit: the training games are
 * resampled with replacement (seeded, Mulberry32) and the weights refitted
 * with λ held at its chosen value. Each resample gives one probability per
 * game; their percentile interval is the synthesized probability's
 * interval. No eligible model: no resamples. λ = ∞: one all-zero sample
 * (the weights cannot move). Pure and deterministic for a seed.
 */

import { seededRandom } from "../calibration/random.ts";
import { synthP } from "./combine.ts";
import { percentileInterval } from "./evidence.ts";
import { fitWeights, usable, type FitOptions } from "./fit.ts";
import type { SynthRow, Weights } from "./types.ts";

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

/** @returns the probability interval over the weight samples, or null with none */
export function probInterval(
  samples: readonly Weights[],
  market: number,
  terms: Readonly<Record<string, number>>,
): [number, number] | null {
  return percentileInterval(samples.map((w) => synthP(w, market, terms)));
}
