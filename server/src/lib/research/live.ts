/**
 * Task 030 — the production dependencies of a research run: the season's
 * schedule, roster crosswalk and injury report from nflverse; the
 * approved-feed reader; the market series, existing findings and open
 * Task 020 calls from the database; and the scope (one game, or the
 * games kicking off in the next week). Everything is read-only except
 * what `runResearch` records.
 */

import { desc, inArray } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { tradeCalls } from "../../db/schema/trade-calls.ts";
import { parseInjuries, rowsKnownAt } from "../adjust/injuries.ts";
import { parseCanonicalGames } from "../odds/schedule.ts";
import type { ModelClient } from "./agent/runtime.ts";
import { feedReader, httpGet, NFLVERSE, type FetchEnv } from "./fetch.ts";
import { parseCrosswalk } from "./linking.ts";
import { marketSeries } from "./market-read.ts";
import type { OpenCall } from "./rules.ts";
import type { RunDeps } from "./run.ts";
import { latestFindings } from "./store-read.ts";
import type { Scope } from "./types.ts";

export const SLATE_WINDOW_MS = 7 * 86_400_000;

/** The latest recorded Task 020 call per contract and side on the games. */
export async function openCalls(db: DB, gameIds: readonly string[]): Promise<OpenCall[]> {
  if (gameIds.length === 0) return [];
  const rows = await db
    .select()
    .from(tradeCalls)
    .where(inArray(tradeCalls.gameId, [...gameIds]))
    .orderBy(desc(tradeCalls.id));
  const seen = new Set<string>();
  const out: OpenCall[] = [];
  for (const r of rows) {
    const k = `${r.contractId}|${r.side}`;
    if (seen.has(k)) continue;
    seen.add(k);
    if (r.kind !== "expiry")
      out.push({
        contractId: r.contractId,
        side: r.side === "no" ? "no" : "yes",
        gameId: r.gameId,
        call: r.call as OpenCall["call"],
      });
  }
  return out;
}

/**
 * @param db the Drizzle client
 * @param client the model client
 * @param env Sportradar key and access, and the season
 * @param now the run's time
 * @param gameId one game, or null for the slate
 */
export async function liveRun(
  db: DB,
  client: ModelClient,
  env: FetchEnv,
  now: number,
  gameId: string | null,
): Promise<{ deps: RunDeps; scope: Scope }> {
  const games = parseCanonicalGames(
    await httpGet(`${NFLVERSE}schedules/games.csv`),
    new Set([env.season]),
  );
  const crosswalk = parseCrosswalk(
    await httpGet(`${NFLVERSE}weekly_rosters/roster_weekly_${String(env.season)}.csv`),
  );
  const injuryRows = parseInjuries(
    await httpGet(`${NFLVERSE}injuries/injuries_${String(env.season)}.csv`),
  );
  const inScope = gameId
    ? games.filter((g) => g.gameId === gameId)
    : games.filter((g) => g.kickoffMs > now && g.kickoffMs <= now + SLATE_WINDOW_MS);
  if (inScope.length === 0)
    throw new Error(gameId ? `unknown game ${gameId}` : "no games in the next week");
  const scope: Scope = {
    kind: gameId ? "game" : "slate",
    gameIds: inScope.map((g) => g.gameId),
    asOfMs: now,
  };
  const market = await marketSeries(db, inScope, now);
  const stored = await latestFindings(db, scope.gameIds);
  const records = feedReader(env, games, now);
  const deps: RunDeps = {
    client,
    crosswalk,
    games,
    injuryRows,
    openCalls: (ids) => openCalls(db, ids),
    readers: {
      records,
      game: (id) => games.find((g) => g.gameId === id) ?? null,
      injuryInputs: (id, at) => {
        const g = games.find((x) => x.gameId === id);
        return g
          ? rowsKnownAt(
              injuryRows.filter((r) => r.season === g.season && r.week === g.week),
              g.kickoffMs,
              at,
            )
          : [];
      },
      market: (id) => market.get(id) ?? null,
      findings: (id) =>
        stored
          .filter((f) => f.entities.gameIds.includes(id))
          .map((f) => ({ key: f.key, version: f.version, status: f.status, claim: f.claim })),
    },
  };
  return { deps, scope };
}
