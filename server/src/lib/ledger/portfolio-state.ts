/**
 * Task 022 — Task 018's `PortfolioState`, from the ledger. Sizing,
 * scenarios and trade quality read the portfolio through that interface
 * only, so they work on real balances and positions with no change.
 *
 *   capital    cash + the value of held positions (the exit value where
 *              the mark is current; the last good exit value where it is
 *              stale; the cost where there is no mark at all)
 *   available  cash − collateral locked in resting orders
 *   positions  each held position with its game, team and cost
 *   exposure   what was paid for held positions, fees included (Task
 *              018's definition)
 *
 * One account type at a time: paper and live are never combined. Dollar
 * amounts need a dollar rate for each account's currency; without one the
 * state cannot be built, and the reason is returned. Pure.
 */

import type { PortfolioState, Position } from "../sizing/portfolio.ts";
import type { Balances } from "./balances.ts";
import { markKey, riskValue, type Mark, type MarkKey } from "./mark.ts";
import type { AccountType, LedgerPosition } from "./types.ts";

export interface ContractInfo {
  gameId: string;
  /** The team the contract pays on (Task 013's mapping). */
  teamKey: string;
}

/**
 * @param type paper or live
 * @param balances the balances of accounts of that type
 * @param positions their held positions
 * @param info each contract's game and team (Task 013)
 * @param marks the positions' marks, by account and contract (`markKey`)
 * @returns the state, or the reason it cannot be built
 */
export function ledgerPortfolio(
  type: AccountType,
  balances: readonly Balances[],
  positions: readonly LedgerPosition[],
  info: ReadonlyMap<string, ContractInfo>,
  marks: ReadonlyMap<MarkKey, Mark> = new Map(),
): { ok: true; state: PortfolioState; staleMarks: string[] } | { ok: false; reason: string } {
  const mixed = balances.find((b) => b.accountType !== type);
  if (mixed) return { ok: false, reason: `${mixed.accountId} is not a ${type} account` };
  const unpriced = balances.find((b) => b.usdRate === null);
  if (unpriced)
    return {
      ok: false,
      reason: `no dollar rate for ${unpriced.currency}: record a rate, or set it equal to a dollar in docs/portfolio/settings.json`,
    };
  const rate = new Map(balances.map((b) => [b.accountId, b.usdRate?.usd ?? 1]));
  const held = positions.filter((p) => p.quantity > 0 && rate.has(p.accountId));
  const list: Position[] = held.map((p) => ({
    contractId: p.contractId,
    gameId: info.get(p.contractId)?.gameId ?? "unmapped",
    teamKey: info.get(p.contractId)?.teamKey ?? "unknown",
    contracts: p.quantity,
    costUsd: p.costBasis * (rate.get(p.accountId) ?? 1),
    openedAt: p.openedAt ?? 0,
  }));
  const staleMarks: string[] = [];
  const value = held.reduce((a, p) => {
    const m = marks.get(markKey(p.accountId, p.contractId));
    const v = m ? riskValue(m) : null;
    if (!v || v.stale) staleMarks.push(p.contractId);
    return a + (v?.value ?? p.costBasis) * (rate.get(p.accountId) ?? 1);
  }, 0);
  const cash = balances.reduce((a, b) => a + (b.cashUsd ?? 0), 0);
  const available = balances.reduce((a, b) => a + (b.availableUsd ?? 0), 0);
  const sum = (ps: readonly Position[]) => ps.reduce((a, p) => a + p.costUsd, 0);
  return {
    ok: true,
    staleMarks,
    state: {
      capitalUsd: () => cash + value,
      availableUsd: () => Math.max(available, 0),
      positions: () => list,
      exposureUsd: (filter) => sum(filter ? list.filter(filter) : list),
      committedSince: (sinceMs) => sum(list.filter((p) => p.openedAt >= sinceMs)),
    },
  };
}
