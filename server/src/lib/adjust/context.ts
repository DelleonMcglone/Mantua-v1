/**
 * Task 004 — the indexes every feature reads, built once from the
 * sources: kickoff by game id, each team's quarterback starts (from the
 * schedule's starter ids), injury rows by season / week / team, and the
 * QB and snap indexes. Pure apart from what the caller loads.
 */

import type { BenchGame } from "../benchmark/forecaster.ts";
import type { InjuryRow } from "./injuries.ts";
import type { TeamStart } from "./qb-adjust.ts";
import type { QbGame } from "./qb-value.ts";
import type { GameExtra } from "./schedule-extras.ts";
import type { SnapIndex } from "./snaps.ts";

export interface AdjustContext {
  games: readonly BenchGame[];
  extras: ReadonlyMap<string, GameExtra>;
  kickoffOf: (gameId: string) => number | undefined;
  startsByTeam: ReadonlyMap<string, TeamStart[]>;
  injuries: ReadonlyMap<string, InjuryRow[]>;
  qbGames: ReadonlyMap<string, QbGame[]>;
  snaps: SnapIndex;
}

export const teamWeekKey = (season: number, week: number, team: string): string =>
  `${String(season)}|${String(week)}|${team}`;

export function buildContext(
  games: readonly BenchGame[],
  extras: ReadonlyMap<string, GameExtra>,
  injuries: readonly InjuryRow[],
  qbGames: ReadonlyMap<string, QbGame[]>,
  snaps: SnapIndex,
): AdjustContext {
  const kick = new Map(games.map((g) => [g.gameId, g.kickoffMs]));
  const starts = new Map<string, TeamStart[]>();
  for (const g of games) {
    const x = extras.get(g.gameId);
    for (const [team, qb] of [
      [g.home, x?.homeQb],
      [g.away, x?.awayQb],
    ] as const) {
      if (!qb) continue;
      starts.set(team, [
        ...(starts.get(team) ?? []),
        { gameId: g.gameId, season: g.season, kickoffMs: g.kickoffMs, qb },
      ]);
    }
  }
  const inj = new Map<string, InjuryRow[]>();
  for (const r of injuries) {
    const k = teamWeekKey(r.season, r.week, r.team);
    inj.set(k, [...(inj.get(k) ?? []), r]);
  }
  return {
    games,
    extras,
    kickoffOf: (id) => kick.get(id),
    startsByTeam: starts,
    injuries: inj,
    qbGames,
    snaps,
  };
}
