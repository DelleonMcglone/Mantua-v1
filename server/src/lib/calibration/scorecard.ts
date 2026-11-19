/**
 * Task 006 — one forecaster's calibration scorecard: every number the
 * metrics definitions (docs/metrics.md) list, computed by the shared
 * module only, with seeded bootstrap intervals from one set of game
 * resamples. Inputs are per-game forecasts with the outcome, the market's
 * forecast on the same game (for skill), the base rate known before the
 * season (the base-rate forecaster) and segment labels. Backtest and live
 * scorecards share this builder and are told apart by `meta.source`; they
 * are never pooled. Pure and deterministic for a seed.
 */

import { bootstrapStatsCi } from "./bootstrap.ts";
import { murphyBinned, murphyExact } from "./decomposition.ts";
import { calibrationFit } from "./logistic.ts";
import { calibrationErrors, reliabilityBins, sharpness } from "./reliability.ts";
import { driftAlert, driftBaseline, rollingWindows } from "./rolling.ts";
import {
  SCORECARD_SCHEMA,
  type Ci,
  type GameForecast,
  type Scorecard,
  type ScorecardMeta,
} from "./scorecard-types.ts";
import { accuracy, auc, brier, logLossDetail, type Pair } from "./scores.ts";
import { segmentScores } from "./segments.ts";
import { skillVs } from "./skill.ts";
import { spiegelhalter } from "./spiegelhalter.ts";
import { calibrationVerdict } from "./verdict.ts";

export { SCORECARD_SCHEMA, type GameForecast, type Scorecard, type ScorecardMeta };

const asCi = (c: { lo: number; hi: number } | null | undefined): Ci => (c ? [c.lo, c.hi] : null);

export interface ScorecardOptions {
  seed: number;
  resamples: number;
  /** Segment name → its labels in display order. */
  segmentOrder?: Readonly<Record<string, readonly string[]>>;
  /** Drift baseline; defaults to this scorecard's own (`driftBaseline`); live cards pass the backtest's. */
  baseline?: { slope: number | null; ece: number | null };
}

/**
 * @param meta who, which version, which decision time, backtest or live
 * @param rows per-game forecasts with outcomes, market, base rate and segments
 * @returns the full scorecard
 */
export function buildScorecard(
  meta: ScorecardMeta,
  rows: readonly GameForecast[],
  opts: ScorecardOptions,
): Scorecard {
  const pairs: Pair[] = rows.map((r) => ({ p: r.p, y: r.y }));
  const fixed = reliabilityBins(pairs, "fixed", 10);
  const quantile = reliabilityBins(pairs, "quantile", 10);
  const errors = calibrationErrors(fixed);
  const qErrors = calibrationErrors(quantile);
  const fit = calibrationFit(pairs);
  const sample = (idx: number[]) => idx.map((i) => pairs[i]);
  const [bCi, lCi, eCi, qCi, aCi, sCi, iCi] = bootstrapStatsCi(
    pairs.length,
    (idx) => {
      const s = sample(idx);
      const f = calibrationFit(s);
      return [
        brier(s),
        logLossDetail(s).value,
        calibrationErrors(reliabilityBins(s, "fixed", 10)).ece,
        calibrationErrors(reliabilityBins(s, "quantile", 10)).ece,
        auc(s),
        f?.slope ?? null,
        f?.intercept ?? null,
      ];
    },
    { seed: opts.seed, resamples: opts.resamples },
  );
  const slopeCi = asCi(sCi);
  const interceptCi = asCi(iCi);
  const segNames = new Set([
    ...Object.keys(opts.segmentOrder ?? {}),
    ...rows.flatMap((r) => Object.keys(r.segments)),
  ]);
  const windows = rollingWindows(rows);
  const ll = logLossDetail(pairs);
  return {
    schema: SCORECARD_SCHEMA,
    meta,
    n: pairs.length,
    seed: opts.seed,
    resamples: opts.resamples,
    brier: { value: brier(pairs), ci: asCi(bCi) },
    logLoss: { value: ll.value, ci: asCi(lCi), clipped: ll.clipped },
    accuracy: accuracy(pairs),
    auc: { value: auc(pairs), ci: asCi(aCi) },
    decomposition: { exact: murphyExact(pairs), fixedBins: murphyBinned(pairs, "fixed", 10) },
    skill: {
      market: skillVs(rows, (r) => r.pMarket, opts.seed, opts.resamples),
      baseRate: skillVs(rows, (r) => r.pBase, opts.seed, opts.resamples),
    },
    reliability: {
      fixed: {
        bins: fixed,
        ece: { value: errors.ece, ci: asCi(eCi) },
        mce: errors.mce,
        smallBins: errors.smallBins,
      },
      quantile: {
        bins: quantile,
        ece: { value: qErrors.ece, ci: asCi(qCi) },
        mce: qErrors.mce,
        smallBins: qErrors.smallBins,
      },
    },
    slope: { value: fit?.slope ?? null, ci: slopeCi, fisherCi: fit?.slopeCi ?? null },
    intercept: {
      value: fit?.intercept ?? null,
      ci: interceptCi,
      fisherCi: fit?.interceptCi ?? null,
    },
    spiegelhalter: pairs.length >= 30 ? spiegelhalter(pairs) : null,
    sharpness: sharpness(pairs),
    segments: Object.fromEntries(
      [...segNames].map((name) => [
        name,
        segmentScores(rows, (r) => r.segments[name] ?? null, opts.segmentOrder?.[name] ?? []),
      ]),
    ),
    rolling: {
      windows,
      drift: driftAlert(windows, opts.baseline ?? driftBaseline(windows, fit?.slope ?? null)),
    },
    verdict: calibrationVerdict(pairs.length, slopeCi, interceptCi),
  };
}
