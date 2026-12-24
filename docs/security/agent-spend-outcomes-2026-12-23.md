# SC-10: agent reservations are kept when the outcome is unknown

**Date:** 2026-12-23
**Scope:** `lib/spending-cap.ts` (`reservedSpend`), `lib/spend-progress.ts`,
`lib/agent-send.ts` and the five agent spending paths. No migration and no frozen
path. The Circle finalizer is unchanged.

## The finding

Agent spends reserve the daily cap first and hand the reservation back if the
spend fails. The old code did so even when the outcome was unknown:

- **Basket legs and job escrow:** any error except a receipt timeout counted as a
  failure, including a dropped connection or a 429 while checking a submitted
  transaction.
- **Chat trades, combos and scheduled hedges:** protected once their pending row
  was stored, but not if Circle's reply to the create call was lost or storing
  the row failed.
- **Transfers:** any error on the create call, including a lost reply.

The P-1 review ran four $100 basket-style spends this way and the ledger showed
$0, although each could still confirm.

## The rule now

The code that sends the spending transaction reports how far it got.

| What happened                                                                              | Reservation                              |
| ------------------------------------------------------------------------------------------ | ---------------------------------------- |
| Failed before the spending transaction was sent (quote, balance, approval)                 | Returned                                 |
| Circle refused to create it: HTTP 400, 401, 403, 404, 422 or 429 on the create call        | Returned                                 |
| Our own checks stopped it: contract not allowed, no gas sponsorship, no Circle credentials | Returned                                 |
| Circle reported FAILED, CANCELLED or DENIED                                                | Returned                                 |
| Pending execution stored                                                                   | Left to the webhook finalizer, as before |
| Anything else: dropped connection, 408, 409, 5xx, a failed status read, a receipt timeout  | Kept until 00:00 UTC                     |

A 4xx counts only on the create call. The same status while polling says nothing
about a transaction that already exists. Circle's "use a new idempotency key"
codes (156020 and 177607) are also kept, although they arrive as 403 and 400. We
send a new key each time, so only a replayed request could cause one.

The approval step is not a spend, so an approval whose outcome is unknown still
returns the reservation: the spending transaction was never sent.

## Remaining limitations

- **A spend that really failed can hold headroom until 00:00 UTC** when the
  failure could not be confirmed. This includes a Circle outage before anything
  is sent, such as a failed fetch of Circle's public key, so repeated attempts
  can use up a user's cap for the day with nothing spent. This is deliberate and
  matches D-198.
- **Basket legs, job escrow and lost create replies have no pending record**, so
  nothing settles an unknown outcome before the reset. A warning is logged.
- **The finalizer may never settle a stored trade** (existing behaviour). If
  Circle's final webhook arrives before the row is stored, or the finalizer's own
  write fails, the reservation of a failed trade is held until the reset.
- **A payment can still be sent twice** (existing behaviour, open). When the
  create reply is lost, the user may be told the spend failed. A custody
  withdrawal is marked `failed`, and the duplicate-trade check has no pending row
  to find. The cap now counts both payments but does not prevent the second.
  `lib/custody` is frozen, so this needs its own authorization.
- **SC-4 was open here:** a reservation returned after UTC midnight credited the
  new day. Fixed afterwards: see `refund-original-day-2026-12-23.md`.
- **CI has no database**, so `reserved-spend-db.test.ts` is skipped there.

## Evidence

- `spend-progress.test.ts` (runs in CI) drives the real trade, combo and escrow
  code with a fake Circle client.
- `reserved-spend-db.test.ts` runs the real reservation, trade, transfer and
  finalizer code against a real Postgres. Only Circle and the quote are fake.
- Six deliberate breakages of the rule each fail both files or their CI
  counterpart in `security-audit.test.ts`. Removing the hand-over to the finalizer
  from either ledgered trade path also fails in both.
- The error shapes were measured by driving Circle's SDK 10.8.1 against a local
  fake server: HTTP errors carry a numeric `status`, dropped connections do not.
- An independent review approved the change with notes, which are applied here.
