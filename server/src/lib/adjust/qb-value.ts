/**
 * Task 004 (WS3) — how good a quarterback is, as known at a moment.
 *
 * Value = expected points added per dropback (passing + rushing EPA over
 * attempts + sacks + carries) over the player's games in the current and
 * previous season that had ENDED by the as_of (kickoff + 3.5 h), shrunk
 * toward a replacement-level prior (−0.10 EPA per dropback, weight 200
 * dropbacks) so rookies and backups with little data sit near replacement.
 * It follows the player, not the team, so a traded QB keeps his value.
 * `DROPBACKS_PER_GAME` turns a per-dropback gap into points per game.
 * Pure; the parser reads nflverse `stats_player_week` files.
 */

import { GAME_DURATION_MS } from "../benchmark/model-adapters.ts";
import { num, readCsv, str } from "./csv.ts";
import { teamCode } from "./teams.ts";

export const QB_PRIOR = { epaPerDropback: -0.1, dropbacks: 200 } as const;
export const DROPBACKS_PER_GAME = 35;

export interface QbGame {
  playerId: string;
  season: number;
  gameId: string;
  team: string;
  dropbacks: number;
  epa: number;
}

/** Quarterback rows of a weekly player-stats file, grouped by player. */
export function parseQbGames(
  csv: string,
  into: Map<string, QbGame[]> = new Map(),
): Map<string, QbGame[]> {
  for (const r of readCsv(csv)) {
    const id = str(r["player_id"]);
    const gameId = str(r["game_id"]);
    if (r["position"] !== "QB" || !id || !gameId) continue;
    const dropbacks =
      (num(r["attempts"]) ?? 0) + (num(r["sacks_suffered"]) ?? 0) + (num(r["carries"]) ?? 0);
    if (dropbacks === 0) continue;
    const g: QbGame = {
      playerId: id,
      season: Number(r["season"]),
      gameId,
      team: teamCode(r["team"] ?? ""),
      dropbacks,
      epa: (num(r["passing_epa"]) ?? 0) + (num(r["rushing_epa"]) ?? 0),
    };
    into.set(id, [...(into.get(id) ?? []), g]);
  }
  return into;
}

/**
 * Shrunk EPA per dropback as of a moment.
 * @param games the player's games (any order); null for an unknown player
 * @param kickoffOf kickoff time of a game id, unix ms
 * @param season the forecast's season (the window is this season and the one before)
 */
export function qbValueAt(
  games: readonly QbGame[] | undefined,
  kickoffOf: (gameId: string) => number | undefined,
  asOfMs: number,
  season: number,
): number {
  let epa = QB_PRIOR.epaPerDropback * QB_PRIOR.dropbacks;
  let db = QB_PRIOR.dropbacks;
  for (const g of games ?? []) {
    const k = kickoffOf(g.gameId);
    if (
      k === undefined ||
      k + GAME_DURATION_MS > asOfMs ||
      g.season < season - 1 ||
      g.season > season
    )
      continue;
    epa += g.epa;
    db += g.dropbacks;
  }
  return epa / db;
}
