/**
 * Task 009 — terms of v_adjustments (Task 004: Elo + home field + QB),
 * rebuilt by re-running each fold's `runFold` (deterministic) to recover
 * the fitted columns and coefficients the series discards, with the fold's
 * Elo spliced into the rows exactly as `runFold` does.
 */

import type { FeatureRow } from "../../adjust/features.ts";
import { chooseElo, type EloRun } from "../../adjust/elo-tune.ts";
import { runFold, walkForwardFolds, withElo } from "../../adjust/walk-forward.ts";
import type { TrainPlan } from "../../vault/seasons.ts";
import { factorOf, type ModelTerms } from "../vocabulary.ts";
import { linearTerms } from "./linear.ts";

const SPEC = { name: "v_adjustments", components: ["strength_elo", "hfa", "qb"] as const };

/** @param actual game id → the series' v_adjustments probability */
export function vadjTerms(
  rows: readonly FeatureRow[],
  runs: readonly EloRun[],
  tests: readonly number[],
  plan: TrainPlan,
  actual: ReadonlyMap<string, number>,
): Map<string, ModelTerms> {
  const out = new Map<string, ModelTerms>();
  for (const fold of walkForwardFolds(tests, plan)) {
    const fit = runFold(rows, runs, fold, [SPEC]).fits.get(SPEC.name);
    if (!fit) continue;
    const r = withElo(rows, chooseElo(runs, fold.train)).filter((x) => x.season === fold.test);
    const factor = (c: string) => (c === "const" ? "home field" : factorOf(c));
    for (const x of r) {
      const p = actual.get(x.gameId);
      if (p !== undefined)
        out.set(x.gameId, linearTerms(SPEC.name, fit.columns, fit.beta, x.x, factor, p));
    }
  }
  return out;
}
