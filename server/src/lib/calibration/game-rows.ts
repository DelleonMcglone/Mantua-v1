/**
 * Task 006 — turning a forecaster's per-game probabilities into scorecard
 * rows: the outcome and kickoff from Task 004's feature rows, the market's
 * forecast on the same game, the base-rate forecaster (the home-win rate of
 * every season from `first` up to the one before; known before the season
 * starts) and the segment labels the scorecards report — season, the
 * forecast's and the market's favourite band, home or away favourite,
 * stage of season, regular season or playoffs, QB change, short rest,
 * neutral site. Games without an outcome (ties, unplayed) are left out.
 * Pure.
 */

import type { FeatureRow } from "../adjust/features.ts";
import type { GameForecast } from "./scorecard-types.ts";
import { baseSegments, FAVOURITE_BANDS } from "./segments.ts";

/** Home-win rate of the seasons [first, season − 1], per season. */
export function baseRates(
  outcomes: readonly { season: number; y: 0 | 1 | null }[],
  first: number,
): Map<number, number> {
  const bySeason = new Map<number, [number, number]>();
  for (const o of outcomes) {
    if (o.y === null || o.season < first) continue;
    const c = bySeason.get(o.season) ?? [0, 0];
    bySeason.set(o.season, [c[0] + o.y, c[1] + 1]);
  }
  const seasons = [...bySeason.keys()].sort((a, b) => a - b);
  const out = new Map<number, number>();
  let wins = 0;
  let games = 0;
  for (const s of [...seasons, (seasons.at(-1) ?? first) + 1]) {
    if (games > 0) out.set(s, wins / games);
    const c = bySeason.get(s) ?? [0, 0];
    wins += c[0];
    games += c[1];
  }
  return out;
}

export const SEGMENT_ORDER: Readonly<Record<string, readonly string[]>> = {
  "favourite band (forecast)": FAVOURITE_BANDS,
  "favourite band (market)": FAVOURITE_BANDS,
  "favourite side (forecast)": ["home favourite", "away favourite", "even"],
  "season type": ["regular season", "playoffs"],
  "QB change": ["QB change", "no QB change"],
  "short rest": ["short rest", "normal rest"],
  "injury load": ["injury-heavy", "normal injuries"],
  "neutral site": ["neutral", "home venue"],
};

/**
 * @param predictions game id → home-win probability
 * @param rows Task 004 feature rows (outcome, kickoff, segment flags)
 * @param seasons the seasons to keep
 * @param market game id → market probability on the same game
 * @param base season → base-rate forecast
 * @returns one scorecard row per scored game
 */
export function toGameForecasts(
  predictions: ReadonlyMap<string, number>,
  rows: readonly FeatureRow[],
  seasons: readonly number[],
  market: ReadonlyMap<string, number>,
  base: ReadonlyMap<number, number>,
): GameForecast[] {
  return rows.flatMap((r) => {
    const p = predictions.get(r.gameId);
    if (p === undefined || r.y === null || !seasons.includes(r.season)) return [];
    return [
      {
        gameId: r.gameId,
        season: r.season,
        kickoffMs: r.kickoffMs,
        p,
        y: r.y,
        pMarket: market.get(r.gameId) ?? null,
        pBase: base.get(r.season) ?? null,
        segments: {
          ...baseSegments(r.season, p, market.get(r.gameId) ?? null),
          stage: r.seg.stage,
          "season type": r.seg.stage === "playoffs" ? "playoffs" : "regular season",
          "QB change": r.seg.qbChange ? "QB change" : "no QB change",
          "short rest": r.seg.shortRest ? "short rest" : "normal rest",
          "injury load": r.seg.heavyInjury ? "injury-heavy" : "normal injuries",
          "neutral site": r.seg.neutral ? "neutral" : "home venue",
        },
      },
    ];
  });
}
