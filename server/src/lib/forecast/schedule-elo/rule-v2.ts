/**
 * Audit A-5 (2026-12-16) — the schedule leagues' promotion rule, version 2.
 * Declared before any league has a paired game scored under it (the count
 * was about 0 on 2026-12-16), so changing the rule costs no evidence.
 *
 * Why v1 is replaced: (a) "ECE ≤ 0.03 at n = 300" is passed by a perfectly
 * calibrated model only about 4% of the time (the simulated median is
 * 0.054), so v1 is nearly unpassable at its minimum; (b) v1's interval
 * resamples games one at a time, but games on the same day share news and
 * the market's mood; (c) v1 makes 16 league claims with no correction.
 *
 * Rule v2, per league, on the 24 h checkpoint, over games that also have a
 * sportsbook line:
 *   1. At least MIN_PAIRED_GAMES (300) paired games. Unchanged.
 *   2. Better than the line: the mean of (model − line) Brier, with its
 *      one-sided p-value from a bootstrap that resamples whole days
 *      (p = share of day-resampled means at or above zero). The p-values of
 *      every league that has reached 300 are Holm-adjusted together; a
 *      league passes when its adjusted p ≤ ALPHA (0.05).
 *   3. Calibrated: the calibration slope of the home-win probability
 *      (logistic regression of the result on logit p) has a day-resampled
 *      95% interval that contains 1, and its intercept's contains 0.
 *      This asks "is the miscalibration larger than sampling noise", which
 *      a calibrated model passes about 95% of the time, instead of a fixed
 *      ECE that it almost never passes at 300.
 * ECE is still reported, with no threshold. Nothing here promotes, shows or
 * trades on anything; passing makes a league a candidate for the owner.
 * Pure.
 */
import { DEFAULT_RESAMPLES } from "../../calibration/bootstrap.ts";
import { clusterBootstrapStatsCi, groupIndexes } from "../../calibration/cluster-bootstrap.ts";
import { seededRandom } from "../../calibration/random.ts";
import { holm } from "../../evidence/fwer.ts";
import { brier, homeEce, MIN_PAIRED_GAMES, type Probs, type Result } from "./report.ts";

export const RULE_V2_VERSION = "schedule-shadow-rule-v2";
export const ALPHA = 0.05;
/** Seed of every rule-v2 resample, fixed so a report reproduces. */
export const RULE_V2_SEED = 20261217;

export interface DatedGame {
  model: Probs;
  line: Probs | null;
  result: Result;
  /** UTC date of the start, "YYYY-MM-DD": the resampling unit. */
  day: string;
}

/** Logistic regression of y on x (intercept, slope) by Newton's method. */
export function logisticFit(
  x: readonly number[],
  y: readonly number[],
  idx?: readonly number[],
): { intercept: number; slope: number } | null {
  const ix = idx ?? x.map((_, i) => i);
  if (ix.length < 3) return null;
  let a = 0;
  let b = 1;
  for (let it = 0; it < 50; it += 1) {
    let g0 = 0;
    let g1 = 0;
    let h00 = 0;
    let h01 = 0;
    let h11 = 0;
    for (const i of ix) {
      const p = 1 / (1 + Math.exp(-(a + b * x[i])));
      const w = p * (1 - p);
      g0 += y[i] - p;
      g1 += (y[i] - p) * x[i];
      h00 += w;
      h01 += w * x[i];
      h11 += w * x[i] * x[i];
    }
    const det = h00 * h11 - h01 * h01;
    if (!(Math.abs(det) > 1e-12)) return null;
    const da = (h11 * g0 - h01 * g1) / det;
    const db = (h00 * g1 - h01 * g0) / det;
    a += da;
    b += db;
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    if (Math.abs(da) < 1e-9 && Math.abs(db) < 1e-9) break;
  }
  return { intercept: a, slope: b };
}

const logit = (p: number) => {
  const q = Math.min(1 - 1e-6, Math.max(1e-6, p));
  return Math.log(q / (1 - q));
};

