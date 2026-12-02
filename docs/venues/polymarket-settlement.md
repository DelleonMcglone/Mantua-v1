# Polymarket — settlement rules for NFL contracts (Task 013)

Read 2026-11-21 from Polymarket's documentation (`docs.polymarket.com`:
resolution, market details, discover markets) and from live Gamma market
fields on the week's NFL markets. Where a rule comes from, and whether
Mantua treats it as known, follows the Task 013 field sources:

- a venue API field;
- a sentence of the rules text;
- the owner's confirmation.

## What the rules text says (every game contract)

Each market's `description` reads the same way for every game; only team
names, dates and lines change. Task 012's recognised sentences cover it in
full.

| Rule                              | Moneyline                                             | Spread                                          | Total                         |
| --------------------------------- | ----------------------------------------------------- | ----------------------------------------------- | ----------------------------- |
| Overtime                          | "Overtime is included if played."                     | Same                                            | **Not stated**                |
| Tie                               | Resolves 50-50                                        | A tie is not a win by N, so the other side pays | Settles on the combined score |
| Not started by the deadline       | 50-50; the deadline is the Tuesday after, 11:59 PM ET | Same                                            | Same                          |
| Cancelled                         | 50-50                                                 | Same                                            | Same                          |
| Abandoned with no official result | 50-50, but a result already decided stands            | Same                                            | Same                          |
| Moved to another venue            | **Not stated**                                        | **Not stated**                                  | **Not stated**                |
| Forfeit                           | **Not stated**                                        | **Not stated**                                  | **Not stated**                |
| Score corrected after settlement  | **Not stated**                                        | **Not stated**                                  | **Not stated**                |

A rule marked **not stated** stays unknown in the spec until the owner
confirms an interpretation. The contract is not spec complete until then.

## What the API publishes (Gamma market fields)

| Field                                   | Value on the week's NFL markets                                         | Meaning                                                                 |
| --------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `resolutionSource`                      | `https://www.nfl.com/scores`                                            | The official result source                                              |
| `resolutionMechanism`, `resolvedBy`     | `oracle`, the UMA adapter address                                       | Settled through UMA's optimistic oracle                                 |
| `customLiveness`                        | `900`                                                                   | The challenge window: 15 minutes (the docs' default is 2 hours)         |
| `umaBond`                               | `250`                                                                   | Bond, in USD, to propose or dispute a result                            |
| `fallbackResolutionType`                | `equal_split`                                                           | When no outcome applies, each outcome pays half                         |
| `umaResolutionStatuses`                 | e.g. `["proposed", "resolved"]`                                         | The oracle's history; "disputed" appears there                          |
| `clearBookOnStart`                      | `true`                                                                  | The order book is cleared at game start                                 |
| `secondsDelay`                          | `1`                                                                     | In-play orders are delayed one second                                   |
| `orderPriceMinTickSize`, `orderMinSize` | 0.01 (spreads 0.001), 5                                                 | Trading terms                                                           |
| `feeType`                               | `sports_fees_v3`                                                        | The fee schedule's name; fee maths belongs to the transaction-cost task |
| `closed`, `closedTime`, `outcomePrices` | After settlement: `true`, the time, e.g. `["1","0"]` or `["0.5","0.5"]` | What each token paid, and when                                          |

**Not published by the API:**

- a maximum order size;
- position limits;
- trading hours;
- a settlement deadline.

## What only the documentation says

- **Payout.** Winning tokens redeem for $1.00 each; an equal split pays
  $0.50 each.
- **Settlement timing.**
  - Anyone may propose a result with a bond.
  - An undisputed proposal resolves after the challenge window.
  - A first dispute triggers a second proposal.
  - A second dispute goes to a UMA token-holder vote: 24–48 hours of debate,
    then about 48 hours of voting.
  - A disputed resolution takes 4–6 days in total.
- **Clarifications.** Notes published after trading begins can change how
  a market settles (`GET /market-clarifications?market_id=`).
  - Mantua reads them for every followed market at most every 6 hours.
  - They are part of the raw rules text, so a new one makes a new spec
    version marked for review.

Facts that only the documentation states are not taken as known in a spec.
They need the owner's confirmation, like the silent rules above.

## Owner decisions (D-166, 2026-11-21)

The owner confirmed every rule the text and API leave open:

1. Pays per contract: $1.
2. A move to another venue changes nothing; only the start deadline applies.
3. A forfeit settles on the winner the official result source records.
4. A resolved settlement stands despite later score corrections.
5. Totals: overtime counts.
6. A settlement later than 24 hours after kickoff is late.

These are recorded in `server/src/lib/contract-spec/confirmations.ts`.
