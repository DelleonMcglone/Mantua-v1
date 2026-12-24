/**
 * PORT-02 — the reconciled view of one account type from the stored
 * ledger: its balances, its held positions and each position's own mark.
 *
 * Marks are read account by account and keyed by account and contract, so
 * two accounts holding one contract each keep the mark of their own
 * quantity. A contract awaiting settlement is carried at cost, as
 * `exposure/positions-read.ts` carries it. One account type per read, so
 * paper and live cannot meet.
 *
 * For paper, the cash that working orders hold back is read from the
 * orders themselves (the part not yet filled), as the pre-trade checks
 * read it: it is inside the ledger's cash, so it moves from "available" to
 * "locked in resting orders" and the total does not change. Read-only.
 */

import type { DB } from "../../db/client.ts";
import { marksAt } from "../ledger/mark-read.ts";
import type { Mark } from "../ledger/mark.ts";
import { getBalances, getPositions } from "../ledger/read.ts";
import type { AccountType } from "../ledger/types.ts";
import { workingByAccount } from "../paper-trading/account-read.ts";
import { paperAccountsOf } from "../paper-trading/accounts.ts";
import { num } from "../pnl/dec.ts";
import { buildPortfolioView, markKey, type ViewResult } from "./portfolio-view.ts";

async function read(db: DB, type: AccountType, asOf: number, locked: ReadonlyMap<string, number>) {
  const { accounts } = await getBalances(db, type, asOf, locked);
  const { positions } = await getPositions(db, type, asOf);
  const marks = new Map<string, Mark>();
  for (const { accountId } of accounts) {
    const open = positions.filter((p) => p.accountId === accountId && p.status === "open");
    for (const [contractId, mark] of await marksAt(db, open, asOf))
      marks.set(markKey(accountId, contractId), mark);
  }
  const view = buildPortfolioView({
    accountType: type,
    asOf,
    balances: accounts,
    positions,
    marks,
  });
  return { view, balances: accounts };
}

export interface PaperView {
  view: ViewResult;
  /** Orders that can still fill, across every paper account. */
  working: { buys: number; sells: number; reservedUsd: number };
  /** Accounts that are not the live paper trading in progress, and what they are worth. */
  apart: { replay: number; archived: number; equityUsd: number };
}

/**
 * The paper accounts' view, with their working orders and the replay and archived accounts in it.
 * @param db the Drizzle client
 * @param asOf unix ms
 */
export async function storedPaperViewAt(db: DB, asOf: number): Promise<PaperView> {
  const orders = await workingByAccount(db);
  const locked = new Map([...orders].map(([id, w]) => [id, num(w.reserved)]));
  const { view, balances } = await read(db, "paper", asOf, locked);
  const all = [...orders.values()];
  const replay = await paperAccountsOf(db, "replay");
  const archived = (await paperAccountsOf(db, "live_paper")).filter((a) => a.replacedBy !== null);
  const apart = new Set([...replay, ...archived].map((a) => a.account.id));
  const cash = balances
    .filter((b) => apart.has(b.accountId))
    .reduce((s, b) => s + (b.cashUsd ?? 0), 0);
  const held = view.ok
    ? view.positions.filter((p) => apart.has(p.accountId)).reduce((s, p) => s + p.valueUsd, 0)
    : 0;
  return {
    view,
    working: {
      buys: all.reduce((n, w) => n + w.buys, 0),
      sells: all.reduce((n, w) => n + w.sells, 0),
      reservedUsd: num(all.reduce((s, w) => s + w.reserved, 0n)),
    },
    apart: { replay: replay.length, archived: archived.length, equityUsd: cash + held },
  };
}

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param asOf unix ms
 */
export async function storedViewAt(db: DB, type: AccountType, asOf: number): Promise<ViewResult> {
  return type === "paper"
    ? (await storedPaperViewAt(db, asOf)).view
    : (await read(db, type, asOf, new Map())).view;
}
