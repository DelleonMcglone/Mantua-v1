/**
 * Task 033 — the watchlist, insert-only (migration 0057): games, or one of
 * their contracts, added and removed; what is on it now is the latest
 * entry for each.
 */

import { asc } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { watchlistEntries } from "../../db/schema/decisions.ts";
import { foldWatchlist } from "./state.ts";

/** Adds a game (or one of its contracts) to the watchlist, or removes it. */
export async function watch(
  db: DB,
  action: "add" | "remove",
  gameId: string,
  contractId: string | null,
  now: number,
): Promise<void> {
  await db.insert(watchlistEntries).values({ at: new Date(now), action, gameId, contractId });
}

/** @returns what is on the watchlist now */
export async function watchlistNow(db: DB) {
  const rows = await db.select().from(watchlistEntries).orderBy(asc(watchlistEntries.id));
  return foldWatchlist(
    rows.map((r) => ({
      action: r.action === "remove" ? "remove" : "add",
      gameId: r.gameId,
      contractId: r.contractId,
      at: r.at.getTime(),
    })),
  );
}
