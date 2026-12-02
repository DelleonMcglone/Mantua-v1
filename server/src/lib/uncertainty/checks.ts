/**
 * Task 015 — out-of-sample checks of the consensus probability's interval.
 *
 *  - Width vs error: the standardized squared error (y − p)² ÷ p(1 − p)
 *    (expectation 1 for a calibrated p, whatever p is) by third of the 80%
 *    width in log-odds, and widest − narrowest third, each with a seeded
 *    bootstrap CI over games. Means, not ranks: the standardized error is
 *    skewed for lopsided games, which would bias a rank correlation.
 *  - Closing-line coverage: how often the closing consensus falls inside
 *    the 50, 80 and 95% intervals (Wilson CI), against the coverage
 *    expected once the close's own noise is allowed for. With interval
 *    spread σᵢ and the close's spread σ꜀ (its own book bootstrap), both in
 *    log-odds, and σₘ the measured drift of the consensus from the decision
 *    to the close (DRIFT_PER_SQRT_HOUR·√hours: the line moves as news
 *    arrives, which no interval of the probability *now* should contain),
 *    a correctly sized interval covers the close with probability
 *    2Φ(z·σᵢ/√(σᵢ² + σ꜀² + σₘ²)) − 1, z the level's normal quantile.
 *  - The width scale factor: ONE factor s multiplying every log-odds
 *    shift (so every interval scales about its centre), fitted by maximum
 *    likelihood of the move to the close on the training season(s) only,
 *    then checked on the test season. Never per game, never on the vault.
 *    Reported; applied only once the test season confirms it.
 *  - EV coverage: realized EV summed over settled entries against the
 *    predicted sum, z = (Σ realized − Σ central) ÷ √(Σ e(1−e) + Σ σ²),
 *    σ from each entry's 95% interval. None until contracts settle with
 *    stored books.
 * Pure.
 */

import { bootstrapMeanCi, bootstrapStatCi } from "../calibration/bootstrap.ts";
import { wilson } from "../calibration/reliability.ts";
import { normalCdf } from "../calibration/spiegelhalter.ts";

export const LEVELS = ["50", "80", "95"] as const;
export type Level = (typeof LEVELS)[number];
const Z: Record<Level, number> = { "50": 0.6745, "80": 1.2816, "95": 1.96 };
export const CHECK_SEED = 15015;

export interface CheckRow {
  gameId: string;
  season: number;
  decision: string;
  /** The consensus at the decision time, log-odds. */
  z: number;
  /** Interval ends in log-odds, unscaled. */
  q: Record<Level, [number, number]>;
  /** The interval's spread in log-odds (sd of the draws). */
  sdI: number;
  /** The closing consensus and its own spread, log-odds. */
  zClose: number;
  sdClose: number;
  /** The measured drift from the decision to the close, log-odds: k·√hours (allowance, not interval). */
  sdMove: number;
  /** 1 home win, 0 away win, null tie or unplayed. */
  y: 0 | 1 | null;
}

const sig = (z: number): number => 1 / (1 + Math.exp(-z));
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;
const scaled = (r: CheckRow, l: Level, s: number): [number, number] => [
  r.z + s * (r.q[l][0] - r.z),
  r.z + s * (r.q[l][1] - r.z),
];

/** @param rows the rows @param s the width scale factor */
export function closingCoverage(rows: readonly CheckRow[], s = 1) {
  return LEVELS.map((l) => {
    const k = rows.filter((r) => {
      const [lo, hi] = scaled(r, l, s);
      return r.zClose >= lo - 1e-12 && r.zClose <= hi + 1e-12;
    }).length;
    const exp = rows.map((r) => {
      const v = Math.sqrt((s * r.sdI) ** 2 + r.sdClose ** 2 + r.sdMove ** 2);
      return v > 0 ? 2 * normalCdf((Z[l] * s * r.sdI) / v) - 1 : 0;
    });
    const ci = wilson(k, rows.length);
    return {
      level: l,
      n: rows.length,
      observed: rows.length ? r4(k / rows.length) : null,
      observedCi: ci ? { lo: r4(ci.lo), hi: r4(ci.hi) } : null,
      expectedWithAllowance: exp.length ? r4(exp.reduce((a, b) => a + b, 0) / exp.length) : null,
    };
  });
}

/**
 * The single width scale factor: maximum likelihood of the move to the
 * close, d ~ N(0, s²σᵢ² + σ꜀² + σₘ²), on training rows only, s on a grid
 * from 0.25 to 40. Matching coverage instead is degenerate (shrinking the
 * intervals shrinks both observed and expected coverage toward zero).
 * The move is heavy-tailed, so the report shows median |move| ÷ RMS move
 * beside the factor (`tailRatio`; 0.674 for a normal).
 * @param rows training rows
 * @returns the factor (two decimals), or null without spread
 */
