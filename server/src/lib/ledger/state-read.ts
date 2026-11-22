/**
 * Task 022 — `PortfolioState` for an account type from stored data: the
 * ledger's balances and held positions at as_of, each position's game and
 * team (Task 013) and its mark (Tasks 012 and 016). Sizing, scenarios and
 * trade quality take this through their existing `portfolio` option; none
 * of their code changes. Read-only.
 */

import type { DB } from "../../db/client.ts";
import { marksAt } from "./mark-read.ts";
import { ledgerPortfolio } from "./portfolio-state.ts";
import { held } from "./positions.ts";
import { getBalances, getPositions } from "./read.ts";
import type { AccountType } from "./types.ts";

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param asOf unix ms
 * @returns the state with the contracts whose marks are stale, or the reason it cannot be built
 */
export async function portfolioStateAt(db: DB, type: AccountType, asOf: number) {
  const balances = await getBalances(db, type, asOf);
  const positions = await getPositions(db, type, asOf);
  const open = held(positions.positions);
  const marks = await marksAt(db, open, asOf);
  return {
    accountType: type,
    asOf,
    marks,
    ...ledgerPortfolio(type, balances.accounts, open, positions.info, marks),
  };
}
