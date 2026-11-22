/**
 * Task 024 — the correlation model as a slate simulation takes it, from
 * stored data: the model version in force and, for the games asked for,
 * the correlation between two games' home results (their teams and week
 * come from the canonical schedule). Read-only.
 */

import { inArray } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import type { SlateCorrelation } from "../scenarios/slate-pnl.ts";
import { homeRho, modelAt, readModels, type GameMeta } from "./correlation-model.ts";

/**
 * @param db the Drizzle client
 * @param gameIds the games on the slate
 * @param asOf unix ms
 * @returns the correlation to simulate with, or null when no model version is in force yet
 */
export async function slateCorrelation(
  db: DB,
  gameIds: readonly string[],
  asOf: number,
): Promise<SlateCorrelation | null> {
  const model = modelAt(readModels(), asOf);
  if (!model) return null;
  const rows = gameIds.length
    ? await db
        .select()
        .from(canonicalGames)
        .where(inArray(canonicalGames.gameId, [...gameIds]))
    : [];
  const meta = new Map<string, GameMeta>(
    rows.map((g) => [
      g.gameId,
      {
        gameId: g.gameId,
        home: g.homeTeamKey,
        away: g.awayTeamKey,
        week: `${String(g.season)} week ${String(g.week)}`,
      },
    ]),
  );
  return {
    version: model.version,
    rho: (a, b) => {
      const [ga, gb] = [meta.get(a), meta.get(b)];
      return ga && gb ? homeRho(model, ga, gb) : 0;
    },
  };
}
