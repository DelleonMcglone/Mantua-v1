/**
 * Task 015 — generic source shapes. `normalLogitSource`: a log-odds shift
 * with a known spread. `empiricalSource`: alternative values of P(home)
 * (bootstrap samples), drawn in order so a run with one draw per sample
 * reproduces the samples exactly. `scenarioSource`: weighted discrete
 * scenarios (a player plays or not). `excluded`: a source recorded as not
 * included, with the reason.
 */

import { normal } from "./rng.ts";
import type { Source, SourceName } from "./types.ts";

const logit = (p: number): number => Math.log(p / (1 - p));

/** @param name the source @param sd log-odds spread @param note what it measures */
export const normalLogitSource = (name: SourceName, sd: number, note: string): Source => ({
  name,
  included: sd > 0,
  note,
  logit: (_i, r) => sd * normal(r),
});

/**
 * @param name the source
 * @param values alternative P(home) values (e.g. bootstrap samples)
 * @param base the central P(home) the shifts are taken from
 * @param note what it measures
 */
export function empiricalSource(
  name: SourceName,
  values: readonly number[],
  base: number,
  note: string,
): Source {
  const shifts = values.map((v) => logit(Math.min(Math.max(v, 1e-9), 1 - 1e-9)) - logit(base));
  return { name, included: shifts.length > 0, note, logit: (i) => shifts[i % shifts.length] ?? 0 };
}

/**
 * @param name the source
 * @param scenarios weighted log-odds shifts (weights sum to 1)
 * @param note what it measures
 */
export function scenarioSource(
  name: SourceName,
  scenarios: readonly { weight: number; shift: number }[],
  note: string,
): Source {
  return {
    name,
    included: scenarios.length > 1,
    note,
    logit: (_i, r) => {
      let u = r();
      for (const s of scenarios) {
        if (u < s.weight) return s.shift;
        u -= s.weight;
      }
      return scenarios.at(-1)?.shift ?? 0;
    },
  };
}

/** @param name the source @param why the reason it is not included */
export const excluded = (name: SourceName, why: string): Source => ({
  name,
  included: false,
  note: why,
});
