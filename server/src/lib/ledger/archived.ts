/**
 * Which paper accounts are archived at a time: those a reset has replaced
 * by then (Task 027). An archived account takes no new orders, so nothing
 * in it can be traded with again: its cash, and what its positions are
 * worth, are not capital, and no percentage limit is measured on them. What
 * it still holds, and any order that can still fill, count against the
 * limits until they end. Its history is unchanged, and a time before the
 * reset reads as it was. Read-only.
 */

import { isNotNull } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { simAccounts } from "../../db/schema/paper-trading.ts";
import type { AccountType } from "./types.ts";

/** An account a reset replaced, and when. */
export interface Replaced {
  id: string;
  at: number;
}

/**
 * @param db the Drizzle client
 * @param type paper or live; a live account is never archived
 * @returns every account a reset has replaced, at any time
 */
export async function replacedAccounts(db: DB, type: AccountType): Promise<Replaced[]> {
  if (type !== "paper") return [];
  const a = simAccounts;
  const rows = await db
    .select({ id: a.replaces, at: a.createdAt })
    .from(a)
    .where(isNotNull(a.replaces));
  return rows.flatMap((r) => (r.id === null ? [] : [{ id: r.id, at: r.at.getTime() }]));
}

/** The ids of the accounts archived at a time (unix ms). */
export const archivedAt = (replaced: readonly Replaced[], asOf: number): ReadonlySet<string> =>
  new Set(replaced.filter((r) => r.at <= asOf).map((r) => r.id));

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
