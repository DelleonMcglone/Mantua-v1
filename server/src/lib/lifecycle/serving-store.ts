/**
 * Reading and writing `model_serving_forecasts` (migration 0059): the
 * current forecast of a store-served production model. The database
 * stamps `computed_at` on every write and refuses a row at or after
 * kickoff. See serving-forecast.ts for the rules.
 */

import { and, eq, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { modelServingForecasts } from "../../db/schema/model-serving.ts";
import type { LiveDecision } from "../calibration/live.ts";
import type { ServingRow } from "./serving-forecast.ts";
import type { ModelRef } from "./types.ts";

const toRow = (r: typeof modelServingForecasts.$inferSelect): ServingRow => ({
  model: r.model,
  modelVersion: r.modelVersion,
  gameId: r.gameId,
  providerEventId: r.providerEventId,
  decision: r.decision as LiveDecision,
  pHomeWin: r.pHomeWin,
  kickoffMs: r.kickoffAt.getTime(),
  computedMs: r.computedAt.getTime(),
});

/** The stored forecast of one model version for one game of the feed, or null. */
export async function readServingForecast(
  db: DB,
  ref: ModelRef,
  providerEventId: string,
): Promise<ServingRow | null> {
  const rows = await db
    .select()
    .from(modelServingForecasts)
    .where(
      and(
        eq(modelServingForecasts.model, ref.model),
        eq(modelServingForecasts.modelVersion, ref.version),
        eq(modelServingForecasts.providerEventId, providerEventId),
      ),
    )
    .limit(1);
  const r = rows.at(0);
  return r ? toRow(r) : null;
}

/** Every stored forecast of one model version. */
export async function listServingForecasts(db: DB, ref: ModelRef): Promise<ServingRow[]> {
  const rows = await db
    .select()
    .from(modelServingForecasts)
    .where(
      and(
        eq(modelServingForecasts.model, ref.model),
        eq(modelServingForecasts.modelVersion, ref.version),
      ),
    );
  return rows.map(toRow);
}

export interface ServingWrite {
  model: string;
  modelVersion: string;
  gameId: string;
  providerEventId: string;
  season: number;
  decision: LiveDecision;
  pHomeWin: number;
  kickoffMs: number;
  inputs: Record<string, unknown>;
}

/**
 * Replace each game's stored forecast. One statement per row, so a game
 * crossing kickoff between the check and the write is refused by the
 * database on its own.
 *
 * @returns how many rows were written and how many the database refused
 */
export async function writeServingForecasts(
  db: DB,
  rows: readonly ServingWrite[],
): Promise<{ written: number; refused: number }> {
  let written = 0;
  let refused = 0;
  for (const r of rows) {
    try {
      await db
        .insert(modelServingForecasts)
        .values({
          model: r.model,
          modelVersion: r.modelVersion,
          gameId: r.gameId,
          providerEventId: r.providerEventId,
          season: r.season,
          decision: r.decision,
          pHomeWin: r.pHomeWin,
          kickoffAt: new Date(r.kickoffMs),
          inputs: r.inputs,
        })
        .onConflictDoUpdate({
          target: [
            modelServingForecasts.model,
            modelServingForecasts.modelVersion,
            modelServingForecasts.gameId,
          ],
          set: {
            providerEventId: r.providerEventId,
            decision: r.decision,
            pHomeWin: r.pHomeWin,
            kickoffAt: new Date(r.kickoffMs),
            inputs: r.inputs,
            computedAt: sql`now()`,
          },
        });
      written += 1;
    } catch {
      refused += 1;
    }
  }
  return { written, refused };
}
