/**
 * Task 005 — the three independent models' candidate rows at one decision
 * time: one candidate per configuration, one row per game, every feature
 * built from data public at kickoff − offset. The walk-forward fit
 * (`fit-select.ts`) picks the configuration and maps features to a
 * probability. Games a model cannot see (no play-by-play, no prior game)
 * get no row — no forecast, never a guess. Pure apart from the inputs.
 */

import { type BenchGame, outcomeOf } from "../benchmark/forecaster.ts";
import { efficiencyFeatures, EFF_GRID, type EffIndex } from "./efficiency-indep.ts";
import type { Candidate, ModelRow } from "./fit-select.ts";
import { marginAt, MARGIN_GRID } from "./margin-rating.ts";
import { STAT_KEYS, teamRatesAt, type TeamStatGame } from "./team-stats.ts";

export interface IndepInputs {
  /** Every game from 2014 on (the margin model reads the season before). */
  allGames: readonly BenchGame[];
  /** The games to build rows for. */
  games: readonly BenchGame[];
  eff: EffIndex;
  teamStats: readonly TeamStatGame[];
  kickoffOf: (gameId: string) => number | undefined;
  offsetMs: number;
}

const row = (g: BenchGame, x: Record<string, number>): ModelRow => ({
  gameId: g.gameId,
  season: g.season,
  y: outcomeOf(g),
  x,
});

export function marginCandidates(i: IndepInputs): Candidate[] {
  return MARGIN_GRID.map((p) => ({
    key: `margin:hl${String(p.halfLifeWeeks)}:pw${String(p.prevWeight)}:l${String(p.lambda)}`,
    columns: ["const", "margin"],
    free: ["const", "margin"],
    rows: i.games.flatMap((g) => {
      const m = marginAt(i.allGames, g, g.kickoffMs - i.offsetMs, p);
      return m === null ? [] : [row(g, { const: 1, margin: m })];
    }),
  }));
}

export function efficiencyCandidates(i: IndepInputs): Candidate[] {
  return EFF_GRID.map((p) => ({
    key: `efficiency:prior${String(p.priorPlays)}`,
    columns: ["const", "home", "dOff", "dDef", "dPrior"],
    free: ["const", "home"],
    rows: i.games.flatMap((g) => {
      const f = efficiencyFeatures(i.eff, g, g.kickoffMs - i.offsetMs, p);
      return f ? [row(g, { const: 1, ...f })] : [];
    }),
  }));
}

export function teamStatsCandidates(i: IndepInputs): Candidate[] {
  const bySeason = new Map<number, TeamStatGame[]>();
  for (const r of i.teamStats) bySeason.set(r.season, [...(bySeason.get(r.season) ?? []), r]);
  return [2, 4, 8].map((k) => ({
    key: `team-stats:prior${String(k)}`,
    columns: ["const", "home", ...STAT_KEYS.map((s) => `d_${s}`)],
    free: ["const", "home"],
    rows: i.games.flatMap((g) => {
      const rows = [...(bySeason.get(g.season) ?? []), ...(bySeason.get(g.season - 1) ?? [])];
      if (!bySeason.has(g.season)) return [];
      const asOf = g.kickoffMs - i.offsetMs;
      const h = teamRatesAt(rows, g.home, g.season, asOf, i.kickoffOf, k);
      const a = teamRatesAt(rows, g.away, g.season, asOf, i.kickoffOf, k);
      const x: Record<string, number> = { const: 1, home: g.neutral ? 0 : 1 };
      for (const s of STAT_KEYS) x[`d_${s}`] = h[s] - a[s];
      return [row(g, x)];
    }),
  }));
}
