/**
 * Task 008 — one held-out comparison: every forecaster's Task 006
 * scorecard on games its weights never saw (Brier, log loss, calibration
 * slope, ECE, favourite bands, all with seeded intervals), the paired
 * log-loss and Brier differences to the market and to the best single
 * model, and the evidence flag's record. Scorecards come only from the
 * shared 006 module. Pure and seeded.
 */

import type { FeatureRow } from "../adjust/features.ts";
import { toGameForecasts, SEGMENT_ORDER } from "../calibration/game-rows.ts";
import { buildScorecard, type Scorecard } from "../calibration/scorecard.ts";
import { paired, type Paired } from "./compare.ts";
import { flagRecord, type FlagRecord, type FlagRow } from "./flag-record.ts";

export interface Entrant {
  name: string;
  kind: string;
  version: string;
  preds: ReadonlyMap<string, number>;
}

export interface HeldOutInput {
  label: string;
  decision: string;
  seasons: number[];
  featureRows: readonly FeatureRow[];
  /** The market every forecaster is compared with, and its description. */
  market: ReadonlyMap<string, number>;
  marketName: string;
  base: ReadonlyMap<number, number>;
  entrants: Entrant[];
  /** Name of the best single model among the entrants. */
  best: string;
  flags: FlagRow[];
  opts: { seed: number; resamples: number };
}

export interface HeldOut {
  label: string;
  decision: string;
  marketName: string;
  best: string;
  cards: Scorecard[];
  vsMarket: Partial<Record<string, Paired>>;
  vsBest: Partial<Record<string, Paired>>;
  flags: FlagRecord;
}

export function heldOut(i: HeldOutInput): HeldOut {
  const games = i.featureRows.filter((r) => i.seasons.includes(r.season));
  const bestPreds = i.entrants.find((e) => e.name === i.best)?.preds ?? new Map<string, number>();
  const cards: Scorecard[] = [];
  const vsMarket: Partial<Record<string, Paired>> = {};
  const vsBest: Partial<Record<string, Paired>> = {};
  for (const e of i.entrants) {
    const rows = toGameForecasts(e.preds, i.featureRows, i.seasons, i.market, i.base);
    cards.push(
      buildScorecard(
        {
          forecaster: e.name,
          version: e.version,
          kind: e.kind,
          decision: i.decision,
          source: "backtest",
          seasons: i.seasons,
          market: i.marketName,
        },
        rows,
        { ...i.opts, segmentOrder: SEGMENT_ORDER },
      ),
    );
    vsMarket[e.name] = paired(e.preds, i.market, games, i.opts);
    vsBest[e.name] = paired(e.preds, bestPreds, games, i.opts);
  }
  return {
    label: i.label,
    decision: i.decision,
    marketName: i.marketName,
    best: i.best,
    cards,
    vsMarket,
    vsBest,
    flags: flagRecord(i.flags, i.opts),
  };
}
