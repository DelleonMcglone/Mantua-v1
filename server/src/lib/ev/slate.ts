/**
 * Task 014 — the weekly EV slate: every mapped winner contract of every
 * game kicking off in the next seven days, each evaluated buying it at one
 * size (buying each outcome token covers both sides of a binary market).
 * Sorted by the EV interval's LOW bound, never by central EV; contracts
 * that cannot be evaluated follow, each with its reason. Analysis, not a
 * recommendation.
 */

import { and, eq, gte, inArray, lt } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import { venueContractMappings, venueContracts } from "../../db/schema/venue-data-contracts.ts";
import type { CostModel } from "./costs.ts";
import type { EvResult } from "./evaluate.ts";
import { expectedValue, type EvWithCapacity, type SignalLoader } from "./expected-value.ts";

const WEEK = 7 * 86_400_000;

/**
 * Order: evaluable by interval low (high first), then not evaluable.
 * @param rs results
 */
export function sortSlate<T extends EvResult>(rs: readonly T[]): T[] {
  // with costs, the low bound is net EV's
  const low = (r: EvResult) => (r.evaluable ? (r.netEv ?? r.ev).interval.low : -Infinity);
  return [...rs].sort((a, b) => low(b) - low(a));
}

/**
 * The slate's scope: the games kicking off in the next seven days, their
 * mapped winner contracts, and how many more winner contracts are matched
 * to those games but not yet mapped (the review queue; never evaluated).
 * @param db the Drizzle client
 * @param asOf unix ms
 */
export async function slateScope(
  db: DB,
  asOf: number,
): Promise<{ games: number; contractIds: string[]; awaitingReview: number }> {
  const games = await db
    .select({ id: canonicalGames.gameId })
    .from(canonicalGames)
    .where(
      and(
        gte(canonicalGames.kickoffAt, new Date(asOf)),
        lt(canonicalGames.kickoffAt, new Date(asOf + WEEK)),
      ),
    );
  if (games.length === 0) return { games: 0, contractIds: [], awaitingReview: 0 };
  const ids = await db
    .select({ id: venueContractMappings.contractId, status: venueContractMappings.status })
    .from(venueContractMappings)
    .innerJoin(
      venueContracts,
      and(
        eq(venueContracts.venue, venueContractMappings.venue),
        eq(venueContracts.contractId, venueContractMappings.contractId),
      ),
    )
    .where(
      and(
        eq(venueContracts.marketKind, "moneyline"),
        inArray(
          venueContractMappings.canonicalGameId,
          games.map((g) => g.id),
        ),
      ),
    );
  const mapped = ids.filter((r) => r.status === "mapped");
  return {
    games: games.length,
    contractIds: mapped.map((r) => r.id),
    awaitingReview: ids.length - mapped.length,
  };
}

/**
 * @param db the Drizzle client
 * @param asOf unix ms
 * @param size contracts per evaluation
 * @param loadSignal an approved signal's loader, or none
 * @param costs Task 016's cost model (net EV), or null (before costs)
 */
export async function evSlate(
  db: DB,
  asOf: number,
  size = 100,
  loadSignal?: SignalLoader,
  costs: CostModel | null = null,
): Promise<EvWithCapacity[]> {
  const { contractIds } = await slateScope(db, asOf);
  const out: EvWithCapacity[] = [];
  for (const id of contractIds) {
    const r = await expectedValue(db, id, "yes", size, asOf, costs, loadSignal);
    if (r) out.push(r);
  }
  return sortSlate(out);
}
