/**
 * Serving a production model whose number is computed by the batch job
 * (owner, 2026-11-30). The estimator runs inside a request; the
 * quarterback-aware model (`v_adjustments`) cannot: it is a walk-forward
 * fit over ten seasons of play-by-play. So the same frozen code that
 * records its scored forecasts also writes its current forecast for each
 * upcoming game to `model_serving_forecasts`, and the serving path reads
 * that row. One implementation, so the served number and the scored
 * number cannot drift apart.
 *
 * This file is the pure part: which models are served this way, whether a
 * stored row is the model's current forecast for a game, and when the
 * batch job must refresh. Nothing here is read unless the lifecycle log
 * names the model as the slot's production model.
 */

import type { LiveDecision } from "../calibration/live.ts";

/** Production models served from `model_serving_forecasts`. */
export const STORE_SERVED: ReadonlySet<string> = new Set(["v_adjustments"]);

/** What each store-served model is, in the words shown beside its number. */
export const STORE_SERVED_METHOD: Readonly<Record<string, string>> = {
  v_adjustments:
    "Mantua's production model: a team rating from results, home field and the starting quarterbacks",
};

/** A stored forecast older than this is not served. */
export const SERVING_MAX_AGE_MS = 36 * 3_600_000;
/** A stored forecast made for a kickoff this far from the game's is not served (the game moved). */
export const KICKOFF_TOLERANCE_MS = 15 * 60_000;
/** The batch job refreshes at least this often while games are upcoming. */
export const REFRESH_AFTER_MS = 12 * 3_600_000;
/** How far ahead forecasts are kept. */
export const SERVING_HORIZON_MS = 8 * 86_400_000;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

export interface ServingRow {
  model: string;
  modelVersion: string;
  gameId: string;
  providerEventId: string;
  decision: LiveDecision;
  pHomeWin: number;
  kickoffMs: number;
  computedMs: number;
}

export type StoredForecast =
  | { homeBps: number; decision: LiveDecision; computedAt: string }
  | { homeBps: null; reason: string };

/**
 * @param row the stored row for this model, version and game, or null
 * @param game the game as the feed has it now
 * @param nowMs the clock
 * @returns the model's current home-win probability, or why there is none
 */
export function currentForecast(
  row: ServingRow | null,
  game: { status: string; kickoffMs: number },
  nowMs: number,
): StoredForecast {
  if (game.status !== "scheduled" || nowMs >= game.kickoffMs)
    return { homeBps: null, reason: "it forecasts a game only before kickoff" };
  if (row === null) return { homeBps: null, reason: "it has no forecast for this game yet" };
  if (Math.abs(row.kickoffMs - game.kickoffMs) > KICKOFF_TOLERANCE_MS)
    return { homeBps: null, reason: "its forecast was made for a different kickoff time" };
  if (nowMs - row.computedMs > SERVING_MAX_AGE_MS)
    return { homeBps: null, reason: "its last forecast for this game is more than 36 hours old" };
  if (!Number.isFinite(row.pHomeWin) || row.pHomeWin <= 0 || row.pHomeWin >= 1)
    return { homeBps: null, reason: "its stored forecast is not a probability" };
  return {
    homeBps: Math.round(row.pHomeWin * 10_000),
    decision: row.decision,
    computedAt: new Date(row.computedMs).toISOString(),
  };
}

export interface UpcomingGame {
  gameId: string;
  kickoffMs: number;
}

/** The information rule a forecast computed now is built under: the final hour uses the inactives rule. */
export const modeAt = (kickoffMs: number, nowMs: number): LiveDecision =>
  nowMs >= kickoffMs - HOUR_MS ? "inactives" : "report";

/** Unplayed games kicking off inside the serving horizon. */
export function upcoming<T extends UpcomingGame>(games: readonly T[], nowMs: number): T[] {
  return games.filter((g) => g.kickoffMs > nowMs && g.kickoffMs - nowMs <= SERVING_HORIZON_MS);
}

/**
 * Whether the batch job must recompute now. It is expensive (a full model
 * build), so it runs only when a stored number is missing or out of date.
 *
 * @param games upcoming games (see `upcoming`)
 * @param rows the stored rows for the production model and version
 * @param nowMs the clock
 * @returns the reason to refresh, or null when every stored forecast is current
 */
export function refreshReason(
  games: readonly UpcomingGame[],
  rows: readonly Pick<ServingRow, "gameId" | "decision" | "kickoffMs" | "computedMs">[],
  nowMs: number,
): string | null {
  if (games.length === 0) return null;
  const byGame = new Map(rows.map((r) => [r.gameId, r]));
  for (const g of games) {
    const r = byGame.get(g.gameId);
    if (!r) return `no stored forecast for ${g.gameId}`;
    if (Math.abs(r.kickoffMs - g.kickoffMs) > KICKOFF_TOLERANCE_MS)
      return `${g.gameId} moved since its forecast`;
    if (modeAt(g.kickoffMs, nowMs) === "inactives" && r.decision !== "inactives")
      return `${g.gameId} is inside its final hour`;
    if (nowMs >= g.kickoffMs - DAY_MS && r.computedMs < g.kickoffMs - DAY_MS)
      return `${g.gameId} is inside its final day`;
    if (nowMs - r.computedMs > REFRESH_AFTER_MS)
      return `the forecast for ${g.gameId} is more than 12 hours old`;
  }
  return null;
}

export interface ScheduledForServing extends UpcomingGame {
  season: number;
  /** The feed's event id for the game, null when the schedule file has none yet. */
  espnId: string | null;
}

export interface PlannedServing {
  model: string;
  modelVersion: string;
  gameId: string;
  providerEventId: string;
  season: number;
  decision: LiveDecision;
  pHomeWin: number;
  kickoffMs: number;
}

/**
 * The rows a refresh writes: one per upcoming game the model has a valid
 * probability for, under the information rule in force now.
 *
 * @param predictions the model's home-win probabilities by game, per rule
 * @returns the rows, and the games left out with the reason
 */
export function planServing(
  ref: { model: string; version: string },
  games: readonly ScheduledForServing[],
  predictions: ReadonlyMap<LiveDecision, ReadonlyMap<string, number>>,
  nowMs: number,
): { rows: PlannedServing[]; skipped: { gameId: string; reason: string }[] } {
  const rows: PlannedServing[] = [];
  const skipped: { gameId: string; reason: string }[] = [];
  for (const g of games) {
    const decision = modeAt(g.kickoffMs, nowMs);
    const p = predictions.get(decision)?.get(g.gameId);
    if (g.espnId === null || g.espnId === "") {
      skipped.push({ gameId: g.gameId, reason: "the schedule has no feed id for it yet" });
    } else if (p === undefined) {
      skipped.push({ gameId: g.gameId, reason: "the model gave no forecast" });
    } else if (!Number.isFinite(p) || p <= 0 || p >= 1) {
      skipped.push({ gameId: g.gameId, reason: "the model's output is not a probability" });
    } else {
      rows.push({
        model: ref.model,
        modelVersion: ref.version,
        gameId: g.gameId,
        providerEventId: g.espnId,
        season: g.season,
        decision,
        pHomeWin: p,
        kickoffMs: g.kickoffMs,
      });
    }
  }
  return { rows, skipped };
}
