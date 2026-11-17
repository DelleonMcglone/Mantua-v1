/**
 * Task 004 (WS4) — snap counts: who is a starter, and who played.
 *
 * nflverse snap counts are keyed by Pro-Football-Reference id; injury
 * reports by GSIS id; `players.csv` maps one to the other. A player's role
 * at an as_of is his mean snap share (offense or defense, whichever is
 * larger) over his last four games that had ENDED by then, this season or
 * last. A player with no snap row in a game did not play it — the proxy
 * for the inactives list, used only at the inactives decision time.
 * Pure.
 */

import { GAME_DURATION_MS } from "../benchmark/model-adapters.ts";
import { num, readCsv, str } from "./csv.ts";

export interface SnapGame {
  gameId: string;
  season: number;
  share: number;
}

export interface SnapIndex {
  byPlayer: Map<string, SnapGame[]>;
  played: Set<string>;
}

export const playedKey = (gameId: string, playerId: string): string => `${gameId}|${playerId}`;

/** PFR id → GSIS id from nflverse `players.csv`. */
export function parseCrosswalk(csv: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of readCsv(csv)) {
    const pfr = str(r["pfr_id"]);
    const gsis = str(r["gsis_id"]);
    if (pfr && gsis) out.set(pfr, gsis);
  }
  return out;
}

export function parseSnaps(
  csv: string,
  crosswalk: ReadonlyMap<string, string>,
  into?: SnapIndex,
): SnapIndex {
  const idx = into ?? { byPlayer: new Map<string, SnapGame[]>(), played: new Set<string>() };
  for (const r of readCsv(csv)) {
    const id = crosswalk.get(r["pfr_player_id"] ?? "");
    const gameId = str(r["game_id"]);
    if (!id || !gameId || r["game_type"] === "PRE") continue;
    const share = Math.max(num(r["offense_pct"]) ?? 0, num(r["defense_pct"]) ?? 0);
    idx.played.add(playedKey(gameId, id));
    idx.byPlayer.set(id, [
      ...(idx.byPlayer.get(id) ?? []),
      { gameId, season: Number(r["season"]), share },
    ]);
  }
  return idx;
}

/** Mean snap share over the player's last four finished games (this season or last); 0 when none. */
export function starterShare(
  idx: SnapIndex,
  playerId: string,
  kickoffOf: (gameId: string) => number | undefined,
  asOfMs: number,
  season: number,
): number {
  const known = (idx.byPlayer.get(playerId) ?? [])
    .map((g) => ({ g, k: kickoffOf(g.gameId) }))
    .filter(
      ({ g, k }) =>
        k !== undefined &&
        k + GAME_DURATION_MS <= asOfMs &&
        g.season >= season - 1 &&
        g.season <= season,
    )
    .sort((a, b) => (b.k ?? 0) - (a.k ?? 0))
    .slice(0, 4);
  return known.length === 0 ? 0 : known.reduce((s, x) => s + x.g.share, 0) / known.length;
}
