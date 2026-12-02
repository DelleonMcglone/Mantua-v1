/**
 * Task 017 — the week's liquidity slate: for every mapped winner contract
 * of the games kicking off in the next seven days, its label, its
 * conservative capacity and the net EV at that capacity. Not-tradeable
 * contracts are listed with the reason and no capacity. Analysis, not a
 * recommendation; nothing is ordered.
 */

import type { DB } from "../../db/client.ts";
import { costModelFromDb } from "../costs/store.ts";
import { slateScope } from "../ev/slate.ts";
import { liquidityProfile } from "./liquidity-profile.ts";
import type { overTime } from "./over-time.ts";

const ORDER = ["deep", "adequate", "thin", "not tradeable"] as const;

/**
 * @param db the Drizzle client
 * @param asOf unix ms
 * @param history the venue's liquidity-over-time rows, for the timing notes
 */
export async function liquiditySlate(
  db: DB,
  asOf: number,
  history: ReturnType<typeof overTime> = [],
) {
  const scope = await slateScope(db, asOf);
  const costs = await costModelFromDb(db);
  const rows = [];
  for (const id of scope.contractIds) {
    const p = await liquidityProfile(db, id, asOf, costs, history);
    if (!p) continue;
    rows.push({
      contractId: id,
      label: p.label,
      reasons: p.reasons,
      evLabel: p.evLabel,
      conservativeCapacity: p.capacity?.conservative ?? null,
      centralCapacity: p.capacity?.central ?? null,
      netEvAtCapacity: p.capacity?.netEvAtConservative ?? null,
      notEvaluable: p.notEvaluable,
      liquidityUsuallyBest: p.timing.liquidityUsuallyBest,
    });
  }
  rows.sort(
    (a, b) =>
      ORDER.indexOf(a.label) - ORDER.indexOf(b.label) ||
      (b.conservativeCapacity ?? -1) - (a.conservativeCapacity ?? -1),
  );
  return {
    asOf,
    games: scope.games,
    contracts: scope.contractIds.length,
    awaitingReview: scope.awaitingReview,
    rows,
  };
}
