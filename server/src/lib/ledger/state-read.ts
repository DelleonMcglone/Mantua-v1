/**
 * Task 022 — `PortfolioState` for an account type from stored data: the
 * ledger's balances and held positions at as_of, each position's game and
 * team (Task 013) and its mark (Tasks 012 and 016), and for paper the buy
 * orders that can still fill. Sizing, scenarios, trade quality, the trade
 * preview and the pre-trade checks take this through their existing
 * `portfolio` option, so all count outstanding orders alike. Everything is
 * read from one snapshot: a fill being saved meanwhile is seen as an order
 * or as a holding, never as neither. Read-only.
 */

import type { DB } from "../../db/client.ts";
import { outstandingBuys } from "../paper-trading/outstanding.ts";
import { marksAt } from "./mark-read.ts";
import { ledgerPortfolio } from "./portfolio-state.ts";
import { held } from "./positions.ts";
import { contractInfo, getBalances, getPositions } from "./read.ts";
import type { AccountType } from "./types.ts";

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param asOf unix ms
 * @param before count only orders recorded before this paper order id (the historical audit)
 * @returns the state with the contracts whose marks are stale, or the reason it cannot be built
 */
export const portfolioStateAt = (
  db: DB,
  type: AccountType,
  asOf: number,
  before: number | null = null,
) =>
  db.transaction(
    async (snapshot) => {
      const tx = snapshot as unknown as DB;
      const balances = await getBalances(tx, type, asOf);
      const positions = await getPositions(tx, type, asOf);
      const open = held(positions.positions);
      const marks = await marksAt(tx, open, asOf);
      const base = { accountType: type, asOf, marks };
      // Mantua places no live orders: only paper has any outstanding
      const buys =
        type === "paper"
          ? await outstandingBuys(tx, asOf, before)
          : { ok: true as const, orders: [] };
      if (!buys.ok) return { ...base, ok: false as const, reason: buys.reason };
      const info = new Map([
        ...positions.info,
        ...(await contractInfo(tx, [...new Set(buys.orders.map((o) => o.contractId))])),
      ]);
      return {
        ...base,
        ...ledgerPortfolio(type, balances.accounts, open, info, marks, {
          orders: buys.orders,
          asOf,
        }),
      };
    },
    // inside another transaction this is a savepoint, and that transaction's isolation applies
    { isolationLevel: "repeatable read" },
  );
