/**
 * Task 022 — `get_balances(account_type, as_of)` and
 * `get_positions(account_type, as_of)` from the stored ledger. Both
 * re-derive from events at or before as_of, so any past time can be
 * reconstructed. The account type is required and every result names it:
 * paper and live are never read together.
 *
 * Positions carry their game and team from Task 013's mapping and are
 * grouped by game, so positions on one game across venues are one
 * exposure, as Task 018 counts it. Read-only.
 */

import { and, desc, eq, inArray, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { portfolioFxRates } from "../../db/schema/portfolio-ledger.ts";
import {
  venueContractMappings,
  venueContractStatus,
} from "../../db/schema/venue-data-contracts.ts";
import { anyVenue } from "../venue-data/read-rows.ts";
import { archivedAt, replacedAccounts } from "./archived.ts";
import { balancesAt, totalsByType, type Rate } from "./balances.ts";
import type { ContractInfo } from "./portfolio-state.ts";
import { held, positionsAt } from "./positions.ts";
import { lotMethodAt, portfolioSettingsAt, readPortfolioSettings } from "./settings.ts";
import { accountsOf, eventsOf } from "./store.ts";
import type { AccountType, LedgerEvent } from "./types.ts";

/** Each contract's game and the team it pays on (Task 013). */
export async function contractInfo(
  db: DB,
  ids: readonly string[],
): Promise<Map<string, ContractInfo>> {
  if (ids.length === 0) return new Map();
  const m = venueContractMappings;
  const rows = await db
    .select()
    .from(m)
    .where(inArray(m.contractId, [...ids]));
  return new Map(
    rows.map((r) => {
      const o = r.outcome as { kind?: string; teamKey?: string } | null;
      return [
        r.contractId,
        {
          gameId: r.canonicalGameId ?? "unmapped",
          teamKey: o?.kind === "winner" && o.teamKey ? o.teamKey : "unknown",
        },
      ];
    }),
  );
}

/** Each contract's latest market status at a time (Task 012): open, paused, closed or settled. */
export async function statusAt(
  db: DB,
  ids: readonly string[],
  t: number,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const s = venueContractStatus;
  for (const id of ids) {
    const r = (
      await db
        .select({ status: s.status })
        .from(s)
        .where(and(anyVenue(s.venue), eq(s.contractId, id), lte(s.observedAt, new Date(t))))
        .orderBy(desc(s.observedAt))
        .limit(1)
    ).at(0);
    if (r) out.set(id, r.status);
  }
  return out;
}

/** Every recorded conversion rate. */
export async function ratesOf(db: DB): Promise<Rate[]> {
  const rows = await db.select().from(portfolioFxRates);
  return rows.map((r) => ({
    currency: r.currency,
    usd: Number(r.usd),
    source: r.source,
    at: r.at.getTime(),
  }));
}

/** One account type's accounts, all their events, the contracts in them and the accounts resets replaced: the same whatever the as_of. */
export async function ledgerRows(db: DB, type: AccountType) {
  const accounts = await accountsOf(db, type);
  const events = new Map<string, LedgerEvent[]>();
  for (const a of accounts) events.set(a.id, await eventsOf(db, a.id));
  const ids = [...new Set([...events.values()].flat().flatMap((e) => e.contractId ?? []))];
  return { accounts, events, ids, replaced: await replacedAccounts(db, type) };
}
export type LedgerRows = Awaited<ReturnType<typeof ledgerRows>>;

/**
 * One account type's accounts, their events, the markets closed and the accounts archived at as_of, and the lot method in force now.
 * @param rows the ledger, when the caller has read it for other times too
 */
export async function ledgerAt(db: DB, type: AccountType, asOf: number, rows?: LedgerRows) {
  const { accounts, events, ids, replaced } = rows ?? (await ledgerRows(db, type));
  const status = await statusAt(db, ids, asOf);
  const closed = new Set(ids.filter((id) => ["closed", "settled"].includes(status.get(id) ?? "")));
  const archived = archivedAt(replaced, asOf);
  return { accounts, events, ids, status, closed, archived, method: lotMethodAt(Date.now()) };
}

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param asOf unix ms
 * @param locked what each account's resting orders hold back, in its currency, when the caller has read it (none otherwise)
 * @returns each account's balances and the type's totals by currency; cost under the lot method in force now, as the P&L
 */
export async function getBalances(
  db: DB,
  type: AccountType,
  asOf: number,
  locked?: ReadonlyMap<string, number>,
) {
  const l = await ledgerAt(db, type, asOf);
  const settings = portfolioSettingsAt(readPortfolioSettings(), asOf);
  const opts = {
    closed: l.closed,
    rates: await ratesOf(db),
    treatAsUsd: settings?.treatAsUsd ?? [],
    method: l.method,
  };
  const accounts = l.accounts.map((a) =>
    balancesAt(a, l.events.get(a.id) ?? [], asOf, {
      ...opts,
      lockedInOrders: locked?.get(a.id) ?? 0,
      archived: l.archived.has(a.id),
    }),
  );
  return { accountType: type, asOf, accounts, totals: totalsByType(accounts, type) };
}

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param asOf unix ms
 * @returns every position (held and closed) with its game and team, and the held ones grouped by game; cost figures as getBalances
 */
export async function getPositions(db: DB, type: AccountType, asOf: number) {
  const l = await ledgerAt(db, type, asOf);
  const info = await contractInfo(db, l.ids);
  const positions = l.accounts.flatMap((a) =>
    positionsAt(l.events.get(a.id) ?? [], asOf, l.closed, l.method).map((p) => ({
      ...p,
      accountType: type,
      currency: a.currency,
      gameId: info.get(p.contractId)?.gameId ?? "unmapped",
      teamKey: info.get(p.contractId)?.teamKey ?? "unknown",
    })),
  );
  const open = held(positions);
  const games = [...new Set(open.map((p) => info.get(p.contractId)?.gameId ?? "unmapped"))].sort();
  return {
    accountType: type,
    asOf,
    positions,
    byGame: games.map((g) => {
      const ps = positions.filter((p) => p.gameId === g && p.quantity > 0);
      return {
        gameId: g,
        venues: [...new Set(ps.map((p) => p.venue))].sort(),
        positions: ps.length,
        costBasis: Math.round(ps.reduce((a, p) => a + p.costBasis, 0) * 1e6) / 1e6,
      };
    }),
    info,
  };
}
