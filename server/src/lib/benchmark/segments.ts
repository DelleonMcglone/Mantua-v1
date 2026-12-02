/**
 * Task 002 (D-153) — where the model and the market differ.
 *
 * Every metric by segment: the market favourite's probability band (the
 * direct test of "does the model under-rate favourites"), week ranges and
 * playoffs, favourite side, and the top decile of disagreement with how
 * those games resolved. A segment under `MIN_SEGMENT_N` games is flagged
 * `small`, never hidden. Pure.
 */

import type { ScoredGame } from "./harness.ts";
import { brier, logLoss } from "../calibration/scores.ts";

export const MIN_SEGMENT_N = 30;

export interface SegmentStat {
  name: string;
  n: number;
  small: boolean;
  modelBrier: number;
  marketBrier: number;
  /** Model − market Brier (negative: model better). */
  diff: number;
  modelLogLoss: number;
  marketLogLoss: number;
  /** Mean probability the market gave its own favourite. */
  meanMarketFavProb: number;
  /** Mean probability the model gave the market's favourite. */
  meanModelFavProb: number;
  favouriteWinRate: number;
}

const favHome = (g: ScoredGame): boolean => g.pMarket >= 0.5;
const favProb = (p: number, home: boolean): number => (home ? p : 1 - p);

function stat(name: string, games: readonly ScoredGame[]): SegmentStat {
  const mp = games.map((g) => ({ p: g.pModel, y: g.y }));
  const kp = games.map((g) => ({ p: g.pMarket, y: g.y }));
  const n = games.length;
  const mb = brier(mp) ?? 0;
  const kb = brier(kp) ?? 0;
  return {
    name,
    n,
    small: n < MIN_SEGMENT_N,
    modelBrier: mb,
    marketBrier: kb,
    diff: mb - kb,
    modelLogLoss: logLoss(mp) ?? 0,
    marketLogLoss: logLoss(kp) ?? 0,
    meanMarketFavProb: n ? games.reduce((s, g) => s + favProb(g.pMarket, favHome(g)), 0) / n : 0,
    meanModelFavProb: n ? games.reduce((s, g) => s + favProb(g.pModel, favHome(g)), 0) / n : 0,
    favouriteWinRate: n ? games.filter((g) => (favHome(g) ? g.y === 1 : g.y === 0)).length / n : 0,
  };
}

/** Group by a key (first-seen order) and score each group. */
export function segmentBy(
  games: readonly ScoredGame[],
  key: (g: ScoredGame) => string,
): SegmentStat[] {
  const groups = new Map<string, ScoredGame[]>();
  for (const g of games) groups.set(key(g), [...(groups.get(key(g)) ?? []), g]);
  return [...groups].map(([name, gs]) => stat(name, gs));
}

export const FAVOURITE_BANDS = ["50–60", "60–70", "70–80", "80+"] as const;

/** The market favourite's probability band, always all four in order. */
export function favouriteBuckets(games: readonly ScoredGame[]): SegmentStat[] {
  const band = (g: ScoredGame): string => {
    const p = favProb(g.pMarket, favHome(g));
    return p < 0.6 ? "50–60" : p < 0.7 ? "60–70" : p < 0.8 ? "70–80" : "80+";
  };
  return FAVOURITE_BANDS.map((b) =>
    stat(
      b,
      games.filter((g) => band(g) === b),
    ),
  );
}

export function weekRange(g: Pick<ScoredGame, "week" | "seasonType">): string {
  if (g.seasonType === "POST") return "playoffs";
  return g.week <= 6 ? "early (wk 1–6)" : g.week <= 12 ? "mid (wk 7–12)" : "late (wk 13+)";
}

export const favouriteSide = (g: ScoredGame): string =>
  g.pMarket > 0.5 ? "home favourite" : g.pMarket < 0.5 ? "away favourite" : "pick";

export interface Disagreement {
  n: number;
  /** Smallest |model − market| gap included. */
  threshold: number;
  games: ScoredGame[];
  modelBrier: number | null;
  marketBrier: number | null;
  /** Games where the model's side (p ≠ 0.5) won. */
  modelSideWon: number;
  marketSideWon: number;
}

/** The top decile of |model − market|, at least one game, and how they resolved. */
export function disagreementTopDecile(games: readonly ScoredGame[]): Disagreement {
  const sorted = [...games].sort(
    (a, b) => Math.abs(b.pModel - b.pMarket) - Math.abs(a.pModel - a.pMarket),
  );
  const top = sorted.slice(0, Math.max(1, Math.floor(sorted.length / 10)));
  const won = (p: number, y: 0 | 1): boolean => p !== 0.5 && (p > 0.5 ? 1 : 0) === y;
  const last = top.length > 0 ? top[top.length - 1] : undefined;
  return {
    n: top.length,
    threshold: last ? Math.abs(last.pModel - last.pMarket) : 0,
    games: top,
    modelBrier: brier(top.map((g) => ({ p: g.pModel, y: g.y }))),
    marketBrier: brier(top.map((g) => ({ p: g.pMarket, y: g.y }))),
    modelSideWon: top.filter((g) => won(g.pModel, g.y)).length,
    marketSideWon: top.filter((g) => won(g.pMarket, g.y)).length,
  };
}
