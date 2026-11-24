/**
 * Task 029 fix F4-1 — the payout rules of every contract mapped to a set
 * of games: each contract's Task 013 spec in force at as_of with its
 * game's season type, so exposure's risk simulation values each position
 * by its own contract's payout probability. Read-only.
 */

import { and, desc, eq, inArray, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { contractSpecVersions } from "../../db/schema/contract-spec.ts";
import { venueContractMappings } from "../../db/schema/venue-data-contracts.ts";
import type { ContractSpec } from "../contract-spec/model.ts";
import { getSpec } from "../contract-spec/store.ts";
import { mappedGame } from "../ev/ev-read-parts.ts";
import type { PayoutRule } from "../scenarios/position-payout.ts";

/**
 * @param db the Drizzle client
 * @param games each game's id and season type
 * @param asOf unix ms
 * @returns contract id → its rule, for the mapped contracts that had a spec at as_of
 */
export async function payoutRulesAt(
  db: DB,
  games: readonly { gameId: string; seasonType: string }[],
  asOf: number,
): Promise<Map<string, PayoutRule>> {
  const out = new Map<string, PayoutRule>();
  if (games.length === 0) return out;
  const m = venueContractMappings;
  const mapped = await db
    .select({ id: m.contractId, gameId: m.canonicalGameId })
    .from(m)
    .where(
      and(
        eq(m.status, "mapped"),
        inArray(
          m.canonicalGameId,
          games.map((g) => g.gameId),
        ),
      ),
    );
  if (mapped.length === 0) return out;
  const t = contractSpecVersions;
  const specs = await db
    .selectDistinctOn([t.contractId], { id: t.contractId, spec: t.spec })
    .from(t)
    .where(
      and(
        inArray(
          t.contractId,
          mapped.map((x) => x.id),
        ),
        lte(t.validFrom, new Date(asOf)),
      ),
    )
    .orderBy(t.contractId, desc(t.validFrom), desc(t.version));
  for (const s of specs) {
    const game = games.find((g) => g.gameId === mapped.find((x) => x.id === s.id)?.gameId);
    if (game)
      out.set(s.id, {
        spec: s.spec as ContractSpec,
        seasonType: game.seasonType === "POST" ? "POST" : "REG",
      });
  }
  return out;
}

/**
 * One contract's payout rule: its spec in force at as_of and its mapped game's season type.
 * @returns the rule, or null when the contract has no spec or no mapped game
 */
export async function payoutRuleOf(
  db: DB,
  contractId: string,
  asOf: number,
): Promise<PayoutRule | null> {
  const [spec, game] = [await getSpec(db, contractId, asOf), await mappedGame(db, contractId)];
  return spec && game ? { spec: spec.spec, seasonType: game.seasonType } : null;
}
