# Spending cap: numeric validation fix and review (2026-12-23)

Scope authorized by the founder on 2026-12-23: a narrowly scoped security
remediation of `server/src/lib/spending-cap.ts`, a review of the concurrency
and atomicity of spending reservations, an independent security review, and a
record of the other validation gaps for later remediation. Nothing outside the
spending enforcement controls was changed. No frozen path was touched.

## 1. The defect

Every comparison with NaN is false. The cap used `usdAmount < 0` to reject bad
amounts and `spent + usdAmount > cap` to enforce the limit, so:

| Input                                     | Before the fix                                                    |
| ----------------------------------------- | ----------------------------------------------------------------- |
| Amount NaN to `checkSpendingCap`          | Passed the check                                                  |
| Amount NaN to `recordSpending`            | `NaN` stored in `daily_wallet_spend.spent_usd`                    |
| Amount NaN to `reverseSpending`           | An existing row (for example 40.00) became `NaN`                  |
| Amount NaN through `guardSpend`           | Checked, calldata issued, `NaN` recorded                          |
| Recorded spend of `NaN` for the day       | Every later amount up to the 50,000 hard ceiling passed           |
| Configured cap of `NaN` (wallet or user)  | Every amount up to the hard ceiling passed                        |
| One sibling wallet's spend `NaN`          | The whole shared cap stopped being enforced                       |
| Recorded spend negative (for example -10) | Extra headroom: 505 passed against a cap of 500                   |
| Amount a string, array or boxed number    | Accepted and recorded (`"5"` recorded as 5.00)                    |
| Amount null, undefined, object or boolean | `guardSpend` issued calldata, then failed on the write: no record |

`reserveSpending` and `reservedSpend` already refused non-finite amounts, so
the agent trading paths were not exposed to a NaN amount. They were exposed to
a NaN cap or recorded spend, because both go through `checkSpendingCap`.

## 2. The fix

All in `server/src/lib/spending-cap.ts`:

- One rule, `isUsdFigure`: a real, finite number that is not negative.
- `checkSpendingCap`, `recordSpending`, `reverseSpending`, `reserveSpending`,
  `reservedSpend` and `guardSpend` each refuse any other amount before they
  read, compare, issue or write anything.
- The comparison moved into `assertCapHeadroom(cap, spends, usdAmount)`. If the
  cap, any wallet's recorded spend, or their sum is not a valid figure, it
  throws `SafetyError("spending_cap_exceeded")` with
  `details.reason = "cap_unavailable"`. No verified headroom, no spend.
- No new error code, no change to `errors.ts`, no schema change.

Behaviour for valid inputs is unchanged: same verdicts, same error codes,
messages and details, same ledger values.

### Consequences to know about

- A wallet whose recorded spend for the day is already `NaN` is now refused
  for the rest of that UTC day, including its sibling wallets. Before, it had
  no cap at all. A valid record or reversal does not repair a `NaN` row.
- A wallet with a corrupt cap is refused until the cap is corrected.
- Strategy closes (sells) for such a wallet are held, because
  `strategy-execute.ts` treats any `SafetyError` as "held, retry later".
- The client shows `spending_cap_exceeded` as "Over your daily limit … try a
  smaller amount", which is misleading for `cap_unavailable` (finding SC-8).

## 3. Evidence

| Check                                            | Result                                                                        |
| ------------------------------------------------ | ----------------------------------------------------------------------------- |
| Unit tests (`spending-cap.test.ts`, run in CI)   | 13 pass (4 existing, 9 new)                                                   |
| Database tests (`spending-cap-db.test.ts`)       | 7 pass on a temporary Postgres; skipped in CI, which has no database          |
| New tests against the original source            | Fail on the vulnerable paths; valid-amount and concurrency tests pass on both |
| Independent review: invalid inputs               | 28 inputs × 6 functions, plus the stored states above: all refused            |
| Independent review: valid inputs, old versus new | 8,000 random operations against Postgres, 0 mismatches, final ledgers equal   |
| Independent review: mutation check               | 15 mutants; gaps T-1 and T-2 found and closed (see below)                     |
| Independent verdict                              | Approve with notes: no defect in the fix; findings below are all pre-existing |

