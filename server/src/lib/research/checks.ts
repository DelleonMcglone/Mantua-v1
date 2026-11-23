/**
 * Task 030 — the two checks every finding carries.
 *
 * Already in Mantua? An injury or suspension finding is compared with
 * Task 004's injury report rows for the player's game, as known at the
 * check time (`rowsKnownAt`): the same status class is "yes", a
 * different one or none (for an unavailable player) is "no". No
 * designation reads as available, as Task 004 does. Lineup findings are
 * "unknown" (Mantua holds no lineup input to compare); coaching, travel
 * and other findings are "not applicable" (no model takes them).
 *
 * Already priced? The linked contract's mid before publication against
 * its latest mid (Task 012 books, else Task 001 consensus). A move of at
 * least PRICED_THRESHOLD probability points reads as "moved".
 */

import { rowsKnownAt, type InjuryRow } from "../adjust/injuries.ts";
import type { CanonicalGame } from "../odds/schedule.ts";
import { fromReportStatus } from "./status.ts";
import type { Finding, InMantua, Priced } from "./types.ts";

export const PRICED_THRESHOLD = 0.02;
const UNAVAILABLE = ["out", "injured_reserve", "suspended", "doubtful"];

/**
 * @param f the finding (type, status class and entities)
 * @param rows Task 004 injury rows
 * @param games the canonical schedule
 * @param atMs when the check is made
 */
export function inMantua(
  f: Pick<Finding, "type" | "statusClass" | "entities">,
  rows: readonly InjuryRow[],
  games: readonly CanonicalGame[],
  atMs: number,
): InMantua {
  if (f.type === "coaching" || f.type === "travel" || f.type === "other")
    return { reflected: "not_applicable", detail: "Mantua's models take no input of this kind" };
  if (f.type === "lineup")
    return { reflected: "unknown", detail: "Mantua holds no lineup input to compare with" };
  const player = f.entities.playerIds[0];
  const game = games.find((g) => f.entities.gameIds.includes(g.gameId));
  if (!player || !game || !f.statusClass)
    return { reflected: "unknown", detail: "no linked player, game or status to compare" };
  const team = (k: string) => k.replace(/^nfl:/, "");
  const known = rowsKnownAt(
    rows.filter(
      (r) =>
        r.playerId === player &&
        r.season === game.season &&
        r.week === game.week &&
        (r.team === team(game.homeTeamKey) || r.team === team(game.awayTeamKey)),
    ),
    game.kickoffMs,
    atMs,
  );
  const row = known.at(-1);
  if (!row)
    return f.statusClass === "available"
      ? {
          reflected: "yes",
          detail: "no designation in Mantua's injury input, which reads as available",
        }
      : {
          reflected: "no",
          detail: "Mantua's injury input (Task 004) has no status for this player and game yet",
        };
  const cls = fromReportStatus(row.status);
  const same = cls === f.statusClass || (cls === "out" && UNAVAILABLE.includes(f.statusClass));
  return same
    ? { reflected: "yes", detail: `Task 004 injury report: ${row.status}` }
    : { reflected: "no", detail: `Mantua's input (Task 004 injury report) says ${row.status}` };
}

export interface PricePoint {
  ms: number;
  /** Mid probability of the game's home-win contract. */
  mid: number;
}

/**
 * @param publishedMs when the finding's first source published it
 * @param series the linked contract's mids, any order
 * @param venue where the mids come from
 * @param atMs when the check is made
 */
export function priced(
  publishedMs: number,
  series: readonly PricePoint[],
  venue: string | null,
  atMs: number,
): Priced {
  const pts = [...series].filter((p) => p.ms <= atMs).sort((a, b) => a.ms - b.ms);
  const before = pts.filter((p) => p.ms <= publishedMs).at(-1);
  const last = pts.at(-1);
  if (!before || !last || last.ms <= publishedMs)
    return {
      judgement: "no_market_data",
      movePoints: null,
      venue,
      fromMs: null,
      toMs: null,
      threshold: PRICED_THRESHOLD,
    };
  const move = Math.round((last.mid - before.mid) * 10_000) / 10_000;
  return {
    judgement: Math.abs(move) >= PRICED_THRESHOLD ? "moved" : "no_move",
    movePoints: move,
    venue,
    fromMs: before.ms,
    toMs: last.ms,
    threshold: PRICED_THRESHOLD,
  };
}
