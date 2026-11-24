/**
 * Task 024 — the pre-trade exposure check from stored data: the
 * correlation model in force, the games' teams and weeks from the
 * schedule, each game's market consensus at as_of, the payout rules of the
 * contracts on those games (Task 013 specs: fix F4-1, 2026-11-23), the
 * exposure settings and Task 018's limits. Read once per run, then used for every size
 * sizing tries. Read-only.
 */

import { and, gte, inArray, lt } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import { getConsensus } from "../odds/read.ts";
import { readSettings, settingsAt } from "../sizing/settings.ts";
import { modelAt, readModels, type GameMeta } from "./correlation-model.ts";
import { exposureTools, type ExposureTools } from "./fit.ts";
import { payoutRulesAt } from "./rules-read.ts";
import { exposureSettingsAt, readExposureSettings } from "./settings.ts";

const WEEK = 7 * 86_400_000;

/** The games kicking off in the seven days after as_of: the slate Task 018 sizes. */
export async function slateGameIds(db: DB, asOf: number): Promise<string[]> {
  const g = canonicalGames;
  const rows = await db
    .select({ id: g.gameId })
    .from(g)
    .where(and(gte(g.kickoffAt, new Date(asOf)), lt(g.kickoffAt, new Date(asOf + WEEK))));
  return rows.map((r) => r.id);
}

/**
 * @param db the Drizzle client
 * @param gameIds every game a position or an opportunity is on
 * @param asOf unix ms
 * @returns the check, or null when no Task 018 limits are in force at as_of
 */
export async function exposureToolsAt(
  db: DB,
  gameIds: readonly string[],
  asOf: number,
): Promise<ExposureTools | null> {
  const limits = settingsAt(readSettings().versions, asOf);
  if (!limits) return null;
  const ids = [...new Set(gameIds)];
  const rows = ids.length
    ? await db.select().from(canonicalGames).where(inArray(canonicalGames.gameId, ids))
    : [];
  const games = new Map<string, GameMeta>();
  const pHome = new Map<string, number>();
  for (const g of rows) {
    games.set(g.gameId, {
      gameId: g.gameId,
      home: g.homeTeamKey,
      away: g.awayTeamKey,
      week: `${String(g.season)} week ${String(g.week)}`,
    });
    const c = await getConsensus(db, g.gameId, new Date(asOf));
    const p = c ? Number(c.homeProb) : NaN;
    if (p > 0 && p < 1) pHome.set(g.gameId, p);
  }
  return exposureTools({
    model: modelAt(readModels(), asOf),
    games,
    pHome,
    rules: await payoutRulesAt(db, rows, asOf),
    settings: exposureSettingsAt(readExposureSettings(), asOf),
    limits: limits.settings,
    asOf,
  });
}