/** One-sided bootstrap p that the mean is below zero: share of day-resampled means ≥ 0. */
export function dayClusteredPBelowZero(
  xs: readonly number[],
  days: readonly string[],
  resamples = DEFAULT_RESAMPLES,
  seed = RULE_V2_SEED,
): number | null {
  if (xs.length === 0) return null;
  const groups = groupIndexes(days);
  const c = groups.length;
  const rnd = seededRandom(seed);
  let atOrAbove = 0;
  for (let r = 0; r < resamples; r += 1) {
    let s = 0;
    let n = 0;
    for (let k = 0; k < c; k += 1) {
      for (const i of groups[Math.floor(rnd() * c)]) {
        s += xs[i];
        n += 1;
      }
    }
    if (s / n >= 0) atOrAbove += 1;
  }
  return (atOrAbove + 1) / (resamples + 1);
}

export interface LeagueScoreV2 {
  league: string;
  games: number;
  paired: number;
  diff: { mean: number; lo: number; hi: number } | null;
  /** One-sided, day-resampled; before Holm. */
  p: number | null;
  /** After Holm across the leagues that reached MIN_PAIRED_GAMES. */
  pHolm: number | null;
  slope: { value: number; lo: number; hi: number } | null;
  intercept: { value: number; lo: number; hi: number } | null;
  ece: number | null;
  verdict: "candidate" | "not yet" | "fails";
  reasons: string[];
}

/** Everything but the Holm step, for one league. */
export function scoreLeagueV2Unadjusted(
  league: string,
  games: readonly DatedGame[],
): Omit<LeagueScoreV2, "pHolm" | "verdict" | "reasons"> {
  const paired = games.filter((g): g is DatedGame & { line: Probs } => g.line !== null);
  const diffs = paired.map((g) => brier(g.model, g.result) - brier(g.line, g.result));
  const days = paired.map((g) => g.day);
  const mean = diffs.length === 0 ? null : diffs.reduce((s, d) => s + d, 0) / diffs.length;
  const diffCi =
    diffs.length === 0
      ? null
      : clusterBootstrapStatsCi(
          days,
          (idx) => [idx.reduce((s, i) => s + diffs[i], 0) / idx.length],
          { seed: RULE_V2_SEED },
        )[0];
  const x = games.map((g) => logit(g.model.home));
  const y = games.map((g) => (g.result === 0 ? 1 : 0));
  const fit = logisticFit(x, y);
  const ci =
    games.length < 3
      ? [null, null]
      : clusterBootstrapStatsCi(
          games.map((g) => g.day),
          (idx) => {
            const f = logisticFit(x, y, idx);
            return [f?.slope ?? null, f?.intercept ?? null];
          },
          { seed: RULE_V2_SEED },
        );
  return {
    league,
    games: games.length,
    paired: paired.length,
    diff: mean !== null && diffCi ? { mean, ...diffCi } : null,
    p: dayClusteredPBelowZero(diffs, days),
    slope: fit && ci[0] ? { value: fit.slope, ...ci[0] } : null,
    intercept: fit && ci[1] ? { value: fit.intercept, ...ci[1] } : null,
    ece: homeEce(games.map((g) => ({ p: g.model.home, won: g.result === 0 }))),
  };
}

/** Rule v2 over every league at once: the Holm step needs them together. */
export function scoreLeaguesV2(
  byLeague: ReadonlyMap<string, readonly DatedGame[]>,
): LeagueScoreV2[] {
  const raw = [...byLeague].map(([league, games]) => scoreLeagueV2Unadjusted(league, games));
  const ready = raw.filter((r) => r.paired >= MIN_PAIRED_GAMES && r.p !== null);
  const adjusted = holm(ready.map((r) => r.p as number));
  const pHolm = new Map(ready.map((r, i) => [r.league, adjusted[i]]));
  return raw.map((r) => {
    const reasons: string[] = [];
    const enough = r.paired >= MIN_PAIRED_GAMES;
    if (!enough) reasons.push(`${String(r.paired)} of ${String(MIN_PAIRED_GAMES)} paired games`);
    const ph = pHolm.get(r.league) ?? null;
    const beats = ph !== null && ph <= ALPHA;
    if (enough && !beats) {
      reasons.push(`not better than the line after Holm (p ${ph === null ? "–" : ph.toFixed(3)})`);
    }
    const calibrated =
      r.slope !== null &&
      r.intercept !== null &&
      r.slope.lo <= 1 &&
      r.slope.hi >= 1 &&
      r.intercept.lo <= 0 &&
      r.intercept.hi >= 0;
    if (enough && !calibrated) reasons.push("miscalibrated beyond sampling noise");
    return {
      ...r,
      pHolm: ph,
      verdict: !enough ? "not yet" : beats && calibrated ? "candidate" : "fails",
      reasons,
    };
  });
}
