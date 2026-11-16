/**
 * Task 002 (D-153) — the market side's data: consensus rows for the test
 * seasons from the Task 001 tables, as a loader the market forecaster
 * calls, plus the data version the run artifact records (row count,
 * latest snapshot, fetch count). Reads only.
 */

import { and, eq, inArray, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { oddsSnapshotFetches } from "../../db/schema/odds-fetches.ts";
import { consensusProbabilities } from "../../db/schema/odds-snapshots.ts";
import type { ConsensusLoader, ConsensusPoint } from "./market-forecaster.ts";
import type { DataVersion } from "./run-artifact.ts";

export interface ConsensusSource {
  provider: string;
  aggregate: string;
  noVig: string;
}

export const DEFAULT_SOURCE: ConsensusSource = {
  provider: "the-odds-api",
  aggregate: "median",
  noVig: "proportional",
};

/** Every consensus row for the given games, grouped by game, as a loader. */
export async function loadConsensus(
  db: DB,
  gameIds: readonly string[],
  src: ConsensusSource = DEFAULT_SOURCE,
): Promise<{ loader: ConsensusLoader; data: DataVersion; version: string }> {
  const map = new Map<string, ConsensusPoint[]>();
  let latest: number | null = null;
  let rows = 0;
  for (let i = 0; i < gameIds.length; i += 500) {
    const part = gameIds.slice(i, i + 500);
    const found = await db
      .select()
      .from(consensusProbabilities)
      .where(
        and(
          inArray(consensusProbabilities.canonicalGameId, part),
          eq(consensusProbabilities.provider, src.provider),
          eq(consensusProbabilities.aggregateMethod, src.aggregate),
          eq(consensusProbabilities.noVigMethod, src.noVig),
        ),
      );
    for (const r of found) {
      rows += 1;
      const t = r.asOf.getTime();
      latest = latest === null ? t : Math.max(latest, t);
      map.set(r.canonicalGameId, [
        ...(map.get(r.canonicalGameId) ?? []),
        {
          asOfMs: t,
          kickoffMs: r.kickoffAt.getTime(),
          homeProb: Number(r.homeProb),
          bookCount: r.bookCount,
        },
      ]);
    }
  }
  const fetches = await db
    .select({ n: sql<string>`count(*)` })
    .from(oddsSnapshotFetches)
    .where(eq(oddsSnapshotFetches.provider, src.provider));
  return {
    loader: (id) => Promise.resolve(map.get(id) ?? []),
    data: {
      consensusRows: rows,
      latestAsOf: latest === null ? null : new Date(latest).toISOString(),
      fetches: Number(fetches[0]?.n ?? 0),
      provider: src.provider,
    },
    version: `task-001:${src.aggregate}:${src.noVig}`,
  };
}
