/**
 * Task 025 — how much of the result is skill and how much could be luck.
 *
 *   realized vs expected   total realized P&L against the zero-skill
 *                          benchmark (the market is right, so each trade
 *                          is worth minus its predicted costs). The luck
 *                          a total could hold has standard deviation
 *                          √Σ q² p(1 − p), with p the payout probability at
 *                          entry. Consistent with zero skill when the
 *                          difference is within 1.96 of those.
 *   CLV significance       the mean closing line value per contract with a
 *                          seeded bootstrap interval and a t-test against 0
 *   EV calibration         realized ÷ expected edge by bucket of net EV per
 *                          dollar at entry, with a bootstrap interval
 *   sample size            the trades needed to tell the current mean CLV
 *                          from zero: ((z(1 − α/2) + z(power)) σ ÷ μ)².
 *                          Below it every result is interim.
 *
 * Pure.
 */

import { bootstrapMeanCi, bootstrapStatCi } from "../calibration/bootstrap.ts";
import { num } from "../pnl/dec.ts";
import { inverseNormal } from "../scenarios/gaussian.ts";
import { predictedCosts } from "./benchmarks.ts";
import type { Attribution } from "./identity.ts";
import type { Trade } from "./types.ts";

export const SKILL_SEED = 20261124;
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;

/** @param trades the trades with their attribution */
export function realizedVsExpected(trades: readonly { t: Trade; a: Attribution }[]) {
  const linked = trades.filter((x) => x.t.entry?.payoutProbability != null);
  const realized = trades.reduce((s, x) => s + num(x.a.realized), 0);
  const expected = trades.reduce((s, x) => s + num(x.a.expectedEdge + x.a.timing), 0);
  const zeroSkill = trades.reduce((s, x) => s - num(predictedCosts(x.t)), 0);
  const variance = linked.reduce((s, x) => {
    const p = x.t.entry?.payoutProbability ?? 0.5;
    const q = num(x.t.quantity);
    return s + q * q * p * (1 - p);
  }, 0);
  const sd = Math.sqrt(variance);
  const z = sd > 0 ? (realized - zeroSkill) / sd : null;
  return {
    trades: trades.length,
    realized: r4(realized),
    expected: r4(expected),
    luck: r4(trades.reduce((s, x) => s + num(x.a.luck + x.a.settlement), 0)),
    /** The 95% range luck alone could give around the expected result. */
    luckInterval: { lo: r4(expected - 1.96 * sd), hi: r4(expected + 1.96 * sd) },
    zeroSkillBenchmark: r4(zeroSkill),
    z: z === null ? null : r4(z),
    consistentWithZeroSkill: z === null ? null : Math.abs(z) < 1.96,
  };
}

/** @param clv each trade's closing line value per contract (unavailable ones left out) */
export function clvSignificance(clv: readonly number[]) {
  const n = clv.length;
  const ci = bootstrapMeanCi(clv, { seed: SKILL_SEED });
  if (!ci || n < 2)
    return { n, mean: ci ? r4(ci.mean) : null, ci: null, t: null, significant: false };
  const mean = clv.reduce((a, x) => a + x, 0) / n;
  const sd = Math.sqrt(clv.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1));
  return {
    n,
    mean: r4(mean),
    ci: { lo: r4(ci.lo), hi: r4(ci.hi) },
    t: sd > 0 ? r4(mean / (sd / Math.sqrt(n))) : null,
    /** The interval excludes zero. */
    significant: ci.lo > 0 || ci.hi < 0,
  };
}

const BUCKETS = [
  { name: "under 2¢ per dollar", lo: -Infinity, hi: 0.02 },
  { name: "2–5¢ per dollar", lo: 0.02, hi: 0.05 },
  { name: "5–10¢ per dollar", lo: 0.05, hi: 0.1 },
  { name: "10¢ or more per dollar", lo: 0.1, hi: Infinity },
];

/** @param trades the trades with their attribution @returns realized ÷ expected per bucket of EV per dollar at entry */
export function evCalibration(trades: readonly { t: Trade; a: Attribution }[]) {
  return BUCKETS.map((b, k) => {
    const mine = trades.filter((x) => {
      const e = x.t.entry;
      const perDollar =
        e?.netEvPerContract != null && e.averagePrice ? e.netEvPerContract / e.averagePrice : null;
      return perDollar !== null && perDollar >= b.lo && perDollar < b.hi;
    });
    const ratio = (idx: readonly number[]) => {
      const exp = idx.reduce((s, i) => s + num(mine[i]?.a.expectedEdge ?? 0n), 0);
      return Math.abs(exp) < 1e-9
        ? null
        : idx.reduce((s, i) => s + num(mine[i]?.a.realized ?? 0n), 0) / exp;
    };
    const all = ratio(mine.map((_, i) => i));
    const ci =
      mine.length >= 2 ? bootstrapStatCi(mine.length, ratio, { seed: SKILL_SEED + k }) : null;
    return {
      bucket: b.name,
      n: mine.length,
      realizedOverExpected: all === null ? null : r4(all),
      ci: ci ? { lo: r4(ci.lo), hi: r4(ci.hi) } : null,
    };
  });
}

/**
 * @param clv each trade's closing line value per contract
 * @param o the two-sided significance level and the power
 * @returns how many trades are needed, and whether the results so far are interim
 */
export function sampleSizeNeeded(clv: readonly number[], o: { alpha: number; power: number }) {
  const n = clv.length;
  if (n < 2)
    return {
      have: n,
      needed: null,
      interim: true,
      why: "fewer than two trades with a closing price",
    };
  const mean = clv.reduce((a, x) => a + x, 0) / n;
  const sd = Math.sqrt(clv.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1));
  if (mean === 0 || sd === 0)
    return { have: n, needed: null, interim: true, why: "the mean CLV or its spread is zero" };
  const z = inverseNormal(1 - o.alpha / 2) + inverseNormal(o.power);
  const needed = Math.ceil(((z * sd) / mean) ** 2);
  return {
    have: n,
    needed,
    interim: n < needed,
    why: n < needed ? `${String(needed - n)} more trades are needed` : null,
  };
}
