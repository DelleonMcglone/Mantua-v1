import { and, eq, sql } from "drizzle-orm";
import { db } from "../db/client.ts";
import { agentWallets } from "../db/schema/agent.ts";
import { dailyWalletSpend } from "../db/schema/safety.ts";
import { userPreferences } from "../db/schema/users.ts";
import { users } from "../db/schema/users.ts";
import { env } from "../env.ts";
import { DEFAULT_DAILY_CAP_USD, HARD_DAILY_CAP_USD } from "./constants.ts";
import { assertCustodySpend } from "./custody/custody-gate.ts";
import { SafetyError } from "./errors.ts";
import { logger } from "./logger.ts";
import type { SpendProgress } from "./spend-progress.ts";

/**
 * Cap enforcement is ON, unconditionally, on every network. Phase 5b-2
 * originally keyed this off MANTUA_NETWORK (no-op unless mainnet), but the
 * cap is the guardrail the agent's own system prompt promises users, and the
 * autonomy loops (chat swaps, rebalance sweep, intent sweep) all route
 * through it — a rail that only binds in prod is a rail that never gets
 * exercised. USD equivalents come from live price feeds, so the semantics
 * hold; only the tokens are play money.
 *
 * C-019 — the SPENDING_CAP_ENFORCEMENT=off escape hatch is gone: a safety
 * rail an env var can silently no-op is a rail waiting to be off when it
 * matters, and the cap now fails CLOSED when pricing is unavailable (see
 * usd-pricing's strict helpers — no feed, no trade).
 */

/**
 * A dollar figure the cap can be compared with or the ledger can hold: a
 * real, finite number that is not negative. Every comparison with NaN is
 * false, so `NaN < 0` and `spent + NaN > cap` both let a spend through, and
 * Postgres stores NaN in a numeric column without complaint. Each function
 * below refuses such a value before it compares or writes anything.
 */
function isUsdFigure(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n >= 0;
}

function assertUsdAmount(fn: string, usdAmount: unknown): asserts usdAmount is number {
  if (!isUsdFigure(usdAmount)) {
    throw new Error(`${fn}: usdAmount must be a finite non-negative number`);
  }
}

/**
 * What a read or write runs on: the pool, or one transaction's connection.
 * The atomic reservation passes its transaction so the lock, the reads and
 * the write all share ONE connection.
 */
type Conn = Pick<typeof db, "select" | "insert" | "update" | "execute">;

