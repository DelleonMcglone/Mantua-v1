/**
 * Task 005 — independent model 2: opponent-adjusted efficiency.
 *
 * Team strength from how teams play, not whether they won: adjusted
 * offence and defence (EPA per play, each corrected for the opponents
 * faced and shrunk by `priorPlays` phantom plays — Task 085's
 * `adjustedEfficiency`, reused unchanged) over the current season's plays
 * from games that had ENDED by the decision time (kickoff + 3.5 h, by game
 * id, not by date, so a 1 pm game never informs a 4:25 pm forecast made at
 * 3:25 pm), plus last season's final adjusted net as the preseason prior.
 * Features are home minus away; the walk-forward fit maps them to a
 * probability. No market input; no results input. Pure.
 */

import { GAME_DURATION_MS } from "../benchmark/model-adapters.ts";
import type { BenchGame } from "../benchmark/forecaster.ts";
import type { TeamGameLine } from "../forecast/team-strength/pbp.ts";
import { adjustedEfficiency } from "../forecast/team-strength/snapshot.ts";

export const EFF_GRID = [{ priorPlays: 150 }, { priorPlays: 300 }, { priorPlays: 600 }] as const;
export type EffParams = (typeof EFF_GRID)[number];

export interface EffIndex {
  /** Season → lines with canonical team codes. */
  linesBySeason: ReadonlyMap<number, readonly TeamGameLine[]>;
  kickoffOf: (gameId: string) => number | undefined;
}

type Adjusted = ReturnType<typeof adjustedEfficiency>;
const cache = new Map<string, Adjusted>();

function adjusted(lines: readonly TeamGameLine[], key: string, p: EffParams): Adjusted {
  const k = `${key}|${String(p.priorPlays)}`;
  const hit = cache.get(k);
  if (hit) return hit;
  const v = adjustedEfficiency(lines, { priorPlays: p.priorPlays, iterations: 5 });
  cache.set(k, v);
  return v;
}

export interface EffFeatures {
  dOff: number;
  dDef: number;
  dPrior: number;
  home: number;
}

/** Features for `game` at `asOfMs`; null when the season has no play-by-play at all. */
export function efficiencyFeatures(
  idx: EffIndex,
  game: BenchGame,
  asOfMs: number,
  p: EffParams,
): EffFeatures | null {
  const season = idx.linesBySeason.get(game.season);
  if (!season) return null;
  const known = season.filter((l) => {
    const k = idx.kickoffOf(l.gameId);
    return k !== undefined && k + GAME_DURATION_MS <= asOfMs;
  });
  const cur = adjusted(known, `${String(game.season)}|${String(known.length)}`, p);
  const prevLines = idx.linesBySeason.get(game.season - 1) ?? [];
  const prev = adjusted(prevLines, `${String(game.season - 1)}|all|${String(prevLines.length)}`, p);
  const get = (m: Adjusted, t: string) => m.get(t) ?? { off: 0, def: 0, plays: 0, games: 0 };
  const h = get(cur, game.home);
  const a = get(cur, game.away);
  const net = (t: string) => get(prev, t).off - get(prev, t).def;
  return {
    dOff: h.off - a.off,
    dDef: a.def - h.def,
    dPrior: net(game.home) - net(game.away),
    home: game.neutral ? 0 : 1,
  };
}

/** Test hook: forget memoised adjustments. */
export const clearEfficiencyCache = (): void => {
  cache.clear();
};
