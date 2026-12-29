/** The deletion requests' database half. */
import { and, eq, gt, inArray, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { accountDeletionRequests as requests } from "../../db/schema/account-deletion.ts";
import { agentWallets } from "../../db/schema/agent.ts";
import { circleExecutions } from "../../db/schema/circle.ts";
import { institutionMembers } from "../../db/schema/institutions.ts";
import { users } from "../../db/schema/users.ts";
import { waitlist } from "../../db/schema/waitlist.ts";
import { membershipForWallet } from "../custody/custody-store.ts";
import { eraseRecords } from "./erase.ts";
import { GRACE_DAYS, SETTLE_HOURS, type Blocker } from "./rules.ts";

export type DeletionRequest = typeof requests.$inferSelect;
const OPEN = ["scheduled", "running"];

/** Minutes one pass has a request to itself. No pass can run longer than five. */
const LEASE_MINUTES = 10;
const free = or(
  isNull(requests.checkedAt),
  lte(requests.checkedAt, sql`now() - make_interval(mins => ${LEASE_MINUTES})`),
);

/** The account's open request, if it has one. */
export async function openRequest(db: DB, userId: string): Promise<DeletionRequest | null> {
  const rows = await db
    .select()
    .from(requests)
    .where(and(eq(requests.userId, userId), inArray(requests.status, OPEN)))
    .limit(1);
  return rows.at(0) ?? null;
}

/** Schedule a deletion, or return the one already open. */
export async function schedule(db: DB, userId: string): Promise<DeletionRequest> {
  await db
    .insert(requests)
    .values({ userId, executeAfter: sql`now() + make_interval(days => ${GRACE_DAYS})` })
    .onConflictDoNothing();
  const row = await openRequest(db, userId);
  if (!row) throw new Error("account deletion: the request was not stored");
  return row;
}

/** @returns false when there was nothing left to cancel, or it has already started */
export async function cancel(db: DB, userId: string): Promise<boolean> {
  const rows = await db
    .update(requests)
    .set({ status: "cancelled", finishedAt: sql`now()` })
    .where(and(eq(requests.userId, userId), eq(requests.status, "scheduled")))
    .returning({ id: requests.id });
  return rows.length > 0;
}

/**
 * Requests with a step to take now, oldest first. Those that have started
 * have their own share of a pass, so requests waiting on people never hold
 * up an erasure.
 */
export async function dueRequests(db: DB, limit: number): Promise<DeletionRequest[]> {
  const pick = (due: SQL | undefined) =>
    db
      .select()
      .from(requests)
      .where(due)
      .orderBy(sql`${requests.checkedAt} NULLS FIRST`, requests.executeAfter)
      .limit(limit);
  const started = await pick(
    and(
      eq(requests.status, "running"),
      free,
      or(
        isNull(requests.loginDeletedAt),
        lte(requests.loginDeletedAt, sql`now() - make_interval(hours => ${SETTLE_HOURS})`),
      ),
    ),
  );
  const scheduled = await pick(
    and(
      eq(requests.status, "scheduled"),
      lte(requests.executeAfter, sql`now()`),
      // One that is waiting on the person is looked at again hourly.
      or(isNull(requests.checkedAt), lte(requests.checkedAt, sql`now() - interval '1 hour'`)),
    ),
  );
  return [...started, ...scheduled];
}

export interface AccountRecord {
  privyUserId: string;
  primaryAddress: string | null;
  agentWallets: string[];
  pendingExecutions: number;
  institutionMember: boolean;
  unreadNetwork: boolean;
}

export async function readAccount(db: DB, userId: string): Promise<AccountRecord | null> {
  const user = (await db.select().from(users).where(eq(users.id, userId)).limit(1)).at(0);
  if (!user) return null;
  const wallets = await db
    .select({ address: agentWallets.address, blockchain: agentWallets.blockchain })
    .from(agentWallets)
    .where(eq(agentWallets.userId, userId));
  const pending = await db
    .select({ id: circleExecutions.id })
    .from(circleExecutions)
    .where(
      and(
        eq(circleExecutions.userId, userId),
        eq(circleExecutions.status, "pending"),
        // One stuck for longer never finished, and must not hold the account forever.
        gt(circleExecutions.createdAt, sql`now() - interval '7 days'`),
      ),
    );
  const member = await db
    .select({ id: institutionMembers.id })
    .from(institutionMembers)
    .where(and(eq(institutionMembers.userId, userId), eq(institutionMembers.status, "active")));
  // Someone removed from an institution can still hold a wallet that is the institution's.
  const theirs = await Promise.all(wallets.map((w) => membershipForWallet(db, w.address)));
  return {
    privyUserId: user.privyUserId,
    primaryAddress: user.primaryAddress?.toLowerCase() ?? null,
    agentWallets: wallets.map((w) => w.address.toLowerCase()),
    pendingExecutions: pending.length,
    institutionMember: member.length > 0 || theirs.some((m) => m !== null),
    unreadNetwork: wallets.some((w) => w.blockchain !== "ARC"),
  };
}

/** Take a due request for this pass. @returns false when another pass has it, or it has moved on */
export async function take(db: DB, request: DeletionRequest): Promise<boolean> {
  const rows = await db
    .update(requests)
    .set({ checkedAt: sql`now()` })
    .where(and(eq(requests.id, request.id), eq(requests.status, request.status), free))
    .returning({ id: requests.id });
  return rows.length > 0;
}

/** Record why a due deletion could not start. */
export async function hold(db: DB, id: string, blockers: Blocker[]): Promise<void> {
  await db
    .update(requests)
    .set({ blockers, checkedAt: sql`now()` })
    .where(and(eq(requests.id, id), eq(requests.status, "scheduled")));
}

/** Take the deletion past the point of cancelling. @returns false when it was cancelled first */
export async function claim(
  db: DB,
  id: string,
  privyUserId: string,
  wallets: string[],
): Promise<boolean> {
  const rows = await db
    .update(requests)
    .set({ status: "running", privyUserId, wallets, blockers: [], checkedAt: sql`now()` })
    .where(and(eq(requests.id, id), eq(requests.status, "scheduled")))
    .returning({ id: requests.id });
  return rows.length > 0;
}

/** Go back to waiting: something arrived in the wallets before the login could be deleted. */
export async function release(db: DB, id: string, blockers: Blocker[]): Promise<void> {
  await db
    .update(requests)
    .set({
      status: "scheduled",
      privyUserId: null,
      wallets: null,
      blockers,
      checkedAt: sql`now()`,
    })
    .where(
      and(eq(requests.id, id), eq(requests.status, "running"), isNull(requests.loginDeletedAt)),
    );
}

export async function deleteWaitlistRows(db: DB, emails: string[]): Promise<void> {
  if (emails.length === 0) return;
  await db.delete(waitlist).where(inArray(sql`lower(${waitlist.email})`, emails));
}

/** @param at a moment no later than the login's deletion */
export async function loginDeleted(db: DB, id: string, at: Date): Promise<void> {
  const rows = await db
    .update(requests)
    .set({ loginDeletedAt: at, lastError: null, checkedAt: sql`now()` })
    .where(
      and(eq(requests.id, id), eq(requests.status, "running"), isNull(requests.loginDeletedAt)),
    )
    .returning({ id: requests.id });
  if (rows.length === 0) throw new Error("account deletion: the login's deletion was not noted");
}

/** @param reason a short code; never a message, which could name the person */
export async function failed(db: DB, id: string, reason: string): Promise<void> {
  await db
    .update(requests)
    .set({
      attempts: sql`${requests.attempts} + 1`,
      lastError: reason.slice(0, 200),
      checkedAt: sql`now()`,
    })
    .where(eq(requests.id, id));
}

/**
 * Erase the records and close the request, all or nothing.
 *
 * @throws when the request is not ready for it
 */
export async function eraseAndClose(db: DB, id: string): Promise<Record<string, number>> {
  return db.transaction(async (tx) => {
    const row = (
      await tx
        .select()
        .from(requests)
        .where(and(eq(requests.id, id), eq(requests.status, "running")))
        .for("update")
    ).at(0);
    if (!row?.loginDeletedAt) throw new Error("account deletion: not ready to erase");
    const counts = await eraseRecords(tx, {
      userId: row.userId,
      wallets: row.wallets as string[],
      loginDeletedAt: row.loginDeletedAt,
    });
    await tx
      .update(requests)
      .set({
        status: "done",
        finishedAt: sql`now()`,
        privyUserId: null,
        wallets: null,
        lastError: null,
        counts,
      })
      .where(eq(requests.id, id));
    return counts;
  });
}