Gaps the reviewer found in the first version of the tests, both closed before
this was opened: the cap-unavailable branch was covered only by the database
suite that CI skips (T-1), and no test covered a sibling wallet with an
invalid spend (T-2). `assertCapHeadroom` is now a pure function with unit
tests that run in CI, and the database suite has a sibling test.

The database test file is local evidence only. As recorded in
`docs/ops/testing/pr-576-review.md` section 10, CI runs no database-backed
tests, so it must be run locally before merging any later change to this file
or to `spending-cap.ts`.

## 4. Concurrency and atomicity of reservations

How a reservation works: `reserveSpending` opens a transaction, takes
`pg_advisory_xact_lock` on a key for the wallet's cap group, then runs the
check and the ledger write, and releases the lock at commit. The check and the
write run on other pool connections, not on the locked transaction.

**Result: simultaneous reservations did not exceed a configured cap in any
test.** Runs: 12 concurrent reservations at four sizes on one wallet; 12 across
two wallets sharing a cap; 40 rounds of 24 mixed amounts; 30 rounds of 24
across siblings; reservations mixed with reversals; three separate processes
started together. In every run the ledger equalled the successes and stayed at
or under the cap.

The findings below are all pre-existing. None was introduced or made worse by
this change, and none is fixed by it.

| ID   | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Severity             | Fix stays in `spending-cap.ts`?                                                                                          |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| SC-1 | **Pool starvation.** Each reservation holds one connection for the lock and needs others for the check and write. With the default pool of 5: four concurrent reservations pass in about 20 ms; five or more stall for the 5 s connect timeout and only four pass. On different wallets, five concurrent pass 1 and eight pass 0. Other database work in that instance stalls too. Fails closed.                                                            | Medium, availability | Partly: run the reads and write on the locked transaction. The custody check (frozen) still takes one more connection    |
| SC-2 | **Fixed, see [guard-spend-atomic-2026-12-23.md](guard-spend-atomic-2026-12-23.md).** **`guardSpend` takes no lock.** Check, issue and record are separate steps. Ten concurrent $400 requests against a $500 cap all passed and recorded $4,000. Used by `routes/market-trade.ts` and `routes/combos-trade.ts` for calldata the user signs with their own wallet; the server holds no key there, so this is a self-protection limit, not a custody control. | Low to medium        | Yes, by reserving, issuing, then reversing on failure. That changes behaviour and its tests                              |
| SC-3 | **Lock key changes when a sibling wallet is created.** The key is the lowest address in the group. A wallet created during an in-flight reservation changes the key, so the next reservation is not serialized: 160 recorded against a shared cap of 100.                                                                                                                                                                                                   | Low                  | Yes, by keying on the owner's user id                                                                                    |
| SC-4 | **A reversal lands on today's row, whatever day the reservation was made.** Reserve 400 on day D; on D+1 reserve 450 and then reverse D's failed 400: D+1 drops to 50 and another 450 is allowed, 900 of real spend against 500. Reached by the Circle finalizer for a failure reported after UTC midnight, and by reverted user-signed buys.                                                                                                               | Medium               | **Fixed 2026-12-23** with the founder's approval to change the frozen finalizer: see `refund-original-day-2026-12-23.md` |
| SC-5 | **Ink without a spend if the lock transaction dies after the write.** The reservation fails, the spend never runs, the ledger keeps the amount. Over-counts only. No path found where a spend runs without ink.                                                                                                                                                                                                                                             | Low                  | Yes, same change as SC-1                                                                                                 |
| SC-6 | **Amounts under half a cent are never counted.** `spent_usd` is `numeric(20,2)`: 300 reservations of 0.004 all pass and record 0.00.                                                                                                                                                                                                                                                                                                                        | Low                  | Yes                                                                                                                      |
| SC-7 | **`recordSpending` has no ceiling of its own.** 50,000.01 is recorded if a caller skips the check. No caller does.                                                                                                                                                                                                                                                                                                                                          | Info                 | Yes                                                                                                                      |
| SC-8 | **Client copy for `cap_unavailable`.** `client/src/features/markets/trade-error-copy.ts` tells the user to try a smaller amount.                                                                                                                                                                                                                                                                                                                            | Low, cosmetic        | No: client change                                                                                                        |
| SC-9 | **User cap is free text.** `user_preferences.daily_cap_usd` is `varchar(16)` parsed with `Number()`: `""` becomes 0, `"0x10"` becomes 16, `"1e9"` clamps to 50,000. No server code writes the column today, so only the default `'500'` exists.                                                                                                                                                                                                             | Low                  | Partly: stricter parsing here; the column type is a migration                                                            |

