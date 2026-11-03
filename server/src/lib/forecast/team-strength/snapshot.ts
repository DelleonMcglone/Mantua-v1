/**
 * Task 085 — the point-in-time TeamStrengthSnapshot and the ratings behind it.
 *
 * For a game at a cutoff, every feature is built from games that ENDED
 * before the cutoff (game-level availability: a game's lines exist once it
 * is over). The game itself, and anything later, cannot touch its own
 * snapshot — `buildSnapshot` is given the lines and filters by date, and
 * the leakage tests pin it.
 *
 * Opponent adjustment (deterministic, iterative): a team's adjusted offence
 * is the mean over its games of (EPA/play scored − the opponent's adjusted
 * defence that game), shrunk toward 0 by `priorPlays` phantom plays; the
 * adjusted defence is the mirror (EPA/play allowed − the opponent's adjusted
 * offence). Five passes from zero. Strength of schedule is the mean of the
 * opponents' prior-season ratings, so no current-season result is used
 * circularly. The prior-season rating is the caller's (Elo end-of-season,
 * regressed), never inferred from the season being forecast.
 */

import type { TeamGameLine } from "./pbp.ts";

export const FEATURE_VERSION = "team-strength-2026-11-03.1";

export interface TeamStrengthSnapshot {
  teamId: string;
  opponentId: string;
  season: number;
  week: number;
  seasonType: string;
  /** The cutoff the snapshot honours, YYYY-MM-DD (lines dated before it only). */
  asOfDate: string;
  source: "nflverse-pbp";
  /** The feed carries no publication clock; availability is bounded by the game date. */
  sourcePublishedAt: null;
  sourceIngestedAt: string;
  featureVersion: string;
  /** Prior-season rating, regressed, in rating points; null when the team has none. */
  priorRating: number | null;
  games: number;
  plays: number;
  rawOffEpa: number | null;
  rawDefEpa: number | null;
  rawSuccess: number | null;
  adjOffEpa: number | null;
  adjDefEpa: number | null;
  /** Mean prior-season rating of the opponents played so far; null before any game. */
  strengthOfSchedule: number | null;
  missingness: string[];
}

export interface AdjustmentParams {
  priorPlays: number;
  iterations: number;
}
export const DEFAULT_ADJUSTMENT: AdjustmentParams = { priorPlays: 300, iterations: 5 };

/** Adjusted offence/defence (EPA per play) for every team from a set of lines. */
export function adjustedEfficiency(
  lines: readonly TeamGameLine[],
  p: AdjustmentParams = DEFAULT_ADJUSTMENT,
): Map<string, { off: number; def: number; plays: number; games: number }> {
  const teams = new Set<string>();
  for (const l of lines) {
    teams.add(l.team);
    teams.add(l.opponent);
  }
  const off = new Map<string, number>();
  const def = new Map<string, number>();
  for (const t of teams) {
    off.set(t, 0);
    def.set(t, 0);
  }
  for (let i = 0; i < p.iterations; i += 1) {
    const nextOff = new Map<string, number>();
    const nextDef = new Map<string, number>();
    for (const t of teams) {
      let offNum = 0;
      let offPlays = 0;
      let defNum = 0;
      let defPlays = 0;
      for (const l of lines) {
        if (l.team === t) {
          offNum += l.epaSum - l.plays * (def.get(l.opponent) ?? 0);
          offPlays += l.plays;
        }
        if (l.opponent === t) {
          defNum += l.epaSum - l.plays * (off.get(l.team) ?? 0);
          defPlays += l.plays;
        }
      }
      nextOff.set(t, offPlays + p.priorPlays === 0 ? 0 : offNum / (offPlays + p.priorPlays));
      nextDef.set(t, defPlays + p.priorPlays === 0 ? 0 : defNum / (defPlays + p.priorPlays));
    }
    for (const t of teams) {
      off.set(t, nextOff.get(t) ?? 0);
      def.set(t, nextDef.get(t) ?? 0);
    }
  }
  const out = new Map<string, { off: number; def: number; plays: number; games: number }>();
  for (const t of teams) {
    const mine = lines.filter((l) => l.team === t);
    out.set(t, {
      off: off.get(t) ?? 0,
      def: def.get(t) ?? 0,
      plays: mine.reduce((s, l) => s + l.plays, 0),
      games: mine.length,
    });
  }
  return out;
}

export interface SnapshotInput {
  team: string;
  opponent: string;
  season: number;
  week: number;
  seasonType: string;
  /** Only lines dated strictly before this day are used. */
  asOfDate: string;
  lines: readonly TeamGameLine[];
  priorRatings: ReadonlyMap<string, number>;
  ingestedAt: string;
  params?: AdjustmentParams;
}

export function buildSnapshot(i: SnapshotInput): TeamStrengthSnapshot {
  const usable = i.lines.filter(
    (l) => l.season === i.season && l.seasonType === "REG" && l.gameDate < i.asOfDate,
  );
  const adj = adjustedEfficiency(usable, i.params);
  const mine = usable.filter((l) => l.team === i.team);
  const allowed = usable.filter((l) => l.opponent === i.team);
  const plays = mine.reduce((s, l) => s + l.plays, 0);
  const missingness: string[] = [];
  const prior = i.priorRatings.get(i.team) ?? null;
  if (prior === null) missingness.push("no_prior_rating");
  if (mine.length === 0) missingness.push("no_games_before_cutoff");
  else if (mine.length < 4) missingness.push("fewer_than_4_games");
  const sosOpps = mine
    .map((l) => i.priorRatings.get(l.opponent))
    .filter((x): x is number => x !== undefined);
  if (mine.length > 0 && sosOpps.length < mine.length) missingness.push("opponent_prior_missing");
  const a = adj.get(i.team);
  return {
    teamId: i.team,
    opponentId: i.opponent,
    season: i.season,
    week: i.week,
    seasonType: i.seasonType,
    asOfDate: i.asOfDate,
    source: "nflverse-pbp",
    sourcePublishedAt: null,
    sourceIngestedAt: i.ingestedAt,
    featureVersion: FEATURE_VERSION,
    priorRating: prior,
    games: mine.length,
    plays,
    rawOffEpa: plays === 0 ? null : mine.reduce((s, l) => s + l.epaSum, 0) / plays,
    rawDefEpa:
      allowed.length === 0
        ? null
        : allowed.reduce((s, l) => s + l.epaSum, 0) / allowed.reduce((s, l) => s + l.plays, 0),
    rawSuccess: plays === 0 ? null : mine.reduce((s, l) => s + l.successSum, 0) / plays,
    adjOffEpa: a && mine.length > 0 ? a.off : null,
    adjDefEpa: a && allowed.length > 0 ? a.def : null,
    strengthOfSchedule:
      sosOpps.length === 0 ? null : sosOpps.reduce((s, x) => s + x, 0) / sosOpps.length,
    missingness,
  };
}
