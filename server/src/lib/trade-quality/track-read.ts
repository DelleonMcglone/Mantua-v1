/**
 * Task 020 — the scored calls behind the track record, from stored data.
 *
 *  - Recorded: the calls of settled contracts (Task 013 settlements).
 *    Actionable and Pass are scored on the call standing at kickoff, at
 *    that call's own net effective price. Each Wait is scored at its own
 *    price and, when it was re-assessed at its trigger, at the trigger's
 *    price. Each Investigate carries the Actionable or Pass that followed.
 *
 * The replay on settled contracts is in `replay.ts`.
 * The realized result of a call = what the contract paid − the net
 * effective price at the call (Task 016's costs included). Read-only.
 */

import { eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { contractSettlements } from "../../db/schema/contract-spec.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import { tradeCalls } from "../../db/schema/trade-calls.ts";
import type { ScoredCall } from "./track.ts";
import type { Call, Facts } from "./types.ts";

export interface CallRow {
  id: number;
  contractId: string;
  side: string;
  kind: string;
  call: Call;
  previousId: number | null;
  predicted: number | null;
  price: number | null;
  /** The recommended contracts and the decision time, when read from the store. */
  contracts?: number;
  asOf?: number;
}
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;
const settled = (c: Call): c is "Actionable" | "Pass" => c === "Actionable" || c === "Pass";

/**
 * @param rows every recorded row
 * @param paidYes what each contract's YES side paid (Task 013), by contract id
 * @returns the scored calls; `realized` is null until the contract settles or when no price existed
 */
export function scoreRecorded(
  rows: readonly CallRow[],
  paidYes: ReadonlyMap<string, number>,
): ScoredCall[] {
  const chains = new Map<string, CallRow[]>();
  for (const r of [...rows].sort((a, b) => a.id - b.id)) {
    const key = `${r.contractId}|${r.side}`;
    chains.set(key, [...(chains.get(key) ?? []), r]);
  }
  const out: ScoredCall[] = [];
  for (const chain of chains.values()) {
    const yes = paidYes.get(chain.at(0)?.contractId ?? "");
    const paid = yes === undefined ? null : chain.at(0)?.side === "no" ? 1 - yes : yes;
    const realized = (r: CallRow): number | null =>
      paid === null || r.price === null ? null : r4(paid - r.price);
    const calls = chain.filter((r) => r.kind !== "expiry");
    const standing = calls.at(-1);
    if (standing && settled(standing.call))
      out.push({
        call: standing.call,
        predicted: standing.predicted,
        realized: realized(standing),
        ...(standing.contracts === undefined
          ? {}
          : { callId: standing.id, contracts: standing.contracts, at: standing.asOf }),
      });
    for (const r of calls) {
      if (r.call !== "Wait" && r.call !== "Investigate") continue;
      const at = chain.find((x) => x.previousId === r.id && x.kind === "reassessment");
      const next = calls.find((x) => x.id > r.id && settled(x.call));
      out.push({
        call: r.call,
        predicted: r.predicted,
        realized: realized(r),
        ...(r.call === "Wait"
          ? { realizedAtTrigger: at ? realized(at) : null, resolvedTo: at?.call ?? null }
          : { resolvedTo: next?.call ?? null }),
      });
    }
  }
  return out;
}

/** Every recorded row, with the prediction and the price its facts held. */
export async function recordedRows(db: DB): Promise<CallRow[]> {
  const rows = await db.select().from(tradeCalls);
  return rows.map((r) => {
    const f = r.facts as Facts;
    return {
      id: r.id,
      contractId: r.contractId,
      side: r.side,
      kind: r.kind,
      call: r.call as Call,
      previousId: r.previousId,
      predicted: f.ev.netEvPerContract,
      price: f.price.effective,
      contracts: f.size.contracts,
      asOf: r.asOf.getTime(),
    };
  });
}

/** Every settled contract (Task 013) with its game's kickoff. */
export const settlements = (db: DB) =>
  db
    .select({
      contractId: contractSettlements.contractId,
      payout: contractSettlements.actualPayout,
      kickoff: canonicalGames.kickoffAt,
    })
    .from(contractSettlements)
    .innerJoin(canonicalGames, eq(canonicalGames.gameId, contractSettlements.canonicalGameId));

/** What each settled contract's YES side paid. */
export async function payouts(db: DB): Promise<Map<string, number>> {
  return new Map((await settlements(db)).map((r) => [r.contractId, Number(r.payout)]));
}
