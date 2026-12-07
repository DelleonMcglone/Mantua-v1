/**
 * Beta iteration 5 — the Mantua score for every upcoming game in one read,
 * for the markets page. Each stored forecast passes the same rule the
 * single-game analysis applies (`currentForecast`: before kickoff, made for
 * this kickoff, under 36 hours old, a probability), so a game shows the
 * same number in the list and in its analysis, or none in both. Pure.
 */

import { EDGE_NOTE } from "./score-model.ts";
import { currentForecast, STORE_SERVED_METHOD, type ServingRow } from "./serving-forecast.ts";
import type { ModelRef } from "./types.ts";

export interface ScoredGame {
  providerEventId: string;
  status: string;
  kickoffMs: number;
}

export interface PublicScore {
  providerEventId: string;
  /** Mantua's probability that the home team wins, bps. */
  homeBps: number;
  computedAt: string;
}

export type PublicScores =
  | { status: "off"; scores: [] }
  | { status: "on"; model: string; method: string; note: string; scores: PublicScore[] };

export const SCORES_OFF: PublicScores = { status: "off", scores: [] };

/**
 * @param ref the score model, or null when the switch is off or it is not registered
 * @param rows its stored forecasts
 * @param games the feed's rows for those games, as they are now
 */
export function publicScores(
  ref: ModelRef | null,
  rows: readonly ServingRow[],
  games: readonly ScoredGame[],
  nowMs: number,
): PublicScores {
  if (ref === null) return SCORES_OFF;
  const byId = new Map(games.map((g) => [g.providerEventId, g]));
  const scores: PublicScore[] = [];
  for (const row of rows) {
    const game = byId.get(row.providerEventId);
    if (!game) continue;
    const f = currentForecast(row, game, nowMs);
    if (f.homeBps === null) continue;
    scores.push({
      providerEventId: row.providerEventId,
      homeBps: f.homeBps,
      computedAt: f.computedAt,
    });
  }
  return {
    status: "on",
    model: ref.model,
    method: STORE_SERVED_METHOD[ref.model] ?? "Mantua's model",
    note: EDGE_NOTE,
    scores,
  };
}
