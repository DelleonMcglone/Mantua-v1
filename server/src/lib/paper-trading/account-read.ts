/**
 * Task 027 — one paper account as the pre-trade checks and the engine
 * need it at a time: its mode and whether it is archived, its paper cash
 * (Task 022's balances), what its working buys hold back, the contracts
 * it holds and what its working sells already offer. Read-only.
 */

import type { DB } from "../../db/client.ts";
import { balancesAt } from "../ledger/balances.ts";
import { positionsAt } from "../ledger/positions.ts";
import { eventsOf } from "../ledger/store.ts";
import { micro, share, ZERO, type Micro } from "../pnl/dec.ts";
import { paperAccountsOf } from "./accounts.ts";
import { remaining } from "./lifecycle.ts";
import { workingOrders } from "./orders-read.ts";
import { leftToSpend, reserveOf, spentBy } from "./outstanding.ts";
import type { Mode, WorkingOrder } from "./types.ts";

export interface AccountState {
  mode: Mode;
  archived: boolean;
  cash: Micro;
  reserved: Micro;
  held: Micro;
  selling: Micro;
  /** Contracts of this contract that working buys can still add. */
  buying: Micro;
}

/** What a working buy still holds back: its reserve, for the part that has not filled. */
const reservedBy = (row: { checks: unknown }, order: WorkingOrder): Micro =>
  share(
    micro((row.checks as { reserve?: string }).reserve ?? "0"),
    remaining(order),
    order.quantity,
  );

export interface Working {
  /** The working buys' order ids. */
  buys: string[];
  sells: number;
  /** Cash the working buys hold back (`leftToSpend`): still in the ledger's cash, not available. */
  reserved: Micro;
}

/** Every paper account's working orders, live paper and replay, by account id. An account with none is not in it. */
export async function workingByAccount(db: DB): Promise<Map<string, Working>> {
  const out = new Map<string, Working>();
  for (const mode of ["live_paper", "replay"] as const) {
    const orders = await workingOrders(db, mode);
    const spent = await spentBy(
      db,
      orders.map((o) => o.row.id),
    );
    for (const { row, order } of orders) {
      const w = out.get(order.accountId) ?? { buys: [], sells: 0, reserved: ZERO };
      if (order.side === "sell") w.sells += 1;
      else {
        w.buys.push(order.id);
        const reserve = reserveOf(row.checks) ?? ZERO;
        w.reserved += leftToSpend(reserve, order.filled, order.quantity, spent.get(row.id) ?? ZERO);
      }
      out.set(order.accountId, w);
    }
  }
  return out;
}

/**
 * @param db the Drizzle client
 * @param mode the mode the order is placed in
 * @param accountId the paper account
 * @param contractId the order's contract
 * @param t unix ms
 * @returns the account's state, or null when it is not a paper account of that mode
 */
export async function accountState(
  db: DB,
  mode: Mode,
  accountId: string,
  contractId: string,
  t: number,
): Promise<AccountState | null> {
  const p = (await paperAccountsOf(db, mode)).find((x) => x.account.id === accountId);
  if (!p) return null;
  // orders before the ledger: a fill saved in between is then counted twice, never missed
  const mine = (await workingOrders(db, mode)).filter((w) => w.order.accountId === accountId);
  const events = await eventsOf(db, accountId);
  const cash = micro(balancesAt(p.account, events, t).cash);
  const held = positionsAt(events, t).find((x) => x.contractId === contractId)?.quantity ?? 0;
  let reserved = ZERO;
  let selling = ZERO;
  let buying = ZERO;
  for (const { row, order } of mine) {
    if (order.side === "sell") {
      if (order.contractId === contractId) selling += remaining(order);
      continue;
    }
    if (order.contractId === contractId) buying += remaining(order);
    reserved += reservedBy(row, order);
  }
  return {
    mode,
    archived: p.replacedBy !== null,
    cash,
    reserved,
    held: micro(held),
    selling,
    buying,
  };
}

/**
 * Cash and holdings of every account of a mode at t, for the engine.
 * @returns cash by account id, and contracts held keyed `accountId|contractId`
 */
export async function holdingsAt(db: DB, mode: Mode, t: number) {
  const cash = new Map<string, Micro>();
  const held = new Map<string, Micro>();
  for (const p of await paperAccountsOf(db, mode)) {
    const events = await eventsOf(db, p.account.id);
    cash.set(p.account.id, micro(balancesAt(p.account, events, t).cash));
    for (const x of positionsAt(events, t))
      if (x.quantity > 0) held.set(`${p.account.id}|${x.contractId}`, micro(x.quantity));
  }
  return { cash, held, accounts: await paperAccountsOf(db, mode) };
}
