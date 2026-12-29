/** Repeating finished deletions on a database restored from before them. */
import { isNotNull, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { accountDeletionRequests as requests } from "../../db/schema/account-deletion.ts";
import { eraseRecords } from "./erase.ts";

export interface Deleted {
  userId: string;
  loginDeletedAt: string;
}

/** Every account whose login is gone, erased yet or not. */
export async function exportDeletions(db: DB): Promise<Deleted[]> {
  const rows = await db
    .select({ userId: requests.userId, at: requests.loginDeletedAt })
    .from(requests)
    .where(isNotNull(requests.loginDeletedAt));
  return rows.flatMap((r) =>
    r.at ? [{ userId: r.userId, loginDeletedAt: r.at.toISOString() }] : [],
  );
}

/** @returns how many were erased, and how many the backup never held or already had erased */
export async function replayDeletions(
  db: DB,
  list: readonly Deleted[],
): Promise<{ erased: number; skipped: number }> {
  const done = { erased: 0, skipped: 0 };
  for (const { userId, loginDeletedAt } of list) {
    const erased = await db.transaction(async (tx) => {
      const live = await tx.execute(
        sql`SELECT 1 FROM users WHERE id = ${userId} AND privy_user_id NOT LIKE 'erased:%' FOR UPDATE`,
      );
      if (live.rows.length === 0) return false;
      // The addresses were cleared when the deletion ended; the restored rows still name them.
      const found = await tx.execute<{ w: string }>(sql`
        SELECT DISTINCT lower(w) AS w FROM (
          SELECT primary_address AS w FROM users WHERE id = ${userId}
          UNION SELECT address FROM agent_wallets WHERE user_id = ${userId}
          UNION SELECT wallet_address FROM portfolio_transactions WHERE user_id = ${userId}
          UNION SELECT wallet_address FROM market_positions WHERE user_id = ${userId}
          UNION SELECT wallet_address FROM activity WHERE user_id = ${userId}
        ) a WHERE w IS NOT NULL`);
      await eraseRecords(tx, {
        userId,
        wallets: found.rows.map((r) => r.w),
        loginDeletedAt: new Date(loginDeletedAt),
      });
      // The request as the backup had it, or a fresh one, now finished.
      await tx.execute(sql`DELETE FROM account_deletion_requests WHERE user_id = ${userId}`);
      await tx.insert(requests).values({
        userId,
        status: "done",
        executeAfter: new Date(loginDeletedAt),
        loginDeletedAt: new Date(loginDeletedAt),
        finishedAt: sql`now()`,
      });
      return true;
    });
    done[erased ? "erased" : "skipped"] += 1;
  }
  return done;
}
