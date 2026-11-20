/**
 * Task 008 — the synthesis engine's rows from Task 007's development
 * forecasts: every candidate's out-of-sample (walk-forward) forecast for
 * each game at one decision time, the market, the outcome and the last
 * season the candidates were fitted on. The adjusting specialists carry
 * their own log-odds adjustment to the Elo baseline (their forecast's
 * log-odds minus Elo's, exact since they share the baseline) and whether
 * they were silent (every input 0, Task 005's rule).
 */

import type { DecisionMode } from "../lib/adjust/qb-adjust.ts";
import { isSilent, SPECIALISTS, type SpecialistName } from "../lib/models/specialists.ts";
import type { CandidateForecast, SynthRow } from "../lib/synthesis/types.ts";
import type { Built } from "./evidence-shared.ts";

const lg = (p: number) => Math.log(p / (1 - p));

/** Walk-forward candidates are fitted through the season before; Task 003 calibrators end in 2020. */
const trainedThrough = (season: number) => Math.max(season - 1, 2020);

/**
 * Task 003 versions have no walk-forward record: the D-154 weights of the
 * four `v_fix_structural*` versions were selected on 2020–2022, and
 * `v_current`'s pre-D-154 weights on 2026 (Tasks 079–082).
 */
export const TASK_003_SELECTED_THROUGH: Readonly<Record<string, number>> = {
  v_current: 2026,
  v_fix_structural: 2022,
  v_fix_structural_beta: 2022,
  v_fix_structural_isotonic: 2022,
  v_fix_structural_platt: 2022,
};

/**
 * @param b the development build (DEV_SETUP)
 * @param mode the decision time
 * @param market game id → market probability (default: the closing line)
 */
export function synthRows(
  b: Built,
  mode: DecisionMode,
  market: ReadonlyMap<string, number> = b.data.closing,
): SynthRow[] {
  const f = b.forecasts[mode];
  const elo = f.byModel.get("elo");
  return f.rows.map((r) => {
    const forecasts: Record<string, CandidateForecast> = {};
    for (const [model, preds] of f.byModel) {
      const p = preds.get(r.gameId);
      if (p === undefined) continue;
      if (model in SPECIALISTS) {
        const base = elo?.get(r.gameId);
        if (base === undefined) continue;
        forecasts[model] = {
          p,
          adjustment: lg(p) - lg(base),
          silent: isSilent(model as SpecialistName, r.x),
        };
      } else
        forecasts[model] =
          model in TASK_003_SELECTED_THROUGH
            ? { p, trainedThrough: TASK_003_SELECTED_THROUGH[model] }
            : { p };
    }
    return {
      gameId: r.gameId,
      season: r.season,
      seasonType: r.seg.stage === "playoffs" ? "POST" : "REG",
      kickoffMs: r.kickoffMs,
      y: r.y,
      market: market.get(r.gameId) ?? null,
      forecasts,
      trainedThrough: trainedThrough(r.season),
    };
  });
}

/** Every candidate name in the build, in a stable order. */
export const candidatesOf = (b: Built, mode: DecisionMode): string[] =>
  [...b.forecasts[mode].byModel.keys()].sort();
