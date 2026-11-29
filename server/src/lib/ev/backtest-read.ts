/**
 * Task 014 — the backtest's entries: every settled contract (Task 013
 * settlements) evaluated with `expected_value` at each decision time,
 * buying a flat size, with only what was stored at that time (books from
 * the Task 012 feed; never the vault, never a price series). Realized EV
 * per contract = the payout received − the average price paid; with
 * Task 016's cost model, also minus the fees and other costs charged, and
 * the prediction and the label are net EV's.
 */

import { eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { contractSettlements } from "../../db/schema/contract-spec.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import type { Costs } from "../costs/types.ts";
import type { BacktestConfig, BacktestEntry } from "./bias.ts";
import type { CostModel } from "./costs.ts";
import { expectedValue } from "./expected-value.ts";

const r4 = (x: number): number => Math.round(x * 10_000) / 10_000;
/** What a fill at the stored book is charged per contract: fees and other costs. The delay is a forecast, not a charge. */
export const charged = (c: Costs | null): number =>
  c
    ? c.components
        .filter((x) => x.name === "fees" || x.name === "other")
        .reduce((a, x) => a + x.perContract, 0)
    : 0;

const OFFSET_MS: Readonly<Record<string, number>> = {
  "kickoff − 24 h": 24 * 3_600_000,
  "kickoff − 1 h": 3_600_000,
};

/**
 * @param db the Drizzle client
 * @param cfg the saved configuration (size, decision times)
 * @returns one entry per evaluable (settled contract, decision time)
 */
export async function backtestEntries(
  db: DB,
  cfg: BacktestConfig,
  costs: CostModel | null = null,
): Promise<BacktestEntry[]> {
  const rows = await db
    .select({
      contractId: contractSettlements.contractId,
      gameId: contractSettlements.canonicalGameId,
      payout: contractSettlements.actualPayout,
      kickoff: canonicalGames.kickoffAt,
    })
    .from(contractSettlements)
    .innerJoin(canonicalGames, eq(canonicalGames.gameId, contractSettlements.canonicalGameId));
  const out: BacktestEntry[] = [];
  for (const r of rows) {
    for (const decision of cfg.decisions) {
      const asOf = r.kickoff.getTime() - (OFFSET_MS[decision] ?? 0);
      const ev = await expectedValue(db, r.contractId, "yes", cfg.sizeContracts, asOf, costs);
      if (!ev?.evaluable) continue;
      out.push({
        contractId: r.contractId,
        gameId: r.gameId ?? "",
        decision,
        predicted: ev.netEv ? ev.netEv.perContract : ev.ev.perContract,
        realized: r4(Number(r.payout) - ev.price.averagePrice - charged(ev.costs)),
        label: ev.label,
        payout: ev.payout.probability,
        low: (ev.netEv ?? ev.ev).interval.low,
        high: (ev.netEv ?? ev.ev).interval.high,
      });
    }
  }
  return out;
}
