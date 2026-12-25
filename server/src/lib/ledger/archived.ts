/**
 * Which paper accounts are archived at a time: those a reset has replaced
 * by then (Task 027). An archived account takes no new orders, so nothing
 * in it can be traded with again: its cash, and what its positions are
 * worth, are not capital, and no percentage limit is measured on them. What
 * it still holds, and any order that can still fill, count against the
 * limits until they end. Its history is unchanged, and a time before the
 * reset reads as it was. Read-only.
 */

import { and, isNotNull, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { simAccounts } from "../../db/schema/paper-trading.ts";
import type { AccountType } from "./types.ts";

/**
 * @param db the Drizzle client
 * @param type paper or live; a live account is never archived
 * @param asOf unix ms
 * @returns the ids of the archived accounts
 */
export async function archivedAt(
  db: DB,
  type: AccountType,
  asOf: number,
): Promise<ReadonlySet<string>> {
  if (type !== "paper") return new Set();
  const a = simAccounts;
  const rows = await db
    .select({ id: a.replaces })
    .from(a)
    .where(and(isNotNull(a.replaces), lte(a.createdAt, new Date(asOf))));
  return new Set(rows.flatMap((r) => r.id ?? []));
}

/**
 * Which account each replacement took over from, at any time.
 * @returns the replaced account's id, by its replacement's id
 */
export async function replacementsOf(
  db: DB,
  type: AccountType,
): Promise<ReadonlyMap<string, string>> {
  if (type !== "paper") return new Map();
  const a = simAccounts;
  const rows = await db
    .select({ id: a.accountId, replaces: a.replaces })
    .from(a)
    .where(isNotNull(a.replaces));
  return new Map(rows.flatMap((r) => (r.replaces === null ? [] : [[r.id, r.replaces] as const])));
}