function utcDate(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Resolve the configured cap (USD) for a wallet address. Looks at the user's
 * primary wallet first, then agent wallets. Falls back to the default if no
 * record is found (treats it as an unknown wallet — we still cap it).
 */
export async function getDailyCap(address: string, conn: Conn = db): Promise<number> {
  const lower = address.toLowerCase();
  const [user] = await conn
    .select({ cap: userPreferences.dailyCapUsd })
    .from(users)
    .innerJoin(userPreferences, eq(userPreferences.userId, users.id))
    .where(eq(users.primaryAddress, lower))
    .limit(1);
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- drizzle types the row as defined, but the array is empty when no row matches.
  if (user) return Math.min(Number(user.cap), HARD_DAILY_CAP_USD);

  const [agent] = await conn
    .select({ cap: agentWallets.dailyCapUsd })
    .from(agentWallets)
    .where(eq(agentWallets.address, lower))
    .limit(1);
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- drizzle types the row as defined, but the array is empty when no row matches.
  if (agent) return Math.min(Number(agent.cap), HARD_DAILY_CAP_USD);

  return DEFAULT_DAILY_CAP_USD;
}

/** Return today's accumulated spend (USD) for a wallet. */
export async function getDailySpend(
  address: string,
  spendDate: string = utcDate(),
  conn: Conn = db,
): Promise<number> {
  const lower = address.toLowerCase();
  const [row] = await conn
    .select({ spent: dailyWalletSpend.spentUsd })
    .from(dailyWalletSpend)
    .where(
      and(eq(dailyWalletSpend.walletAddress, lower), eq(dailyWalletSpend.spendDate, spendDate)),
    )
    .limit(1);
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- drizzle types the row as defined, but the array is empty when no row matches.
  return row ? Number(row.spent) : 0;
}

/**
 * Sibling agent wallets for cross-chain cap sharing: if `address` is one
 * of a user's per-chain agent wallets, return ALL of that user's agent
 * wallet addresses so today's spend aggregates across chains — otherwise
 * two per-chain wallets would silently double the daily cap.
 */
async function capAddressGroup(lower: string, conn: Conn = db): Promise<string[]> {
  const owner = (
    await conn
      .select({ userId: agentWallets.userId })
      .from(agentWallets)
      .where(eq(agentWallets.address, lower))
      .limit(1)
  ).at(0);
  if (!owner) return [lower];
  const rows = await conn
    .select({ address: agentWallets.address })
    .from(agentWallets)
    .where(eq(agentWallets.userId, owner.userId));
  const addrs = new Set(rows.map((r) => r.address.toLowerCase()));
  addrs.add(lower);
  return [...addrs];
}

/**
 * P1-001 — assert that `usdAmount` would not push the wallet over its
 * configured cap or the hard absolute ceiling. Read-only; does NOT increment
 * the ledger. Call `recordSpending` after the on-chain receipt confirms.
 *
 * For agent wallets the spend aggregates across every chain's wallet of
 * the same user — one shared daily cap, not one per chain.
 *
 * Enforced on every network, unconditionally (C-019 — no env off-switch).
 */
export async function checkSpendingCap(address: string, usdAmount: number): Promise<void> {
  assertUsdAmount("checkSpendingCap", usdAmount);
  if (usdAmount > HARD_DAILY_CAP_USD) {
    throw new SafetyError(
      "spending_cap_hard_ceiling",
      `Single transaction $${String(usdAmount)} exceeds the absolute ceiling of $${String(HARD_DAILY_CAP_USD)}.`,
      { usdAmount, hardCeiling: HARD_DAILY_CAP_USD },
    );
  }
  // Task 074 — an institutional wallet also answers to its institution's
  // standing, segregation, per-trade cap and aggregate daily cap.
  await assertCustodySpend(address, usdAmount);
  const group = await capAddressGroup(address.toLowerCase());
  const [cap, ...spends] = await Promise.all([
    getDailyCap(address),
    ...group.map((a) => getDailySpend(a)),
  ]);
  assertCapHeadroom(cap, spends, usdAmount);
}

/**
 * The cap comparison itself, apart from the reads: `spends` are today's
 * recorded totals for every wallet that shares the cap. A cap or a recorded
 * spend that is not a real amount cannot be compared with anything, so the
 * spend is refused: no verified headroom, no spend (fails closed).
 */
export function assertCapHeadroom(cap: number, spends: readonly number[], usdAmount: number): void {
  assertUsdAmount("checkSpendingCap", usdAmount);
  const spent = spends.reduce((s, v) => s + v, 0);
  if (!isUsdFigure(cap) || !spends.every(isUsdFigure) || !isUsdFigure(spent)) {
    throw new SafetyError(
      "spending_cap_exceeded",
      "The daily cap cannot be verified right now, so this transaction is not allowed.",
      { reason: "cap_unavailable", usdAmount },
    );
  }
  if (spent + usdAmount > cap) {
    throw new SafetyError(
      "spending_cap_exceeded",
      `Daily cap $${String(cap)} would be exceeded ($${String(spent)} already spent today, +$${String(usdAmount)}).`,
      { cap, spent, usdAmount },
    );
  }
}

/**
 * Increment today's ledger entry. Idempotent on (wallet, date) via UPSERT.
 * Caller should pass the actual settled USD value of the transaction.
 * Returns the UTC date of the row it wrote, which a refund must name (SC-4).
 */
export async function recordSpending(address: string, usdAmount: number): Promise<string> {
  assertUsdAmount("recordSpending", usdAmount);
  const spendDate = utcDate();
  await writeSpend(db, address.toLowerCase(), spendDate, usdAmount);
  return spendDate;
}

/** A real calendar date written YYYY-MM-DD, as the ledger stores it. Postgres has no year 0. */
export function isSpendDate(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || v.startsWith("0000")) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

async function writeSpend(
  conn: Conn,
  lower: string,
  spendDate: string,
  usdAmount: number,
): Promise<void> {
  await conn
    .insert(dailyWalletSpend)
    .values({ walletAddress: lower, spendDate, spentUsd: String(usdAmount), txCount: 1 })
    .onConflictDoUpdate({
      target: [dailyWalletSpend.walletAddress, dailyWalletSpend.spendDate],
      set: {
        spentUsd: sql`${dailyWalletSpend.spentUsd} + ${usdAmount}`,
        txCount: sql`${dailyWalletSpend.txCount} + 1`,
        updatedAt: sql`now()`,
      },
    });
}

/**
 * SEC-002 — the seams of an atomic reservation: run `fn` while holding a
 * lock that serializes every reservation against the same daily cap, then
 * check and record inside it.
 */
export interface SpendReserveIo {
  lockKey: (address: string) => Promise<string>;
  withLock: <T>(key: string, fn: () => Promise<T>) => Promise<T>;
  check: (address: string, usdAmount: number) => Promise<void>;
  /** Resolves to the UTC date of the ledger row it wrote. */
  record: (address: string, usdAmount: number) => Promise<string>;
}

/**
 * SEC-002 — check-and-record as one step. `checkSpendingCap` followed later
 * by `recordSpending` lets N concurrent requests each see the same "spent"
 * total (the record waits for a receipt, seconds later), so N sends can each
 * pass a cap only one of them fits. A reservation inks the spend before the
 * money moves, under a lock held across the check; the caller reverses it
 * (`reverseSpending`) if the transfer is never created or fails, naming the
 * date this returns (SC-4).
 */
export function makeReserveSpending(io: SpendReserveIo) {
  return async (address: string, usdAmount: number): Promise<string> => {
    assertUsdAmount("reserveSpending", usdAmount);
    const lower = address.toLowerCase();
    const key = await io.lockKey(lower);
    return io.withLock(key, async () => {
      await io.check(lower, usdAmount);
      return io.record(lower, usdAmount);
    });
  };
}

/**
 * Production reservation: a Postgres transaction-scoped advisory lock keyed
 * on the cap group (every agent wallet of one user shares one cap), so two
 * lambdas reserving against the same cap run one after the other. The lock
 * is released when the transaction commits — after the record is visible.
 */
export const reserveSpending = makeReserveSpending({
  lockKey: async (lower) => capLockName((await capAddressGroup(lower)).sort()[0] ?? lower),
  withLock: (key, fn) =>
    db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
      return fn();
    }),
  check: checkSpendingCap,
  record: recordSpending,
});

