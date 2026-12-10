/**
 * Task 115 — one `SeasonGame` per finished NFL game of a season, from
 * stored rows only. Preseason and unfinished games never count; twin rows
 * of one game (two providers, game-snapshot.ts) are merged field by field.
 * Each game's line, points per period and turnovers are read by
 * game-parts.ts. Pure.
 */
import { seasonKindOf, seasonYearOf, TWIN_WINDOW_MS } from "../sports/game-snapshot.ts";
import {
  closing,
  periodPoints,
  turnovers,
  type LineInput,
  type ScoringPlayInput,
} from "./game-parts.ts";
import type { SeasonGame } from "./types.ts";

export interface SeasonEventInput {
  providerEventId: string;
  startsAt: Date;
  status: string;
  seasonType?: string | null;
  homeTeamKey: string | null;
  awayTeamKey: string | null;
  homeTeam: string;
  awayTeam: string;
  homeScore: number | null;
  awayScore: number | null;
  teamTotals?: unknown;
}

export interface SeasonExtras {
  /** Recorded sportsbook lines per providerEventId. */
  lines?: Readonly<Record<string, readonly LineInput[]>>;
  /** Stored scoring plays per providerEventId. */
  scoringPlays?: Readonly<Record<string, readonly ScoringPlayInput[]>>;
}

function toGame(e: SeasonEventInput, x: SeasonExtras): SeasonGame | null {
  if (e.status !== "final" || e.homeScore === null || e.awayScore === null) return null;
  if (e.homeTeamKey === null || e.awayTeamKey === null) return null;
  const kind = seasonKindOf(e, "nfl");
  if (kind === "preseason") return null;
  const line = closing(x.lines?.[e.providerEventId] ?? [], e.startsAt.getTime());
  const plays = x.scoringPlays?.[e.providerEventId] ?? [];
  return {
    providerEventId: e.providerEventId,
    startsAt: e.startsAt,
    phase: kind,
    homeKey: e.homeTeamKey,
    awayKey: e.awayTeamKey,
    homeName: e.homeTeam,
    awayName: e.awayTeam,
    homeScore: e.homeScore,
    awayScore: e.awayScore,
    closingHomeBps: line.bps,
    closingHomeSpread: line.spread,
    periodPoints: plays.length
      ? periodPoints(plays, { home: e.homeScore, away: e.awayScore })
      : null,
    turnovers: turnovers(e.teamTotals),
  };
}

const merge = (a: SeasonGame, b: SeasonGame): SeasonGame => ({
  ...a,
  closingHomeBps: a.closingHomeBps ?? b.closingHomeBps,
  closingHomeSpread: a.closingHomeSpread ?? b.closingHomeSpread,
  periodPoints: a.periodPoints ?? b.periodPoints,
  turnovers: a.turnovers ?? b.turnovers,
});

/**
 * @param season the season year (the NFL year runs March to February)
 * @param events stored event rows, any order
 * @param extras stored lines and scoring plays, by providerEventId
 * @returns the season's finished games, oldest first, one per game
 */
export function buildSeasonGames(
  season: number,
  events: readonly SeasonEventInput[],
  extras: SeasonExtras = {},
): SeasonGame[] {
  const games = events
    .filter((e) => seasonYearOf(e.startsAt) === season)
    .map((e) => toGame(e, extras))
    .filter((g): g is SeasonGame => g !== null)
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const kept: SeasonGame[] = [];
  for (const g of games) {
    const pairing = `${g.homeKey}|${g.awayKey}`;
    const twin = kept.findIndex(
      (k) =>
        `${k.homeKey}|${k.awayKey}` === pairing &&
        Math.abs(k.startsAt.getTime() - g.startsAt.getTime()) < TWIN_WINDOW_MS,
    );
    if (twin === -1) kept.push(g);
    else kept[twin] = merge(kept[twin], g);
  }
  return kept;
}
