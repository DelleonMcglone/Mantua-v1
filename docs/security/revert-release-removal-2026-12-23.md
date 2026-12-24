# P-1: the reverted-trade spending release is removed

**Date:** 2026-12-23
**Decision:** D-198, which supersedes C-024
**Scope:** `server/src/routes/market-fills.ts` and its tests. No migration, no
frozen path, no change to the Circle finalizer.

## The finding

When the server issues calldata for a user-signed buy, it reserves the amount
against the wallet's daily cap. C-024 let the user get that reservation back by
reporting to `POST /api/markets/fills` that the trade had reverted.

The route checked that the transaction went to our router, came from the
caller's wallet and really reverted. It read the amount from the transaction and
counted each hash once. It did not check that Mantua had issued the calldata.
A user could build their own swap, make it revert, report it, and be issued more
calldata. The SC-2 reviewer obtained $2,000 of calldata on a $500 cap this way.

## Why removal, not verification

Recording issued calldata and matching the report against it does not close the
hole. Calldata stays valid for 10 minutes. A user can make a genuine trade
revert, collect a fully verified release, then submit the same calldata again.

Nothing in the app depended on the release. The trade ticket and the
pending-trades loop never report a reverted trade, and no client code reads
`intentReleased`.

## The rule now

| What happened to the user-signed trade | Reservation                         |
| -------------------------------------- | ----------------------------------- |
| Succeeded                              | Stands until 00:00 UTC              |
| Reverted on-chain                      | Stands until 00:00 UTC              |
| Never signed, or dropped               | Stands until 00:00 UTC              |
| Server failed to build the calldata    | Not charged: nothing was handed out |

A reservation belongs to the UTC day it was made on. The next day starts with
the full cap, and reporting yesterday's revert changes neither day.

## What stays the same

- Successful trades are verified, recorded once and shown in activity as before.
- `GET /api/markets/trade/status` still reports a reverted trade as `failed`,
  which is what the app reads.
- Reporting a reverted trade still returns 422 `TX_FAILED`.

What a direct API caller will notice: `intentReleased` is gone from that
response, and the report no longer writes a "failed" activity entry. The old
entry had a side effect: a trade first reported as reverted and later confirmed
(a chain reorganisation or an inconsistent node, so rare) never got its completed
activity entry. It does now.

The decoder `decodeRevertedBuyAmountIn` had one consumer, the release, so it
and its tests are removed.

## Other places that return headroom

Every caller of the two release functions, `reverseSpending` and
`releaseSpendIntent`, and every other write to `daily_wallet_spend`, was checked.

| Path                                             | Who decides that the spend failed                                      | User-reportable? |
| ------------------------------------------------ | ---------------------------------------------------------------------- | ---------------- |
| `guardSpend` (market and combo calldata)         | The server: building the calldata failed, so nothing was handed out    | No               |
| `lib/agent-send.ts`                              | The server: the Circle create call failed, for any reason (see SC-10)  | No               |
| `reservedSpend` (agent trades, combos, commerce) | The server: the spend threw anything but a receipt timeout (see SC-10) | No               |
| `lib/circle/finalize.ts` (frozen)                | Circle, through its signed webhook                                     | No               |
| `/api/combos/fills`                              | Never returns headroom                                                 | No               |

No route or service returns headroom on a user's report. Two CI tests list the
files that may name a release function or the ledger table, and fail when a new
one appears. They match names, so an alias exported from `spending-cap.ts` would
pass; only the local database test would catch that.

The review found two related, pre-existing weaknesses that are not equivalent to
P-1. They are recorded as SC-10 and SC-11 in
`spending-cap-review-2026-12-23.md` and are not changed here. SC-10 was fixed
afterwards: see `agent-spend-outcomes-2026-12-23.md`.

## Remaining limitations

- **The cap is server-side, not on-chain.** It controls what Mantua issues. A
  user holds their own key and can trade directly, or submit one issued calldata
  more than once within its 10 minutes. It must not be described as a hard limit
  on what a wallet can spend.
- **SC-4 stays open for Circle transactions.** A failure settled after UTC
  midnight still credits the new day, whether the finalizer, `agent-send.ts` or
  `reservedSpend` reverses it.
- **A genuine revert costs headroom until 00:00 UTC.** This is deliberate.
- **CI has no database**, so `market-fills-revert-db.test.ts` is skipped there.
  Run it locally before changing the fills route or the ledger.

## Evidence

Final run on `0b96298d`, which contains this change, SC-2 (PR #582, merged as
`31956fc4`) and PR #583. The only later commit corrects this document.

| Check                               | Result on `0b96298d`               | Earlier: this change without SC-2 (`03203bf6`) |
| ----------------------------------- | ---------------------------------- | ---------------------------------------------- |
| Full server suite                   | 4,969 tests, 0 failures, 4 skipped | 4,930 tests, 0 failures, 4 skipped             |
| Database test files, fresh Postgres | 126 of 126                         | 108 of 108                                     |
| Root lint and typecheck             | Pass                               | Pass                                           |
| Database recovery drill             | Pass                               | Not run                                        |

- With the original route restored, all five tests in
  `market-fills-revert-db.test.ts` fail, and so does the CI revert test.
- On the original route, the exploit test issues $2,000 on a $500 cap. It now
  issues $400.
- Merging SC-2 conflicted only in the fake ledger of
  `market-trade-cap-e2e.test.ts`. The resolution keeps SC-2's `check` and drops
  `release`. No product code conflicted.
- Independent review: approve with notes, again after the SC-2 merge. Its
  corrections are included; SC-10
  and SC-11 are recorded, not fixed.
- Merged as `087b05d9` (PR #584). The P-1 section of
  `guard-spend-atomic-2026-12-23.md` is marked closed.