/**
 * The advisory-lock name for one wallet of a cap group. The agent path locks
 * the group's lowest address and the user-signed path locks them all, so the
 * two meet on the same name, except while a lower-sorting sibling wallet is
 * being created (SC-3: the agent path does not re-read the group).
 */
function capLockName(address: string): string {
  return `mantua:spend:${address}`;
}

/**
 * One inked spend intent: which ledger row holds it and for how much. Only
 * `reserveSpendIntent` creates one, and `releaseSpendIntent` gives back
 * exactly that row and amount, once.
 */
export interface SpendReservation {
  readonly address: string;
  readonly usdAmount: number;
  /** UTC date of the ledger row that was inked. */
  readonly spendDate: string;
}

/** Reservations this process inked and has not yet given back. */
const liveReservations = new WeakSet<SpendReservation>();

/**
 * SC-2 — check and ink as ONE step for calldata the user signs themselves.
 *
 * One transaction on one connection: lock every wallet that shares the cap,
 * read its cap and today's spends, compare, write the intent,
 * commit. Two requests against the same cap therefore run one after the
 * other, and the second sees the first one's ink. Because nothing inside the
 * lock needs a second connection, a burst of requests queues for the pool
 * instead of starving it.
 *
 * Anything that goes wrong (no connection, a failed query, a failed commit)
 * throws before the caller issues calldata, and the transaction's write is
 * rolled back: no verified reservation, no calldata.
 *
 * The institution check (`assertCustodySpend`) runs first, on its own
 * connection, because that module reads through the pool. It is a
 * pre-check here, not serialized by the lock.
 */
