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

import { calibrationFit } from "./calibration.ts";
import { LOG_LOSS_EPS, type Pair } from "./metrics.ts";
import type { CalibratorName } from "./versions.ts";

export interface Calibrator {
  name: CalibratorName;
  params: Record<string, number>;
  apply(p: number): number;
}

type Vec3 = [number, number, number];
type Mat3 = [Vec3, Vec3, Vec3];
type Ix = 0 | 1 | 2;
const IX: readonly Ix[] = [0, 1, 2];

const clip = (p: number): number => Math.min(1 - LOG_LOSS_EPS, Math.max(LOG_LOSS_EPS, p));
const sigma = (z: number): number => 1 / (1 + Math.exp(-z));

const det3 = (m: Mat3): number =>
  m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
  m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
  m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);

/** Solve H·x = g (3×3) by Cramer's rule; null when singular. */
function solve3(h: Mat3, g: Vec3): Vec3 | null {
  const det = det3(h);
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  const col = (k: Ix): Mat3 => {
    const m: Mat3 = [[...h[0]], [...h[1]], [...h[2]]];
    for (const i of IX) m[i][k] = g[i];
    return m;
  };
  return [det3(col(0)) / det, det3(col(1)) / det, det3(col(2)) / det];
}

/** Two-feature logistic regression by Newton's method; null when it cannot be fitted. */
function logistic2(rows: readonly { x1: number; x2: number; y: 0 | 1 }[]): Vec3 | null {
  if (rows.length < 3 || rows.every((r) => r.y === 1) || rows.every((r) => r.y === 0)) return null;
  let b: Vec3 = [0, 1, 1];
  for (let it = 0; it < 100; it += 1) {
    const g: Vec3 = [0, 0, 0];
    const h: Mat3 = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    for (const r of rows) {
      const x: Vec3 = [1, r.x1, r.x2];
      const mu = sigma(b[0] * x[0] + b[1] * x[1] + b[2] * x[2]);
      const w = mu * (1 - mu);
      for (const i of IX) {
        g[i] += (r.y - mu) * x[i];
        for (const j of IX) h[i][j] += w * x[i] * x[j];
      }
    }
    const step = solve3(h, g);
    if (!step) return null;
    b = [b[0] + step[0], b[1] + step[1], b[2] + step[2]];
    if (b.some((v) => !Number.isFinite(v) || Math.abs(v) > 1e3)) return null;
    if (step.every((s) => Math.abs(s) < 1e-10)) break;
  }
  return b;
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
