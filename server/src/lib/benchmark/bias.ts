/**
 * Task 003 (D-155) — the favourite bias, measured with intervals.
 *
 * Per market-favourite band: how much the model gave the market's
 * favourite, how much the market did, how often the favourite won, and
 * the two gaps that matter — model − actual (is the model miscalibrated?)
 * and model − market (does it disagree with the market?) — each with a
 * seeded bootstrap 95% interval over games. `slopeCi` bootstraps the
 * calibration slope. `promotionVerdict` is the brief's rule, applied
 * mechanically: slope CI includes 1, every band's model − actual CI
 * includes 0, Brier and log loss not worse than the incumbent. Pure.
 */

import { calibrationFit } from "./calibration.ts";
import type { ScoredGame } from "./harness.ts";
import type { Pair } from "./metrics.ts";
import {
  bootstrapMeanCi,
  DEFAULT_RESAMPLES,
  DEFAULT_SEED,
  seededRandom,
  type MeanCi,
} from "./significance.ts";

export const FAVOURITE_BANDS_LABELS = ["50–60", "60–70", "70–80", "80+"] as const;
type Band = (typeof FAVOURITE_BANDS_LABELS)[number];

const favHome = (g: ScoredGame): boolean => g.pMarket >= 0.5;
const onFav = (p: number, home: boolean): number => (home ? p : 1 - p);
const bandOf = (p: number): Band =>
  p < 0.6 ? "50–60" : p < 0.7 ? "60–70" : p < 0.8 ? "70–80" : "80+";

export interface BandBias {
  band: Band;
  n: number;
  meanModelFav: number;
  meanMarketFav: number;
  actualFavRate: number;
  modelMinusActual: { mean: number; ci95: MeanCi | null };
  modelMinusMarket: { mean: number; ci95: MeanCi | null };
  /** The market's own calibration in the band, for scale on small bands. */
  marketMinusActual: { mean: number; ci95: MeanCi | null };
}

const mean = (xs: readonly number[]): number =>
  xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0;

export function bucketBias(
  games: readonly ScoredGame[],
  seed = DEFAULT_SEED,
  resamples = DEFAULT_RESAMPLES,
): BandBias[] {
  return FAVOURITE_BANDS_LABELS.map((band) => {
    const rows = games.filter((g) => bandOf(onFav(g.pMarket, favHome(g))) === band);
    const model = rows.map((g) => onFav(g.pModel, favHome(g)));
    const market = rows.map((g) => onFav(g.pMarket, favHome(g)));
    const won = rows.map((g) => (favHome(g) ? g.y : 1 - g.y));
    const vsActual = model.map((m, i) => m - won[i]);
    const vsMarket = model.map((m, i) => m - market[i]);
    const marketVsActual = market.map((m, i) => m - won[i]);
    return {
      band,
      n: rows.length,
      meanModelFav: mean(model),
      meanMarketFav: mean(market),
      actualFavRate: mean(won),
      modelMinusActual: {
        mean: mean(vsActual),
        ci95: bootstrapMeanCi(vsActual, { seed, resamples }),
      },
      modelMinusMarket: {
        mean: mean(vsMarket),
        ci95: bootstrapMeanCi(vsMarket, { seed, resamples }),
      },
      marketMinusActual: {
        mean: mean(marketVsActual),
        ci95: bootstrapMeanCi(marketVsActual, { seed, resamples }),
      },
    };
  });
}

/** Bootstrap percentile interval of the calibration slope (refit per resample). */
export function slopeCi(
  pairs: readonly Pair[],
  seed = DEFAULT_SEED,
  resamples = DEFAULT_RESAMPLES,
): MeanCi | null {
  const point = calibrationFit(pairs);
  if (!point) return null;
  const rnd = seededRandom(seed);
  const slopes: number[] = [];
  for (let r = 0; r < resamples; r += 1) {
    const sample: Pair[] = [];
    for (let i = 0; i < pairs.length; i += 1) sample.push(pairs[Math.floor(rnd() * pairs.length)]);
    const fit = calibrationFit(sample);
    if (fit) slopes.push(fit.slope);
  }
  if (slopes.length < 10) return null;
  slopes.sort((a, b) => a - b);
  const at = (q: number) => slopes[Math.min(slopes.length - 1, Math.floor(q * slopes.length))];
  return { mean: point.slope, lo: at(0.025), hi: at(0.975) };
}

export interface PromotionInput {
  slopeCi: { lo: number; hi: number } | null;
  /** One per band, in `FAVOURITE_BANDS_LABELS` order; null when the band has no interval. */
  bucketGapCis: readonly ({ lo: number; hi: number } | null)[];
  /** Candidate − incumbent, per-game paired, bootstrap CI. */
  brierDiffCi: { lo: number; hi: number } | null;
  logLossDiffCi: { lo: number; hi: number } | null;
}

export function promotionVerdict(i: PromotionInput): { ready: boolean; failed: string[] } {
  const failed: string[] = [];
  if (!i.slopeCi) failed.push("slope has no interval");
  else if (i.slopeCi.lo > 1 || i.slopeCi.hi < 1) failed.push("slope CI excludes 1");
  i.bucketGapCis.forEach((ci, k) => {
    const band = FAVOURITE_BANDS_LABELS[k] ?? String(k);
    if (!ci) failed.push(`bucket ${band} has no interval`);
    else if (ci.lo > 0 || ci.hi < 0) failed.push(`bucket ${band} gap CI excludes 0`);
  });
  if (!i.brierDiffCi) failed.push("Brier has no interval");
  else if (i.brierDiffCi.lo > 0) failed.push("Brier not better or equal (CI above 0)");
  if (!i.logLossDiffCi) failed.push("log loss has no interval");
  else if (i.logLossDiffCi.lo > 0) failed.push("log loss not better or equal (CI above 0)");
  return { ready: failed.length === 0, failed };
}