export async function reserveSpendIntent(
  address: string,
  usdAmount: number,
): Promise<SpendReservation> {
  assertUsdAmount("reserveSpendIntent", usdAmount);
  if (usdAmount > HARD_DAILY_CAP_USD) {
    throw new SafetyError(
      "spending_cap_hard_ceiling",
      `Single transaction $${String(usdAmount)} exceeds the absolute ceiling of $${String(HARD_DAILY_CAP_USD)}.`,
      { usdAmount, hardCeiling: HARD_DAILY_CAP_USD },
    );
  }
  const lower = address.toLowerCase();
  await assertCustodySpend(address, usdAmount);
  // The server gives up on the lock well before the client-side
  // `query_timeout` does. If the client gave up first, the rollback would
  // queue behind the lock wait, time out too, and return a connection to the
  // pool with this transaction still open on it.
  const lockTimeoutMs = Math.min(5_000, Math.floor(env.DATABASE_QUERY_TIMEOUT_MS / 2));
  const reserve = async (tx: Conn): Promise<SpendReservation> => {
    await tx.execute(sql`select set_config('lock_timeout', ${String(lockTimeoutMs)}, true)`);
    // Lock EVERY wallet that shares the cap, then read the group again: a
    // sibling wallet can be created while we wait. Holding each member's
    // name means any two requests against the same cap have at least one
    // name in common, even if one of them read the group before the sibling
    // existed. Sorted, so two requests take shared names in the same order.
    const held = new Set<string>();
    let group = await capAddressGroup(lower, tx);
    for (let i = 0; i < 4 && group.some((a) => !held.has(a)); i++) {
      for (const member of [...group].sort()) {
        if (held.has(member)) continue;
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${capLockName(member)}))`);
        held.add(member);
      }
      group = await capAddressGroup(lower, tx);
    }
    if (group.some((a) => !held.has(a))) {
      throw new SafetyError(
        "spending_cap_exceeded",
        "The daily cap cannot be verified right now, so this transaction is not allowed.",
        { reason: "cap_unavailable", usdAmount },
      );
    }
    // Read the date only once the lock is held: a request that waited across
    // UTC midnight is checked and inked against the new day.
    const spendDate = utcDate();
    const cap = await getDailyCap(lower, tx);
    const spends: number[] = [];
    for (const member of group) spends.push(await getDailySpend(member, spendDate, tx));
    assertCapHeadroom(cap, spends, usdAmount);
    await writeSpend(tx, lower, spendDate, usdAmount);
    return Object.freeze({ address: lower, usdAmount, spendDate });
  };
  // Read committed, pinned: each read after the lock must see what the
  // previous holder committed, whatever the database's default is.
  const reservation = await db.transaction(reserve, { isolationLevel: "read committed" });
  liveReservations.add(reservation);
  return reservation;
}

/**
 * Give back an intent that `reserveSpendIntent` inked, because the calldata
 * it was for was never issued. It subtracts exactly the reserved amount from
 * exactly the row that was inked (the reservation's own UTC date, never
 * "today"), and floors at zero.
 *
 * Only a reservation this process created and has not already released is
 * accepted, so a release can never be repeated or invented: it cannot lower
 * the ledger by more than the one reservation raised it.
 */
export async function releaseSpendIntent(reservation: SpendReservation): Promise<void> {
  if (!liveReservations.has(reservation)) {
    throw new Error("releaseSpendIntent: not a live reservation");
  }
  // Claimed before the write: a failed write leaves the intent inked
  // (over-counted, which is safe) and it can never be released twice.
  liveReservations.delete(reservation);
  await lowerSpend(reservation.address, reservation.spendDate, reservation.usdAmount);
}

/**
 * C-015 / SC-4 — reverse a previously-recorded spend whose transaction failed.
 *
 * It lowers only the row the spend was written to: `spendDate` is the date
 * `recordSpending` returned, never "today". Crediting today would let a failure
 * reported after 00:00 UTC pay for new spending that day. A row that does not
 * exist is not created. Floors both the accumulated USD and the tx count at
 * zero so a double reversal cannot produce negative ledger state.
 */
export async function reverseSpending(
  address: string,
  usdAmount: number,
  spendDate: string,
): Promise<void> {
  assertUsdAmount("reverseSpending", usdAmount);
  if (!isSpendDate(spendDate)) throw new Error("reverseSpending: spendDate is not a date");
  await lowerSpend(address.toLowerCase(), spendDate, usdAmount);
}

/** Take `usdAmount` off one existing ledger row, never below zero. */
async function lowerSpend(lower: string, spendDate: string, usdAmount: number): Promise<void> {
  await db
    .update(dailyWalletSpend)
    .set({
      spentUsd: sql`GREATEST(${dailyWalletSpend.spentUsd} - ${usdAmount}, 0)`,
      txCount: sql`GREATEST(${dailyWalletSpend.txCount} - 1, 0)`,
      updatedAt: sql`now()`,
    })
    .where(
      and(eq(dailyWalletSpend.walletAddress, lower), eq(dailyWalletSpend.spendDate, spendDate)),
    );
}

export interface ReservedSpendIo {
  /** Resolves to the UTC date of the ledger row it wrote. */
  reserve: (address: string, usdAmount: number) => Promise<string>;
  reverse: (address: string, usdAmount: number, spendDate: string) => Promise<void>;
}

/**
 * SEC-010b / SC-10 — reserve the cap, run one agent spend, and settle the
 * reservation by what is known when `run` returns or throws. It is handed back
 * only when nothing was spent; anything uncertain keeps it until 00:00 UTC, so
 * a trade that later confirms is never missing from the cap.
 *
 *   - returns → kept (the spend happened);
 *   - throws before `sending()` → nothing was sent: reversed;
 *   - throws after `submitted()` with `finalizerSettles` → a pending execution
 *     carrying `provisionalSpendingUsd` is stored, so the webhook finalizer
 *     keeps or reverses it; reversing here too would refund it twice;
 *   - throws after `refused()` → Circle never created it: reversed;
 *   - throws `CircleTransactionFailedError` → Circle reported a terminal
 *     failure: reversed;
 *   - throws anything else → outcome unknown (a lost response, a failed status
 *     read, a receipt timeout): kept.
 */
export async function reservedSpend<T>(
  address: string,
  usdAmount: number,
  run: (progress: SpendProgress) => Promise<T>,
  opts: { finalizerSettles: boolean },
  io: ReservedSpendIo = { reserve: reserveSpending, reverse: reverseSpending },
): Promise<T> {
  assertUsdAmount("reservedSpend", usdAmount);
  const spendDate = await io.reserve(address, usdAmount);
  const seen = { sending: false, refused: false, submitted: false };
  try {
    return await run({
      spendDate,
      sending: () => {
        seen.sending = true;
      },
      refused: () => {
        seen.refused = true;
      },
      submitted: () => {
        seen.submitted = true;
      },
    });
  } catch (err) {
    if (seen.submitted && opts.finalizerSettles) throw err;
    const sent = seen.sending || seen.submitted;
    const failed = err instanceof Error && err.name === "CircleTransactionFailedError";
    if (!sent || seen.refused || failed) {
      await io.reverse(address, usdAmount, spendDate);
    } else {
      logger.warn(
        { err, address, usdAmount },
        "reservedSpend: outcome unknown, reservation kept until the UTC reset",
      );
    }
    throw err;
  }
}

/**
 * IO seam for `guardSpend` — defaults to the real atomic reservation; tests
 * inject fakes to assert the reserve-then-issue order and the release.
 */
export interface SpendGuardIo {
  reserve: (address: string, usdAmount: number) => Promise<SpendReservation>;
  release: (reservation: SpendReservation) => Promise<void>;
}

export const defaultSpendGuardIo: SpendGuardIo = {
  reserve: reserveSpendIntent,
  release: releaseSpendIntent,
};

/**
 * C-019 / SC-2 — the sequence every user-signed money path runs: price the
 * spend, RESERVE it (cap check and ledger ink as one atomic step), then
 * issue the thing that moves money (executable calldata). Each step only
 * runs when the previous one succeeded: a pricing failure or a refused
 * reservation issues nothing, and a failed issuance gives the reservation
 * back, so it leaves no ink.
 *
 * The reservation comes BEFORE the calldata. With the earlier
 * check-issue-record order, concurrent requests each saw the same "spent"
 * total and each passed a cap only one of them fitted.
 *
 * The ink is a provisional INTENT: the user submits the transaction
 * themselves. Abandoned calldata consumes headroom until the UTC reset —
 * conservative by design (an intent that overcounts is safe; one that
 * undercounts is the bug this guard exists to close). If the release after
 * a failed issuance itself fails, the intent stays inked for the same
 * reason, and the issuance error is the one reported.
 */
export async function guardSpend<T>(
  resolveUsd: () => Promise<number>,
  address: string,
  issue: (usd: number) => Promise<T>,
  io: SpendGuardIo = defaultSpendGuardIo,
): Promise<T> {
  const usd = await resolveUsd();
  assertUsdAmount("guardSpend", usd);
  const reservation = await io.reserve(address, usd);
  try {
    return await issue(usd);
  } catch (err) {
    try {
      await io.release(reservation);
    } catch (releaseErr) {
      logger.warn(
        { err: releaseErr, address: reservation.address, usd },
        "spending-cap: intent release failed; the intent stays inked",
      );
    }
    throw err;
  }
}
