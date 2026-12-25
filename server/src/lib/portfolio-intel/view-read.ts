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
 * "locked in resting orders" and the total does not change. When what an
 * order can still buy cannot be determined there is no view, as there is no
 * portfolio for sizing then (`ledger/state-read.ts`). Read-only.
 */

import { and, inArray, lte, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { simFills, simOrderEvents } from "../../db/schema/paper-trading.ts";
import { marksAt } from "../ledger/mark-read.ts";
import { getBalances, getPositions } from "../ledger/read.ts";
import type { AccountType } from "../ledger/types.ts";
import { workingByAccount } from "../paper-trading/account-read.ts";
import { paperAccountsOf } from "../paper-trading/accounts.ts";
import { outstandingBuys, spentBy } from "../paper-trading/outstanding.ts";
import { micro, num, ZERO } from "../pnl/dec.ts";
import { buildPortfolioView, type ViewResult } from "./portfolio-view.ts";

async function read(db: DB, type: AccountType, asOf: number, locked: ReadonlyMap<string, number>) {
  const { accounts } = await getBalances(db, type, asOf, locked);
  const { positions } = await getPositions(db, type, asOf);
  const marks = await marksAt(
    db,
    positions.filter((p) => p.status === "open"),
    asOf,
  );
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
  /**
   * Ended buys that filled more than the ledger holds, and what the missing part cost at most
   * (exactly, when the ledger holds none of it); null when the recorded fills do not show it.
   */
  missing: { orders: number; usd: number | null };
  /** Accounts that are not the live paper trading in progress, and what they are worth. */
  apart: { replay: number; archived: number; equityUsd: number };
}

/**
 * What all the recorded fills of some orders cost, fees included: never less than the part the
 * ledger lacks. Null when an order filled more than its recorded fills add up to.
 */
async function fillsCost(db: DB, ids: readonly number[], asOf: number): Promise<number | null> {
  if (ids.length === 0) return 0;
  const at = new Date(asOf);
  const e = simOrderEvents;
  const f = simFills;
  const filled = await db
    .select({ id: e.orderId, quantity: sql<string>`max(${e.filled})::text` })
    .from(e)
    .where(and(inArray(e.orderId, [...ids]), lte(e.at, at)))
    .groupBy(e.orderId);
  const rows = await db
    .select({ id: f.orderId, quantity: sql<string>`sum(${f.quantity})::text` })
    .from(f)
    .where(and(inArray(f.orderId, [...ids]), lte(f.at, at)))
    .groupBy(f.orderId);
  const recorded = new Map(rows.map((r) => [r.id, micro(r.quantity)]));
  if (filled.some((r) => (recorded.get(r.id) ?? ZERO) < micro(r.quantity))) return null;
  return num([...(await spentBy(db, ids, asOf)).values()].reduce((s, x) => s + x, ZERO));
}

/**
 * The paper accounts' view, with their working orders and the replay and archived accounts in it.
 * @param db the Drizzle client
 * @param asOf unix ms
 */
export async function storedPaperViewAt(db: DB, asOf: number): Promise<PaperView> {
  const orders = await workingByAccount(db);
  const locked = new Map([...orders].map(([id, w]) => [id, num(w.reserved)]));
  const buys = await outstandingBuys(db, asOf);
  const { view, balances } = await read(db, "paper", asOf, locked);
  const all = [...orders.values()];
  const working = new Set(all.flatMap((w) => w.buys));
  const missing = buys.ok ? buys.orders.filter((o) => !working.has(o.orderId)) : [];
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
    view: buys.ok ? view : { ok: false, reason: buys.reason },
    working: {
      buys: working.size,
      sells: all.reduce((n, w) => n + w.sells, 0),
      reservedUsd: num(all.reduce((s, w) => s + w.reserved, 0n)),
    },
    missing: {
      orders: missing.length,
      usd: await fillsCost(
        db,
        missing.map((o) => Number(o.orderId)),
        asOf,
      ),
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
