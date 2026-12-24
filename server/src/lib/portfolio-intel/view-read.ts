/**
 * PORT-02 — the reconciled view of one account type from the stored
 * ledger: its balances, its held positions and each position's own mark.
 *
 * Marks are read account by account and keyed by account and contract, so
 * two accounts holding one contract each keep the mark of their own
 * quantity. A contract awaiting settlement is carried at cost, as
 * `exposure/positions-read.ts` carries it. One account type per read, so
 * paper and live cannot meet. Read-only.
 */

import type { DB } from "../../db/client.ts";
import { marksAt } from "../ledger/mark-read.ts";
import type { Mark } from "../ledger/mark.ts";
import { getBalances, getPositions } from "../ledger/read.ts";
import type { AccountType } from "../ledger/types.ts";
import { buildPortfolioView, markKey, type ViewResult } from "./portfolio-view.ts";

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param asOf unix ms
 */
export async function storedViewAt(db: DB, type: AccountType, asOf: number): Promise<ViewResult> {
  const { accounts } = await getBalances(db, type, asOf);
  const { positions } = await getPositions(db, type, asOf);
  const marks = new Map<string, Mark>();
  for (const { accountId } of accounts) {
    const open = positions.filter((p) => p.accountId === accountId && p.status === "open");
    for (const [contractId, mark] of await marksAt(db, open, asOf))
      marks.set(markKey(accountId, contractId), mark);
  }
  return buildPortfolioView({ accountType: type, asOf, balances: accounts, positions, marks });
}
