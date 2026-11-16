/**
 * Task 002 (D-153) — the one interface every forecaster implements.
 *
 * `predict(gameId, asOf)` answers "what was your home-win probability for
 * this game, knowing only what existed at `asOf`". The returned `asOf` is
 * the time the forecast is good as of — never later than the request — so
 * the harness can prove no forecast looked ahead. `closingLine` marks the
 * one forecaster whose view is defined after the decision time by
 * construction; the harness admits it only when asked for a closing-line
 * comparison. `BenchGame` is the schedule row every forecaster and the
 * harness share.
 */

import type { CanonicalGame } from "../odds/schedule.ts";

export interface Forecast {
  pHomeWin: number;
  /** Unix ms; the forecast uses nothing newer than this. */
  asOf: number;
  source: string;
  metadata: Record<string, unknown>;
}

export interface Forecaster {
  readonly source: string;
  /** What produced the numbers; stamped on the run artifact. */
  readonly version: string;
  /** True only for a forecaster whose view is, by definition, the closing line. */
  readonly closingLine?: boolean;
  predict(gameId: string, asOf: number): Promise<Forecast | null>;
}

export interface BenchGame {
  gameId: string;
  season: number;
  week: number;
  seasonType: "REG" | "POST";
  /** Team codes without the league prefix (KC, DET). */
  home: string;
  away: string;
  kickoffMs: number;
  neutral: boolean;
  homeScore: number | null;
  awayScore: number | null;
}

const code = (teamKey: string): string => teamKey.replace(/^[a-z]+:/, "");

/** A Task 001 schedule row as a benchmark game. */
export function fromCanonical(g: CanonicalGame): BenchGame {
  return {
    gameId: g.gameId,
    season: g.season,
    week: g.week,
    seasonType: g.seasonType,
    home: code(g.homeTeamKey),
    away: code(g.awayTeamKey),
    kickoffMs: g.kickoffMs,
    neutral: g.neutral,
    homeScore: g.homeScore,
    awayScore: g.awayScore,
  };
}

export const isFinal = (g: BenchGame): boolean => g.homeScore !== null && g.awayScore !== null;
export const isTie = (g: BenchGame): boolean => isFinal(g) && g.homeScore === g.awayScore;

/** 1 home won, 0 away won, null when not final or tied. */
export function outcomeOf(g: BenchGame): 0 | 1 | null {
  if (!isFinal(g) || isTie(g)) return null;
  return (g.homeScore as number) > (g.awayScore as number) ? 1 : 0;
}
