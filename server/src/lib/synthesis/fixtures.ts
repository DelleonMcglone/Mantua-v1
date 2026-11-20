/**
 * Task 008 — synthetic games with known answers, for the engine's tests.
 * The truth is logit p = z_market + u: the market sees z_market but not u.
 * A "useful" model sees u through noise (its true stacking weight is
 * var(u) / (var(u) + var(noise)) > 0); a "noise" model sees nothing the
 * market lacks (true weight 0); a "twin" copies a useful model with a tiny
 * perturbation (two strongly correlated eligible models). Seeded and
 * deterministic.
 */

import { seededRandom } from "../calibration/random.ts";
import type { CandidateForecast, SynthRow } from "./types.ts";

export interface SyntheticSpec {
  seed: number;
  seasons: readonly number[];
  perSeason: number;
  useful?: readonly string[];
  noise?: readonly string[];
  /** twin name → the useful model it copies. */
  twins?: Readonly<Record<string, string>>;
  /** Standard deviation of the information the market lacks. */
  hidden?: number;
  /** Standard deviation of each model's own noise. */
  modelNoise?: number;
}

const sigma = (x: number) => 1 / (1 + Math.exp(-x));

function gaussian(rand: () => number): () => number {
  return () => {
    const u = Math.max(rand(), 1e-12);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
  };
}

/** @returns rows whose forecasts were all "fitted" on the season before */
export function syntheticRows(s: SyntheticSpec): SynthRow[] {
  const rand = seededRandom(s.seed);
  const g = gaussian(rand);
  const hidden = s.hidden ?? 0.5;
  const noiseSd = s.modelNoise ?? 0.5;
  const rows: SynthRow[] = [];
  for (const season of s.seasons)
    for (let i = 0; i < s.perSeason; i += 1) {
      const zm = 0.2 + g();
      const u = hidden * g();
      const y: 0 | 1 = rand() < sigma(zm + u) ? 1 : 0;
      const forecasts: Record<string, CandidateForecast> = {};
      for (const m of s.useful ?? []) forecasts[m] = { p: sigma(zm + u + noiseSd * g()) };
      for (const m of s.noise ?? []) forecasts[m] = { p: sigma(zm + noiseSd * g()) };
      for (const [twin, of] of Object.entries(s.twins ?? {}))
        forecasts[twin] = {
          p: sigma(Math.log(forecasts[of].p / (1 - forecasts[of].p)) + 0.02 * g()),
        };
      rows.push({
        gameId: `${String(season)}_${String(i)}`,
        season,
        seasonType: "REG",
        kickoffMs: Date.UTC(season, 8, 1) + i * 3_600_000,
        y,
        market: sigma(zm),
        forecasts,
        trainedThrough: season - 1,
      });
    }
  return rows;
}
