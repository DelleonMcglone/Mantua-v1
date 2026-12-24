# SC-2: atomic cap enforcement for user-signed trades

Authorized by the founder as a separate pull request after #581. Fixes finding
SC-2 of [spending-cap-review-2026-12-23.md](spending-cap-review-2026-12-23.md).
SC-4 and the other findings are not remediated here. No frozen path changed.

## What was wrong

`guardSpend` ran check, then issue, then record. Requests in flight together
all read the same "spent" total, so ten concurrent $400 requests each passed a
$500 cap and each received calldata. Two routes use it:
`POST /api/markets/trade/calldata` and `POST /api/combos/calldata`.

## What it does now

Price, **reserve**, issue, and release only if the issue failed.

- `reserveSpendIntent` is one transaction on one connection: lock every wallet
  that shares the cap, read the group again, read the cap and today's spends,
  compare, write, commit. Calldata is built only after the commit.
- `releaseSpendIntent` gives back exactly the amount and the ledger row that
  were reserved, once. Only the object the reservation returned is accepted;
  a copy, a second call or an invented reservation is refused.
- Any failure (no connection, lock timeout, failed write or commit, invalid
  cap or spend) is a refusal: no calldata.
- Each lock wait is bounded on the server (5 s, below the client's query timeout) so a timed-out request cannot return a connection to the pool with
  a transaction still open.
- `db/client.ts`: a connection dropped while in use is logged instead of being
  an unhandled event that ends the process. The query still fails.

Sells touch no cap, as before.

## Expiry, abandoned trades and UTC rollover

| Case                                          | Behaviour                                                                                                                                |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Calldata issued and never signed              | Headroom stays used until UTC midnight. There is no earlier expiry in the ledger                                                         |
| Same request sent again (double click, retry) | Each request that receives calldata uses headroom. It can over-count, never under-count (amounts under half a cent record as 0.00, SC-6) |
| Server stops between commit and response      | Headroom stays used, no calldata delivered                                                                                               |
| Release after a failed issue itself fails     | Headroom stays used; logged                                                                                                              |
| Request waits for the lock across midnight    | Checked and recorded against the new day                                                                                                 |
| Issue fails after midnight                    | The release credits the day that was recorded, not the new day                                                                           |
| Issued at 23:59, mined after midnight         | Counts on the day it was issued                                                                                                          |

Issued calldata itself expires on-chain: its deadline is 10 minutes, after which
the hook reverts it. Returning headroom after that would need a stored record of
each intent and proof that it was not mined, which needs a migration. Not done
here.

## Remaining limitations

### 1. This is server-side enforcement, not an on-chain limit

The cap decides whether **Mantua's server hands out calldata**. The user holds
the key. They can build the same swap themselves, use another interface, or submit one issued calldata more than once within its 10-minute deadline, and no server check can see or stop
it. For user-signed trades the cap is a guard against mistakes and against
Mantua over-issuing. It is not a custody control and must not be described as
a hard limit on what a wallet can spend. Agent trades differ: the
server submits those, so its cap does bind them, subject to SC-3 and SC-4. A hard limit for user wallets would
have to live on-chain or in the wallet.

### 2. P-1: a reported revert returned headroom (closed 2026-12-23, D-198)

When this change was written, `routes/market-fills.ts` gave headroom back when a
user reported a reverted buy, without checking that Mantua had issued that
calldata. The reviewer obtained $2,000 of calldata on a $500 cap that way.

PR #584 (`087b05d9`) removed the release, so no user report returns headroom on
the market or combo route. A reverted or abandoned trade holds its reservation
until 00:00 UTC. D-198 supersedes C-024. See
`revert-release-removal-2026-12-23.md`.

### 3. Others

- **A user's own wallet and their agent wallets do not share a cap.** Shared
  caps cover one user's agent wallets. The user-signed routes use the first
  linked wallet, so sibling handling there is defence in depth today.
- **Institution caps are checked before the lock.** `lib/custody` is frozen and
  reads through its own connection, so concurrent members can together exceed an
  institution's aggregate cap. Pre-existing, on the agent path too.
- **SC-1, SC-3, SC-5 remain on the agent path** (`reserveSpending`). Under load
  it can still starve the pool, which makes user-signed requests fail closed.
  While a lower-sorting sibling wallet is being created, an agent reservation
  can still miss a user-signed one.
- **SC-4 remains for Circle transactions:** a failure settled after UTC midnight
  credits the new day. User-signed trades can no longer reach it.
- **Error text:** a database failure is shown as `QUOTE_FAILED`, as before.
- A valid request can be refused while a concurrent one, which later fails to
  build, holds the headroom.

## Evidence

| Check                                                           | Result                                                                                                             |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `guard-spend-db.test.ts`, both real routes, pool size 5         | 18 pass, three runs in a row                                                                                       |
| Ten concurrent $400 on $500                                     | Exactly one, on each route; the reviewer repeated it 80 times on `guardSpend` directly                             |
| Two siblings, $400 each on a shared $500                        | Exactly one, 25 rounds                                                                                             |
| Reviewer: five processes at once ($120 each)                    | Cap never exceeded                                                                                                 |
| Reviewer: mixed amounts, failed builds, agent path, one process | Cap never exceeded                                                                                                 |
| Reviewer: old versus new, 2,400 sequential operations           | Same results, messages and ledger, except $0.01 extra ink when a half-cent amount fails to build                   |
| Mutation, caught by the database tests                          | Lock, group locking, group re-read, lock timeout, release date, hard ceiling, connection error listener            |
| Mutation, caught in CI                                          | Lock, group locking, lock timeout, isolation level, lock order, institution check                                  |
| Mutation, caught by no test                                     | Release floor at zero; refusal when the group keeps changing                                                       |
| Independent verdict                                             | Approve with notes, twice: the second pass covered the fixes for R-1 (process crash) and R-2 (poisoned connection) |

**CI has no database**, so `guard-spend-db.test.ts` is skipped there. CI runs
the ordering, single-winner and source checks only. Run the database file
locally before merging any later change to `spending-cap.ts`, either route or
`db/client.ts`.
