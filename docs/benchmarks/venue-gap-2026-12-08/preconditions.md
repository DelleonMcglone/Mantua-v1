# Venue-gap test: preconditions, as they stand

This file records the status of section 3 of `pre-registration.md`. It
changes nothing in the plan; the plan's own text stays as drafted.

| #   | Precondition                                                         | Status                               | Date       | Evidence                                                                                                                                                                                                                                                                                                                                                                                           |
| --- | -------------------------------------------------------------------- | ------------------------------------ | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Kalshi's written authorization for storage and internal benchmarking | **Not met**                          | —          | No authorization on record. Asking is the owner's action.                                                                                                                                                                                                                                                                                                                                          |
| 2   | Kalshi's fee rates read first-hand                                   | **Met**                              | 2026-12-07 | Owner asked for the confirmation; the agent read Kalshi's own fee schedule page (below). `docs/venues/fee-schedules/kalshi.json` version 1 is now `reviewed`.                                                                                                                                                                                                                                      |
| 3   | Continuous recording of both venues                                  | **Polymarket recording; Kalshi off** | 2026-12-08 | Built in PR #329 (merged 2026-12-08) on the owner's sign-off of 2026-12-07, before this plan was signed: section 3 put the build after the signature, and the owner chose to build first. `VENUE_GAP_RECORDING=1` since 2026-12-08 (owner). Not met until the Kalshi side records, which needs precondition 1 (`docs/venues/kalshi-authorization.json`) and the owner's `KALSHI_RECORDING` switch. |
| 4   | The owner's signature (the merge of `pre-registration.md`)           | **Met**                              | 2026-12-08 | Owner: "merge PR 328". The merge of PR #328 is the signature; from it, sections 4 to 9 of the plan are fixed.                                                                                                                                                                                                                                                                                      |

The start date is still unset: it is the first kickoff after all four hold.
Preconditions 1 and 3 (its Kalshi side) are open.

## Precondition 2: what was read

On 2026-12-07 the fee schedule PDF
(`https://kalshi.com/docs/kalshi-fee-schedule.pdf`) still refused automated
reads (HTTP 429) and downloaded as a file in a browser. Kalshi's fee
schedule page, `https://kalshi.com/fee-schedule`, displayed in a browser
and said:

- Standard fees, "Most markets": fee multiplier 1; for 100 contracts,
  taker fees $0.07 – $1.75.
- Non-standard fees, `KXNFLGAME` "NFL Game": additional fees "maker fees";
  fee multiplier 1; for 100 contracts, taker fees $0.07 – $1.75 and maker
  fees $0.02 – $0.44.
- "No upcoming fee changes scheduled."

The check: for 100 contracts,

- 0.07 × 100 × P × (1 − P), rounded up to the cent, is $0.07 at P = 0.01
  and $1.75 at P = 0.50;
- 0.0175 × 100 × P × (1 − P), rounded up, is $0.02 at P = 0.01 and $0.44
  at P = 0.50 (0.4375 rounded up).

Both ranges match the page exactly. The stored rates (7% taker, 1.75%
maker, rounded up) are therefore confirmed. The settlement and funding
fees listed only in the PDF remain unread; the test's rule uses taker fees
only (section 5), so they do not affect it.
