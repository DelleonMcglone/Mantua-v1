/**
 * Task 031 — official status events (Task 004 data): a player's status
 * for a game changing between observations — a new designation, a move
 * between Out, Doubtful and Questionable, a return to available, or an
 * inactive. Observations come from the official injury report (nflverse,
 * at its filing or report time) and from the injury feed Mantua ingests;
 * the previous status per player and game comes from what the monitor
 * has already seen. A quarterback's change is noted as a starter
 * change (its severity rule makes it high). Pure.
 */

import type { MonitorSettings } from "./settings.ts";
import type { Signal } from "./types.ts";

export interface StatusObservation {
  source: "official_report" | "injury_feed";
  id: string;
  tier: "official" | "established";
  playerId: string;
  playerName: string;
  teamKey: string;
  position: string;
  gameId: string;
  /** Status class (Task 030 vocabulary): out, injured_reserve, doubtful, questionable, available… */
  statusClass: string;
  rawStatus: string;
  publishedMs: number;
}

export const statusKey = (playerId: string, gameId: string): string => `${playerId}|${gameId}`;

/**
 * @param observations observations published in the run's window, any order
 * @param previous the last status class seen per player and game (statusKey)
 * @param detectedMs when the monitor saw them
 * @param _s the monitor settings (no threshold applies to status changes in version 1)
 * @returns one signal per change, oldest first; `previous` is not modified
 */
export function statusSignals(
  observations: readonly StatusObservation[],
  previous: ReadonlyMap<string, string>,
  detectedMs: number,
  _s: MonitorSettings,
): Signal[] {
  const seen = new Map(previous);
  const out: Signal[] = [];
  for (const o of [...observations].sort((a, b) => a.publishedMs - b.publishedMs)) {
    const k = statusKey(o.playerId, o.gameId);
    const before = seen.get(k) ?? "available";
    seen.set(k, o.statusClass);
    if (before === o.statusClass) continue;
    const qb = o.position === "QB" ? " (starting quarterback status)" : "";
    out.push({
      stream: "status",
      type: "injury_status",
      source: { kind: o.source, id: o.id, tier: o.tier, url: null },
      entities: {
        gameIds: [o.gameId],
        teamKeys: [o.teamKey],
        playerIds: [o.playerId],
        contractIds: [],
      },
      statusClass: o.statusClass,
      position: o.position,
      eventMs: o.publishedMs,
      publishedMs: o.publishedMs,
      detectedMs,
      magnitude: null,
      measure: null,
      venue: null,
      detail: `${o.playerName} (${o.position}, ${o.teamKey.replace(/^nfl:/, "")}): ${before} → ${o.rawStatus}${qb}`,
    });
  }
  return out;
}