export function fitScale(rows: readonly CheckRow[]): number | null {
  const use = rows.filter((r) => r.sdI > 0);
  if (use.length === 0) return null;
  let best = { s: 1, ll: -Infinity };
  for (let k = 25; k <= 4000; k += 1) {
    const s = k / 100;
    let ll = 0;
    for (const r of use) {
      const v = (s * r.sdI) ** 2 + r.sdClose ** 2 + r.sdMove ** 2 + 1e-10;
      const d = r.zClose - r.z;
      ll += -0.5 * Math.log(v) - (d * d) / (2 * v);
    }
    if (ll > best.ll) best = { s, ll };
  }
  return best.s;
}

/**
 * Median |move| ÷ RMS move from the decision to the close: 0.674 for a
 * normal move, lower when the move is heavy-tailed.
 * @param rows the rows
 */
export function tailRatio(rows: readonly CheckRow[]): number | null {
  const d = rows.map((r) => Math.abs(r.zClose - r.z)).sort((a, b) => a - b);
  const rms = Math.sqrt(d.reduce((a, x) => a + x * x, 0) / Math.max(d.length, 1));
  const mid =
    d.length % 2
      ? (d[(d.length - 1) / 2] ?? 0)
      : ((d[d.length / 2 - 1] ?? 0) + (d[d.length / 2] ?? 0)) / 2;
  return d.length && rms > 0 ? r4(mid / rms) : null;
}

/** @param rows rows with outcomes @param s the width scale factor */
export function widthVsError(rows: readonly CheckRow[], s = 1) {
  const use = rows.filter((r) => r.y !== null);
  // log-odds width and standardized error: in probability units both peak near 0.5, which would correlate them mechanically
  const w = use.map((r) => {
    const [lo, hi] = scaled(r, "80", s);
    return hi - lo;
  });
  const e = use.map((r) => {
    const p = sig(r.z);
    return ((r.y ?? 0) - p) ** 2 / (p * (1 - p));
  });
  const all = use.map((_, i) => i);
  const order = [...all].sort((a, b) => (w[a] ?? 0) - (w[b] ?? 0));
  const third = Math.ceil(order.length / 3);
  const tertileOf = new Map(order.map((i, k) => [i, Math.min(Math.floor(k / third), 2)]));
  const tertile = (k: number) => {
    const ids = order.slice(k * third, (k + 1) * third);
    const ci = bootstrapMeanCi(
      ids.map((i) => e[i] ?? 0),
      { seed: CHECK_SEED + k },
    );
    return {
      tertile: ["narrowest", "middle", "widest"][k] ?? "",
      n: ids.length,
      meanWidth80LogOdds: ids.length
        ? r4(ids.reduce((a, i) => a + (w[i] ?? 0), 0) / ids.length)
        : null,
      error: ci ? { mean: r4(ci.mean), lo: r4(ci.lo), hi: r4(ci.hi) } : null,
    };
  };
  const gap = (idx: readonly number[]): number | null => {
    const m = (k: number) => {
      const xs = idx.filter((i) => tertileOf.get(i) === k).map((i) => e[i] ?? 0);
      return xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null;
    };
    const [lo, hi] = [m(0), m(2)];
    return lo === null || hi === null ? null : hi - lo;
  };
  const g = gap(all);
  const ci = use.length >= 6 ? bootstrapStatCi(use.length, gap, { seed: CHECK_SEED }) : null;
  return {
    n: use.length,
    widestMinusNarrowest: g === null ? null : r4(g),
    widestMinusNarrowestCi: ci ? { lo: r4(ci.lo), hi: r4(ci.hi) } : null,
    byTertile: [0, 1, 2].map(tertile),
  };
}

export interface EvEntry {
  realized: number;
  central: number;
  low: number;
  high: number;
  payout: number;
}

/** @param entries settled EV entries */
export function evCoverage(entries: readonly EvEntry[]) {
  if (entries.length === 0)
    return {
      n: 0,
      z: null,
      inside95: null,
      note: "no settled contracts with stored books yet" as string | null,
    };
  const diff = entries.reduce((a, x) => a + x.realized - x.central, 0);
  const v = entries.reduce(
    (a, x) => a + x.payout * (1 - x.payout) + ((x.high - x.low) / 3.92) ** 2,
    0,
  );
  const z = v > 0 ? diff / Math.sqrt(v) : null;
  return {
    n: entries.length,
    z: z === null ? null : r4(z),
    inside95: z === null ? null : Math.abs(z) <= 1.96,
    note: null,
  };
}
