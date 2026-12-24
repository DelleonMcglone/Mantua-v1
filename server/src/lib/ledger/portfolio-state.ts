/**
 * Task 022 — Task 018's `PortfolioState`, from the ledger. Sizing,
 * scenarios and trade quality read the portfolio through that interface
 * only, so they work on real balances and positions with no change.
 *
 *   capital    cash + the value of held positions (the exit value where
 *              the mark is current; the last good exit value where it is
 *              stale; the cost where there is no mark at all)
 *   available  cash − the reserves of outstanding buy orders
 *   positions  each held position with its game, team and cost, by the day
 *              it was bought, and each
 *              outstanding buy order as the position it can still become,
 *              at the most it can cost, opened now: it uses today's limits
 *              when it fills
 *   exposure   what was paid for held positions, fees included (Task
 *              018's definition), and what outstanding buys can still cost
 *
 * An account replaced by a reset (`archived.ts`) gives no capital and
 * nothing available: neither its cash nor what its positions are worth. Its
 * positions and outstanding orders are in positions and exposure like any
 * other, so they use up the limits until they end.
 *
 * One account type at a time: paper and live are never combined. Dollar
 * amounts need a dollar rate for each account's currency; without one the
 * state cannot be built, and the reason is returned. Pure.
 */

import type { PortfolioState, Position } from "../sizing/portfolio.ts";
import type { Balances } from "./balances.ts";
import { markKey, riskValue, type Mark, type MarkKey } from "./mark.ts";
import type { AccountType, LedgerPosition } from "./types.ts";
import type { OutstandingBuy } from "../paper-trading/outstanding.ts";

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
 * @param outstanding buy orders that can still fill, and the time to count them as opened at
 * @returns the state, or the reason it cannot be built
 */
export function ledgerPortfolio(
  type: AccountType,
  balances: readonly Balances[],
  positions: readonly LedgerPosition[],
  info: ReadonlyMap<string, ContractInfo>,
  marks: ReadonlyMap<MarkKey, Mark> = new Map(),
  outstanding: { orders: readonly OutstandingBuy[]; asOf: number } = { orders: [], asOf: 0 },
):
  | { ok: true; state: PortfolioState; staleMarks: string[]; outstandingUsd: number }
  | { ok: false; reason: string } {
  const mixed = balances.find((b) => b.accountType !== type);
  if (mixed) return { ok: false, reason: `${mixed.accountId} is not a ${type} account` };
  const unpriced = balances.find((b) => b.usdRate === null);
  if (unpriced)
    return {
      ok: false,
      reason: `no dollar rate for ${unpriced.currency}: record a rate, or set it equal to a dollar in docs/portfolio/settings.json`,
    };
  const archived = new Set(balances.filter((b) => b.archived).map((b) => b.accountId));
  const active = balances.filter((b) => !b.archived);
  const rate = new Map(balances.map((b) => [b.accountId, b.usdRate?.usd ?? 1]));
  const held = positions.filter((p) => p.quantity > 0 && rate.has(p.accountId));
  for (const o of outstanding.orders) {
    const c = info.get(o.contractId);
    if (!rate.has(o.accountId) || !c || c.gameId === "unmapped" || c.teamKey === "unknown")
      return {
        ok: false,
        reason: `the outstanding exposure of paper order ${o.orderId} cannot be determined: ${rate.has(o.accountId) ? "its contract is not mapped to a game and team" : "its account is unknown"}`,
      };
  }
  const waiting: Position[] = outstanding.orders.map((o) => ({
    contractId: o.contractId,
    gameId: info.get(o.contractId)?.gameId ?? "unmapped",
    teamKey: info.get(o.contractId)?.teamKey ?? "unknown",
    contracts: o.contracts,
    costUsd: o.cost * (rate.get(o.accountId) ?? 1),
    openedAt: outstanding.asOf,
  }));
  // one per day it was bought on: money added to an older position counts as committed that day
  const holdings: Position[] = held.flatMap((p) =>
    p.bought.map((b) => ({
      contractId: p.contractId,
      gameId: info.get(p.contractId)?.gameId ?? "unmapped",
      teamKey: info.get(p.contractId)?.teamKey ?? "unknown",
      contracts: b.quantity,
      costUsd: b.cost * (rate.get(p.accountId) ?? 1),
      openedAt: b.at,
    })),
  );
  const list = [...holdings, ...waiting];
  const staleMarks: string[] = [];
  const value = held.reduce((a, p) => {
    const m = marks.get(markKey(p.accountId, p.contractId));
    const v = m ? riskValue(m) : null;
    if (!v || v.stale) staleMarks.push(p.contractId);
    if (archived.has(p.accountId)) return a;
    return a + (v?.value ?? p.costBasis) * (rate.get(p.accountId) ?? 1);
  }, 0);
  const cash = active.reduce((a, b) => a + (b.cashUsd ?? 0), 0);
  const sum = (ps: readonly Position[]) => ps.reduce((a, p) => a + p.costUsd, 0);
  const outstandingUsd = sum(waiting);
  // an archived account's order is paid from its own cash, which is not counted here
  const reserved = outstanding.orders.reduce(
    (a, o) => a + (archived.has(o.accountId) ? 0 : o.cost * (rate.get(o.accountId) ?? 1)),
    0,
  );
  const available = active.reduce((a, b) => a + (b.availableUsd ?? 0), 0) - reserved;
  return {
    ok: true,
    staleMarks,
    outstandingUsd,
    state: {
      capitalUsd: () => cash + value,
      availableUsd: () => Math.max(available, 0),
      positions: () => list,
      exposureUsd: (filter) => sum(filter ? list.filter(filter) : list),
      committedSince: (sinceMs) => sum(list.filter((p) => p.openedAt >= sinceMs)),
    },
  };
}
