/**
 * Task 003 (D-155) — post-hoc calibrators behind one shape, each fitted on
 * the calibration seasons only and proven on synthetic data with a known
 * miscalibration.
 *
 *   platt    — logistic on logit p (two parameters).
 *   beta     — logistic on ln p and −ln(1 − p) (three parameters), which
 *              can bend the two tails differently (Kull, Silva Filho,
 *              Flach 2017).
 *   isotonic — pool-adjacent-violators: a monotone step function; needs
 *              hundreds of games to be safer than the parametric two.
 * Pure.
 */

import { ridgeLogistic } from "../adjust/ridge.ts";
import { calibrationFit } from "../calibration/logistic.ts";
import { LOG_LOSS_EPS, type Pair } from "../calibration/scores.ts";
import type { CalibratorName } from "./versions.ts";

export interface Calibrator {
  name: CalibratorName;
  params: Record<string, number>;
  apply(p: number): number;
}

type Vec3 = [number, number, number];
const clip = (p: number): number => Math.min(1 - LOG_LOSS_EPS, Math.max(LOG_LOSS_EPS, p));
const sigma = (z: number): number => 1 / (1 + Math.exp(-z));

/** Two-feature logistic regression (the shared Newton solver, no penalty); null when it cannot be fitted. */
function logistic2(rows: readonly { x1: number; x2: number; y: 0 | 1 }[]): Vec3 | null {
  if (rows.length < 3) return null;
  const fit = ridgeLogistic(
    rows.map((r) => ({ x: [1, r.x1, r.x2], y: r.y })),
    { lambda: 0, unpenalized: [0, 1, 2] },
  );
  if (!fit || fit.beta.some((v) => Math.abs(v) > 1e3)) return null;
  return [fit.beta[0], fit.beta[1], fit.beta[2]];
}

export interface IsotonicStep {
  /** The step applies to forecasts at or above this p (steps ascending). */
  fromP: number;
  value: number;
}

/** Pool-adjacent-violators on forecasts sorted by p; one step per pooled block. */
export function isotonicFit(pairs: readonly Pair[]): IsotonicStep[] {
  const sorted = [...pairs].sort((a, b) => a.p - b.p);
  const blocks: { fromP: number; sum: number; n: number }[] = [];
  for (const q of sorted) {
    blocks.push({ fromP: q.p, sum: q.y, n: 1 });
    while (blocks.length > 1) {
      const last = blocks[blocks.length - 1];
      const prev = blocks[blocks.length - 2];
      if (prev.sum / prev.n <= last.sum / last.n) break;
      blocks.splice(blocks.length - 2, 2, {
        fromP: prev.fromP,
        sum: prev.sum + last.sum,
        n: prev.n + last.n,
      });
    }
  }
  return blocks.map((b) => ({ fromP: b.fromP, value: b.sum / b.n }));
}

export function fitCalibrator(name: CalibratorName, pairs: readonly Pair[]): Calibrator | null {
  if (name === "platt") {
    const f = calibrationFit(pairs);
    if (!f) return null;
    const { slope, intercept } = f;
    return {
      name,
      params: { slope, intercept },
      apply: (p) => sigma(intercept + slope * Math.log(clip(p) / (1 - clip(p)))),
    };
  }
  if (name === "beta") {
    const fit = logistic2(
      pairs.map((q) => ({ x1: Math.log(clip(q.p)), x2: -Math.log(1 - clip(q.p)), y: q.y })),
    );
    if (!fit) return null;
    const [c, a, b] = fit;
    return {
      name,
      params: { a, b, c },
      apply: (p) => sigma(c + a * Math.log(clip(p)) - b * Math.log(1 - clip(p))),
    };
  }
  if (pairs.length < 2) return null;
  const steps = isotonicFit(pairs);
  return {
    name,
    params: { steps: steps.length },
    apply: (p) => {
      let v = steps[0].value;
      for (const s of steps) if (p >= s.fromP) v = s.value;
      return clip(v);
    },
  };
}
