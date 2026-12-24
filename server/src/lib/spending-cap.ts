import { and, eq, sql } from "drizzle-orm";
import { db } from "../db/client.ts";
import { agentWallets } from "../db/schema/agent.ts";
import { dailyWalletSpend } from "../db/schema/safety.ts";
import { userPreferences } from "../db/schema/users.ts";
import { users } from "../db/schema/users.ts";
import { DEFAULT_DAILY_CAP_USD, HARD_DAILY_CAP_USD } from "./constants.ts";
import { assertCustodySpend } from "./custody/custody-gate.ts";
import { SafetyError } from "./errors.ts";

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

function utcDate(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Resolve the configured cap (USD) for a wallet address. Looks at the user's
 * primary wallet first, then agent wallets. Falls back to the default if no
 * record is found (treats it as an unknown wallet — we still cap it).
 */
export async function getDailyCap(address: string): Promise<number> {
  const lower = address.toLowerCase();
  const [user] = await db
    .select({ cap: userPreferences.dailyCapUsd })
    .from(users)
    .innerJoin(userPreferences, eq(userPreferences.userId, users.id))
    .where(eq(users.primaryAddress, lower))
    .limit(1);
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- drizzle types the row as defined, but the array is empty when no row matches.
  if (user) return Math.min(Number(user.cap), HARD_DAILY_CAP_USD);

  const [agent] = await db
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
): Promise<number> {
  const lower = address.toLowerCase();
  const [row] = await db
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
async function capAddressGroup(lower: string): Promise<string[]> {
  const owner = (
    await db
      .select({ userId: agentWallets.userId })
      .from(agentWallets)
      .where(eq(agentWallets.address, lower))
      .limit(1)
  ).at(0);
  if (!owner) return [lower];
  const rows = await db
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
 */
export async function recordSpending(address: string, usdAmount: number): Promise<void> {
  assertUsdAmount("recordSpending", usdAmount);
  const lower = address.toLowerCase();
  const today = utcDate();
  await db
    .insert(dailyWalletSpend)
    .values({ walletAddress: lower, spendDate: today, spentUsd: String(usdAmount), txCount: 1 })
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
  record: (address: string, usdAmount: number) => Promise<void>;
}

/**
 * SEC-002 — check-and-record as one step. `checkSpendingCap` followed later
 * by `recordSpending` lets N concurrent requests each see the same "spent"
 * total (the record waits for a receipt, seconds later), so N sends can each
 * pass a cap only one of them fits. A reservation inks the spend before the
 * money moves, under a lock held across the check; the caller reverses it
 * (`reverseSpending`) if the transfer is never created or fails.
 */
export function makeReserveSpending(io: SpendReserveIo) {
  return async (address: string, usdAmount: number): Promise<void> => {
    assertUsdAmount("reserveSpending", usdAmount);
    const lower = address.toLowerCase();
    const key = await io.lockKey(lower);
    await io.withLock(key, async () => {
      await io.check(lower, usdAmount);
      await io.record(lower, usdAmount);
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
  lockKey: async (lower) => {
    const group = await capAddressGroup(lower);
    return `mantua:spend:${[...group].sort()[0] ?? lower}`;
  },
  withLock: (key, fn) =>
    db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
      return fn();
    }),
  check: checkSpendingCap,
  record: recordSpending,
});

/**
 * C-015 — reverse a previously-recorded spend for the same wallet and UTC
 * day (a provisional record the on-chain receipt later contradicted: the
 * transaction reverted, so the ledger must show no spend). Floors both the
 * accumulated USD and the tx count at zero so a double-reversal cannot
 * produce negative ledger state.
 */
export async function reverseSpending(address: string, usdAmount: number): Promise<void> {
  assertUsdAmount("reverseSpending", usdAmount);
  const lower = address.toLowerCase();
  const today = utcDate();
  await db
    .insert(dailyWalletSpend)
    .values({ walletAddress: lower, spendDate: today, spentUsd: "0", txCount: 0 })
    .onConflictDoUpdate({
      target: [dailyWalletSpend.walletAddress, dailyWalletSpend.spendDate],
      set: {
        spentUsd: sql`GREATEST(${dailyWalletSpend.spentUsd} - ${usdAmount}, 0)`,
        txCount: sql`GREATEST(${dailyWalletSpend.txCount} - 1, 0)`,
        updatedAt: sql`now()`,
      },
    });
}

/**
 * SEC-010b — reserve the cap, run one agent spend, and settle the
 * reservation by what is known when `run` returns or throws:
 *
 *   - returns → the reservation stays (the spend happened);
 *   - throws before `markSubmitted()` → nothing was sent: reversed;
 *   - throws after `markSubmitted()` with `finalizerSettles` → a pending
 *     execution carrying `provisionalSpendingUsd` is on the ledger, so the
 *     webhook finalizer keeps or reverses it once Circle reports; reversing
 *     here too would count the refund twice;
 *   - throws a receipt timeout (outcome unknown) → kept, so a trade that
 *     later confirms is never missing from the cap (fails closed);
 *   - any other throw (a revert, a failed build) → reversed.
 */
export interface ReservedSpendIo {
  reserve: (address: string, usdAmount: number) => Promise<void>;
  reverse: (address: string, usdAmount: number) => Promise<void>;
}

export async function reservedSpend<T>(
  address: string,
  usdAmount: number,
  run: (markSubmitted: () => void) => Promise<T>,
  opts: { finalizerSettles: boolean },
  io: ReservedSpendIo = { reserve: reserveSpending, reverse: reverseSpending },
): Promise<T> {
  assertUsdAmount("reservedSpend", usdAmount);
  await io.reserve(address, usdAmount);
  const progress = { submitted: false };
  try {
    return await run(() => {
      progress.submitted = true;
    });
  } catch (err) {
    const outcomeUnknown = err instanceof Error && err.name === "CircleReceiptTimeoutError";
    const finalizerOwnsIt = progress.submitted && opts.finalizerSettles;
    if (!outcomeUnknown && !finalizerOwnsIt) await io.reverse(address, usdAmount);
    throw err;
  }
}

/**
 * IO seam for `guardSpend` — defaults to the real daily-ledger functions;
 * tests inject fakes to assert the check-then-issue-then-record order.
 */
export interface SpendGuardIo {
  check: typeof checkSpendingCap;
  record: typeof recordSpending;
}

const defaultSpendGuardIo: SpendGuardIo = {
  check: checkSpendingCap,
  record: recordSpending,
};

/**
 * C-019 — the sequence every money-moving path runs: price the spend, assert
 * cap headroom, issue the thing that moves money (executable calldata, a
 * swap tx), then record the spend on the daily ledger. Each step only runs
 * when the previous one succeeded — a failed check or a failed issuance
 * leaves no ink, and a pricing failure blocks the whole sequence.
 *
 * For user-signed calldata routes the record is a provisional INTENT: the
 * user submits the transaction themselves, so the server inks the ledger at
 * the moment it hands out executable calldata. Abandoned calldata consumes
 * headroom until the UTC reset — conservative by design (an intent that
 * overcounts is safe; one that undercounts is the bug this guard exists
 * to close).
 */
export async function guardSpend<T>(
  resolveUsd: () => Promise<number>,
  address: string,
  issue: (usd: number) => Promise<T>,
  io: SpendGuardIo = defaultSpendGuardIo,
): Promise<T> {
  const usd = await resolveUsd();
  assertUsdAmount("guardSpend", usd);
  await io.check(address, usd);
  const result = await issue(usd);
  await io.record(address, usd);
  return result;
}
