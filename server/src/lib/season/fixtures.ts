/**
 * Task 115 — test fixtures for the season analyses: one finished game in
 * a line, with only the fields a test cares about. Imported by tests only.
 */
import type { PeriodPoints, SeasonGame, SeasonPhase } from "./types.ts";

export interface GameSpec {
  id: string;
  home: string;
  away: string;
  /** [home, away] final score. */
  score: [number, number];
  /** Kickoff, ISO; defaults to 2026-10-04 17:00 UTC. */
  at?: string;
  phase?: SeasonPhase;
  bps?: number | null;
  spread?: number | null;
  periods?: PeriodPoints | null;
  turnovers?: [number, number] | null;
}

/** A finished game with the given fields and nulls elsewhere. */
export function seasonGame(s: GameSpec): SeasonGame {
  return {
    providerEventId: s.id,
    startsAt: new Date(s.at ?? "2026-10-04T17:00:00Z"),
    phase: s.phase ?? "regular",
    homeKey: s.home,
    awayKey: s.away,
    homeName: s.home.replace("nfl:", ""),
    awayName: s.away.replace("nfl:", ""),
    homeScore: s.score[0],
    awayScore: s.score[1],
    closingHomeBps: s.bps ?? null,
    closingHomeSpread: s.spread ?? null,
    periodPoints: s.periods ?? null,
    turnovers: s.turnovers ? { home: s.turnovers[0], away: s.turnovers[1] } : null,
  };
}

/** The ISO kickoff `n` weeks after 2026-09-13 17:00 UTC. */
export const week = (n: number): string =>
  new Date(Date.parse("2026-09-13T17:00:00Z") + n * 7 * 86_400_000).toISOString();
