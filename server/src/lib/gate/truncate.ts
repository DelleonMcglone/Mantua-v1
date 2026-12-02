/**
 * Task 011 — future-data truncation for the look-ahead audit. At time T,
 * a game is known only once final (kickoff + 3.5 h ≤ T, the models' own
 * rule): every other game loses its score and recorded starters, and its
 * QB rows, snap rows, play-by-play lines and team stats are removed;
 * injury report rows dated after T are removed; a closing line is kept
 * only for games that had kicked off by T. The context is rebuilt with
 * its own constructor. A forecast at T rebuilt from this data must equal
 * the original exactly, or it read something it could not have known.
 * `keep` puts one source back for one game (its snap rows, or its recorded
 * starters), to name the input a changed forecast depended on.
 */

import { buildContext } from "../adjust/context.ts";
import { rowAsOf } from "../adjust/injuries.ts";
import { GAME_DURATION_MS } from "../benchmark/model-adapters.ts";
import type { ModelData } from "../../scripts/models-data.ts";

export interface Keep {
  gameId: string;
  snaps?: boolean;
  starters?: boolean;
}

export function truncateAt(d: ModelData, T: number, keep?: Keep): ModelData {
  const kick = d.ctx.kickoffOf;
  const final = (id: string) => {
    const k = kick(id);
    return k !== undefined && k + GAME_DURATION_MS <= T;
  };
  const kept = (id: string, what: "snaps" | "starters") =>
    keep?.gameId === id && keep[what] === true;
  const games = d.ctx.games.map((g) =>
    final(g.gameId) ? g : { ...g, homeScore: null, awayScore: null },
  );
  const extras = new Map(
    [...d.ctx.extras].map(([id, x]) => [
      id,
      final(id) || kept(id, "starters") ? x : { ...x, homeQb: null, awayQb: null },
    ]),
  );
  const weekKick = new Map<string, number>();
  for (const g of d.ctx.games)
    for (const t of [g.home, g.away])
      weekKick.set(`${String(g.season)}|${String(g.week)}|${t}`, g.kickoffMs);
  const injuries = [...d.ctx.injuries.values()].flat().filter((r) => {
    const k = weekKick.get(`${String(r.season)}|${String(r.week)}|${r.team}`);
    return k !== undefined && rowAsOf(r, k) <= T;
  });
  const qbGames = new Map(
    [...d.ctx.qbGames].map(([p, rows]) => [p, rows.filter((r) => final(r.gameId))]),
  );
  const snaps = {
    byPlayer: new Map(
      [...d.ctx.snaps.byPlayer].map(([p, rows]) => [p, rows.filter((r) => final(r.gameId))]),
    ),
    played: new Set(
      [...d.ctx.snaps.played].filter(
        (k) => final(k.split("|")[0]) || kept(k.split("|")[0], "snaps"),
      ),
    ),
  };
  return {
    ctx: buildContext(games, extras, injuries, qbGames, snaps),
    linesBySeason: new Map(
      [...d.linesBySeason].map(([s, rows]) => [s, rows.filter((r) => final(r.gameId))]),
    ),
    teamStats: d.teamStats.filter((r) => final(r.gameId)),
    closing: new Map(
      [...d.closing].filter(([id]) => {
        const k = kick(id);
        return k !== undefined && k <= T;
      }),
    ),
  };
}
