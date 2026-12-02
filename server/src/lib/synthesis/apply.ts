/**
 * Task 008 — applying fitted folds to rows: each row's synthesized
 * probability under the fold of its own season (its weights were fitted on
 * earlier seasons only), and the per-game evidence flags of shrunk
 * stacking from that fold's bootstrap resamples. The market anchor is the
 * row's own (closing line or decision-time consensus). Pure.
 */

import { probInterval } from "../uncertainty/weight-bootstrap.ts";
import { synthP } from "./combine.ts";
import { evidenceFlag } from "./evidence.ts";
import type { FlagRow } from "./flag-record.ts";
import type { Fold } from "./nested.ts";
import type { Study } from "./study.ts";
import { termsFor } from "./terms.ts";
import type { SynthRow } from "./types.ts";

/**
 * @param fold the fold that forecasts a season (its test season)
 * @returns game id → synthesized probability, for rows with a market
 */
export function applyFolds(
  rows: readonly SynthRow[],
  fold: (season: number) => Fold | undefined,
  models: readonly string[],
): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) {
    const f = fold(r.season);
    if (f && r.market !== null)
      out.set(r.gameId, synthP(f.weights, r.market, termsFor(models, r.forecasts, r.market)));
  }
  return out;
}

/** @returns shrunk stacking's probability, market and evidence flag per scored game */
export function shrunkFlags(
  rows: readonly SynthRow[],
  study: Study,
  models: readonly string[],
): FlagRow[] {
  return rows.flatMap((r) => {
    const fold = study.folds.find((f) => f.method === "shrunk stacking" && f.test === r.season);
    if (!fold || r.market === null || r.y === null) return [];
    const terms = termsFor(models, r.forecasts, r.market);
    const iv = probInterval(study.samples.get(r.season) ?? [], r.market, terms);
    return [
      {
        p: synthP(fold.weights, r.market, terms),
        market: r.market,
        y: r.y,
        flag: evidenceFlag(iv, r.market, models.length),
      },
    ];
  });
}
