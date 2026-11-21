/**
 * Task 010 — isolation of shadow output, default-deny. Shadow forecasts
 * live in two places: the live model-forecast store (Task 006) and the
 * forecast ledger's evaluation sources (Task 087 shadow Elo and its
 * checkpoint pairing). `SHADOW_STORE_IMPORTS` are the identifiers of the
 * first; the isolation test allows them only in evaluation and monitoring
 * code. Every user-facing reader of the ledger passes its rows through
 * `userFacing`, which drops the second.
 */

import { EVALUATION_SOURCES } from "../forecast/team-strength/shadow-report.ts";

/** Identifiers that reach a shadow store (TypeScript and SQL names, and the store modules). */
export const SHADOW_STORE_IMPORTS: readonly string[] = [
  "liveModelForecasts",
  "live_model_forecasts",
  "liveModelOutcomes",
  "live_model_outcomes",
  "shadowRuns",
  "shadow_runs",
  "calibration/live-store",
  "synthesis/registry.json",
];

/** True for ledger rows written by shadow or evaluation code, never by the production path. */
export const isShadowSource = (source: string): boolean => EVALUATION_SOURCES.has(source);

/** The rows a user-facing reader may use: production rows only. */
export function userFacing<T extends { source: string }>(rows: readonly T[]): T[] {
  return rows.filter((r) => !isShadowSource(r.source));
}
