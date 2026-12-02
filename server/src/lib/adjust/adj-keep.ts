/**
 * Task 004 — the keep rule, applied to the pooled walk-forward ablations
 * (2021–2025, about 1,400 games per decision time). A component stays when
 * removing it makes Brier worse with a bootstrap interval above 0. The Elo
 * strength and home field stay regardless: the model is meaningless
 * without a strength rating, and the home term carries the neutral-site rule (home
 * field is 0 off a home stadium) — "neutral and clearly needed for
 * robustness" in the brief's words. Everything else, v_fix's strength column included, must earn it. Pure.
 */

import { helps, pairedDelta, type PairedDelta, type Pooled } from "./adj-eval.ts";

const STRUCTURAL = new Set(["strength_elo", "hfa"]);

export interface KeepDecision {
  component: string;
  /** Without the component minus the full model (positive: the component helps). */
  delta: PairedDelta;
  keep: boolean;
  reason: string;
}

export function keepComponents(
  pooled: ReadonlyMap<string, Pooled[]>,
  components: readonly string[],
  seed: number,
): KeepDecision[] {
  const full = pooled.get("v_a4") ?? [];
  return components.map((component) => {
    const delta = pairedDelta(pooled.get(`without_${component}`) ?? [], full, seed);
    const earned = helps(delta);
    const structural = STRUCTURAL.has(component);
    return {
      component,
      delta,
      keep: earned || structural,
      reason: earned
        ? "removing it worsens Brier (interval above 0)"
        : structural
          ? "kept for robustness (structural) though its interval includes 0"
          : "removed: no out-of-sample evidence it helps",
    };
  });
}
