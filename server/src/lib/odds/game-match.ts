/**
 * Task 001 (D-152) — provider events onto canonical games.
 *
 * Identity never comes from the provider's event id: The Odds API issues a
 * new id when a kickoff moves by more than eight hours, so a postponed game
 * has two. A game is identified by its pair of teams and a kickoff within
 * `MATCH_WINDOW_MS` of the schedule's. The schedule's home designation is
 * canonical; a provider that swaps the sides (neutral-site games) is still
 * matched, and flagged. Two schedule games for the same pair inside the
 * window is `ambiguous`, an unknown team or no game in the window is
 * `unmatched`; both carry a reason and are stored, never dropped. Pure.
 */

import type { GameMatchStatus } from "../../db/schema/odds-games.ts";
import { teamKeyFromName } from "./team-map.ts";

export const MATCH_WINDOW_MS = 72 * 3_600_000;

export interface MatchEvent {
  providerEventId: string;
  homeTeamName: string;
  awayTeamName: string;
  commenceMs: number;
}

export interface MatchGame {
  gameId: string;
  homeTeamKey: string;
  awayTeamKey: string;
  kickoffMs: number;
}

export type MatchMethod = "teams+kickoff" | "teams+kickoff-swapped" | "none";

export interface MatchResult {
  providerEventId: string;
  canonicalGameId: string | null;
  status: GameMatchStatus;
  method: MatchMethod;
  homeAwaySwapped: boolean;
  /** Provider kickoff minus schedule kickoff, minutes; null when unmatched. */
  kickoffDeltaMinutes: number | null;
  detail: Record<string, unknown>;
}

const unmatched = (e: MatchEvent, detail: Record<string, unknown>): MatchResult => ({
  providerEventId: e.providerEventId,
  canonicalGameId: null,
  status: "unmatched",
  method: "none",
  homeAwaySwapped: false,
  kickoffDeltaMinutes: null,
  detail,
});

/**
 * Match provider events to schedule games.
 * @param events the provider's events (one snapshot, or the live board)
 * @param games the canonical schedule for the relevant season(s)
 * @param windowMs how far a provider kickoff may sit from the schedule's
 */
export function matchEvents(
  events: readonly MatchEvent[],
  games: readonly MatchGame[],
  windowMs: number = MATCH_WINDOW_MS,
): MatchResult[] {
  return events.map((e) => {
    const home = teamKeyFromName(e.homeTeamName);
    const away = teamKeyFromName(e.awayTeamName);
    if (home === null) return unmatched(e, { reason: "unknown_team", name: e.homeTeamName });
    if (away === null) return unmatched(e, { reason: "unknown_team", name: e.awayTeamName });
    const candidates = games.filter(
      (g) =>
        ((g.homeTeamKey === home && g.awayTeamKey === away) ||
          (g.homeTeamKey === away && g.awayTeamKey === home)) &&
        Math.abs(g.kickoffMs - e.commenceMs) <= windowMs,
    );
    if (candidates.length === 0) {
      return unmatched(e, { reason: "no_schedule_game_in_window", home, away });
    }
    if (candidates.length > 1) {
      return {
        ...unmatched(e, { reason: "several_schedule_games_in_window" }),
        status: "ambiguous",
        detail: { candidates: candidates.map((g) => g.gameId) },
      };
    }
    const g = candidates[0];
    const swapped = g.homeTeamKey !== home;
    return {
      providerEventId: e.providerEventId,
      canonicalGameId: g.gameId,
      status: "matched",
      method: swapped ? "teams+kickoff-swapped" : "teams+kickoff",
      homeAwaySwapped: swapped,
      kickoffDeltaMinutes: Math.round((e.commenceMs - g.kickoffMs) / 60_000),
      detail: {},
    };
  });
}

/** Schedule games that no event matched — the other half of "nothing is dropped silently". */
export function unmatchedGames<G extends MatchGame>(
  games: readonly G[],
  results: readonly MatchResult[],
): G[] {
  const hit = new Set(results.map((r) => r.canonicalGameId).filter((id) => id !== null));
  return games.filter((g) => !hit.has(g.gameId));
}
