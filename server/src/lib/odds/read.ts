/**
 * Task 001 (D-152) — the as_of query, in SQL.
 *
 * `getConsensus(gameId, asOf)` is what backtests and model evaluation call.
 * Its predicate is the two-part rule of `as-of.ts`: `as_of <= :asOf` AND
 * `as_of < kickoff_at`, so neither a later snapshot nor an in-play one can
 * answer a historical question. The closing consensus is the same query
 * with `asOf` = kickoff. Defaults: the median of proportional no-vig
 * probabilities from The Odds API.
 */

import { and, asc, desc, eq, lt, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { consensusProbabilities, type ConsensusRow } from "../../db/schema/odds-snapshots.ts";
import type { AggregateMethod } from "./consensus.ts";
import type { DeVigMethod } from "./convert.ts";

export interface ConsensusQuery {
  aggregate?: AggregateMethod;
  noVig?: DeVigMethod;
  provider?: string;
}

const defaults = (q: ConsensusQuery) => ({
  aggregate: q.aggregate ?? "median",
  noVig: q.noVig ?? "proportional",
  provider: q.provider ?? "the-odds-api",
});

function scope(gameId: string, q: ConsensusQuery) {
  const d = defaults(q);
  return and(
    eq(consensusProbabilities.canonicalGameId, gameId),
    eq(consensusProbabilities.provider, d.provider),
    eq(consensusProbabilities.aggregateMethod, d.aggregate),
    eq(consensusProbabilities.noVigMethod, d.noVig),
    lt(consensusProbabilities.asOf, consensusProbabilities.kickoffAt),
  );
}

/**
 * The consensus available at `asOf`: the latest row at or before it and before kickoff.
 * @param gameId canonical game id (nflverse game_id)
 * @param asOf the moment the caller is allowed to know up to
 * @returns the row, or null when nothing had been observed yet
 */
export async function getConsensus(
  db: DB,
  gameId: string,
  asOf: Date,
  q: ConsensusQuery = {},
): Promise<ConsensusRow | null> {
  const rows = await db
    .select()
    .from(consensusProbabilities)
    .where(and(scope(gameId, q), lte(consensusProbabilities.asOf, asOf)))
    .orderBy(desc(consensusProbabilities.asOf))
    .limit(1);
  return rows[0] ?? null;
}

/** The last pre-kickoff consensus, or null. */
export async function getClosingConsensus(
  db: DB,
  gameId: string,
  q: ConsensusQuery = {},
): Promise<ConsensusRow | null> {
  const rows = await db
    .select()
    .from(consensusProbabilities)
    .where(scope(gameId, q))
    .orderBy(desc(consensusProbabilities.asOf))
    .limit(1);
  return rows[0] ?? null;
}

/** Every pre-kickoff consensus row for a game, oldest first (the opening is the first). */
export async function getConsensusHistory(
  db: DB,
  gameId: string,
  q: ConsensusQuery = {},
): Promise<ConsensusRow[]> {
  return db
    .select()
    .from(consensusProbabilities)
    .where(scope(gameId, q))
    .orderBy(asc(consensusProbabilities.asOf));
}
