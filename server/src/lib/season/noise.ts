/**
 * Task 115 — how a season figure stands against chance.
 *
 * A season is 17 games a team, so most per-team figures cannot be told
 * apart from luck. Each analysis computes a 95% interval here and lets
 * `labelFor` decide whether it may name a direction: under the minimum
 * sample it says "too few to judge"; when the interval holds the
 * no-difference value it says "within the noise". Pure.
 */
import type { Interval, NoiseLabel } from "./types.ts";

const Z95 = 1.96;

/**
 * Wilson score interval for a proportion.
 * @param successes how many trials succeeded
 * @param trials how many trials there were
 * @returns the rate and its 95% interval, or null with no trials
 */
export function wilson(successes: number, trials: number): Interval | null {
  if (trials <= 0) return null;
  const p = successes / trials;
  const z2 = Z95 * Z95;
  const denom = 1 + z2 / trials;
  const centre = (p + z2 / (2 * trials)) / denom;
  const half = (Z95 * Math.sqrt((p * (1 - p)) / trials + z2 / (4 * trials * trials))) / denom;
  return { value: p, lo: Math.max(0, centre - half), hi: Math.min(1, centre + half) };
}

/**
 * Wins above what the closing prices implied: Σ(result − p). If the prices
 * were right, the sum has mean 0 and variance Σp(1−p), so ±1.96√Σp(1−p)
 * is the range luck alone covers 95% of the time.
 * @param games each game's closing probability for the team and its result (1, ½, 0)
 * @returns the sum and its interval, or null with no games
 */
export function winsAboveMarket(games: readonly { p: number; result: number }[]): Interval | null {
  if (games.length === 0) return null;
  const value = games.reduce((s, g) => s + (g.result - g.p), 0);
  const variance = games.reduce((s, g) => s + g.p * (1 - g.p), 0);
  const half = Z95 * Math.sqrt(variance);
  return { value, lo: value - half, hi: value + half };
}

/**
 * The label a figure may carry.
 * @param interval the estimate and its 95% interval, or null when none
 * @param nullValue the no-difference value (0 for a difference, 0.5 for a cover rate)
 * @param games how many games are behind the figure
 * @param minGames fewest games for any verdict
 * @param words the direction words for above and below the null
 */
export function labelFor(
  interval: Interval | null,
  nullValue: number,
  games: number,
  minGames: number,
  words: { above: NoiseLabel; below: NoiseLabel },
): NoiseLabel {
  if (interval === null || games < minGames) return "too few to judge";
  if (interval.lo <= nullValue && interval.hi >= nullValue) return "within the noise";
  return interval.value > nullValue ? words.above : words.below;
}