Also checked and found sound: the UTC day read at check and at record can
differ across midnight, which only inks the later day; `hashtext` collisions
can only add waiting; the finalizer's `usdValue` comes from server-computed
bigints or validated numbers, so no invalid value is reachable there, and if
one occurred the finalizer would now log a failed write instead of storing
`NaN`.

## 5. Other validation gaps, recorded for later remediation

Found while tracing the NaN defect. None is fixed here.

| ID   | Location                                                     | Gap                                                                                                                          | Severity            |
| ---- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| VG-1 | `server/src/lib/agent/policy.ts:306,314` (`hedgePolicyGate`) | Daily budget compared with `>`; `Math.min(ctx.sizeUsd, …)` propagates NaN, so a NaN size or budget is not refused            | High until assessed |
| VG-2 | `server/src/lib/combos/combo-drift.ts:23`                    | A NaN price reports no drift                                                                                                 | Medium              |
| VG-3 | `server/src/lib/paper/paper-core.ts:464`                     | Paper per-trade limit passes NaN. Paper money only                                                                           | Low                 |
| VG-4 | `server/src/lib/custody/custody-policy.ts:94,100`            | Institution spend gate compares with `>`. Frozen path: needs a freeze exception. NaN no longer reaches it from the cap       | Medium              |
| VG-5 | `server/src/lib/agent-chat.ts:2388`                          | Display only                                                                                                                 | Info                |
| VG-6 | `server/src/lib/agent/trade-simulation.ts`                   | Null effective price with a zero-output quote skips the exposure limit (N-1 of the PR #580 review)                           | Low                 |
| VG-7 | `server/src/lib/agent/trade-simulation.ts`                   | Non-bigint balance or unknown direction is not refused; type-violating input only (N-2)                                      | Low                 |
| VG-8 | `server/src/lib/agent/trade-simulation.ts`                   | Fields are read twice, so a getter could return different values (N-3); `spentTodayUsd.toFixed` throws on a non-number (N-4) | Info                |
| VG-9 | `server/src/lib/agent/trade-simulation.ts` (`materialDrift`) | A null price skips the price comparison; a confirmed output of `"0"`, `""` or null skips the output comparison (N-7)         | Low                 |

VG-6 to VG-9 concern the file fixed in PR #580 and were left out of that pull
request's scope.

## Update: P-1 and the user-signed half of SC-4 (D-198)

The reverted-trade release in `/api/markets/fills` is removed, so no user report
returns headroom. That was the only way SC-4 could be reached from user-signed
trades. See `revert-release-removal-2026-12-23.md`.

## Update: SC-4 closed for Circle transactions

Refunds now lower the ledger row the reservation was written to, never today's.
This changed three frozen files, with the founder's approval. See
`refund-original-day-2026-12-23.md`.

## Added by the P-1 review (pre-existing)

| ID    | Severity | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SC-10 | Medium   | **The server could return headroom for an agent spend that went through.** `reservedSpend` reversed on any error except a receipt timeout, so a failed status read after submission counted as a failed trade (basket legs and `fund_job`). Every agent spend, including `agent-send.ts`, reversed when the create call threw, even if Circle had accepted it and only the response was lost. Reproduced with faked Circle responses: four $100 spends left the ledger at $0. This corrects SC-5's statement that no spend runs without ink. No reliable way for a user to trigger it was found. **Fixed 2026-12-23** outside the frozen files: see `agent-spend-outcomes-2026-12-23.md`. |
| SC-11 | Low      | **The user-signed cap is per wallet, not per user.** The routes use the first wallet Privy lists, and only agent wallets are grouped. A user who changes that wallet gets a fresh cap. Reproduced by changing the address at the route; whether Privy settings allow a user to do so was not checked.                                                                                                                                                                                                                                                                                                                                                                                     |
