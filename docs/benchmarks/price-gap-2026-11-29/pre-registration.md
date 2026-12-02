# Price-gap test: pre-registration

**Plan id:** `price-gap-2026-11-29`. Written and committed on 2026-11-29,
**before any code that reads an outcome for this test existed and before
any outcome-linked number was read**. The commit that adds this file
contains nothing else. The script that runs the test prints this file's
SHA-256 in every result, so a result can be matched to the plan it ran
under.

Nothing in sections 3 to 8 may change after the first result is read. A
change is a new pre-registration with a new plan id, and it may only
count games that kick off after its own commit.

## 1. The question

When a Polymarket NFL game contract can be bought for less than the
sportsbook consensus says it is worth, by more than the full cost of
trading it, would buying it have made money, reproducibly?

Every forecast Mantua has tested loses to or ties the closing line (D-153,
D-155, D-156, D-160, the Task 007 vault), and since D-178 the probability
Mantua shows is the consensus itself. This test is not about a forecast.
It asks whether one venue's price sits away from the consensus often
enough, and far enough, to pay for the trade.

## 2. What was looked at before this plan

No outcome was read. Specifically:

- **The code** of Tasks 012 to 017 and the D-153 harness, to state the
  rule in terms of functions that already exist.
- **The run history of the `venue-data` workflow** (start and end times of
  each feed run since the feed began on 2026-11-21). It says when books
  could have been stored. It says nothing about prices or results.
- **Not read:** any stored book, price, consensus row, settlement, the
  `ev-backtest` report or any artifact of a production report. The
  `ev-backtest` workflow has never run in production.

From the feed's run times alone, the stored sample is expected to be very
small. A book counts only if the feed's heartbeat is within 120 seconds of
the decision time (Task 012's staleness rule), and the feed ran only in
these windows (UTC):

| Feed window                        | Decision times it can cover                                        |
| ---------------------------------- | ------------------------------------------------------------------ |
| Sat 11-21 20:49 to Sun 11-22 07:52 | kickoff − 24 h for the late Sunday games and Sunday night          |
| Sun 11-22 21:55 to Mon 11-23 03:27 | kickoff − 1 h for Sunday night; kickoff − 24 h for Monday night    |
| Tue 11-24 07:03 to 12:34           | none (Monday night had already been played)                        |
| Thu 11-26 16:30 to Fri 11-27 05:05 | kickoff − 1 h for the second and third Thanksgiving games          |
| Sun 11-29 22:46 onward             | kickoff − 1 h for Sunday night (not settled when this was written) |

On both Sundays the scheduled 16:30 run was dropped or started more than
five hours late, so the early and late afternoon games have no book at kickoff −
1 h. My estimate before the run: **about three settled games at kickoff −
1 h and at most about five at kickoff − 24 h.** That estimate is from run
times, not from a count of stored books. The exact counts could not be
taken without reading production, so the test's own read-only report
counts them (section 9) and the result states them.

## 3. The sample

- **Venue and contracts.** Polymarket (international), the only venue
  approved by D-164. Full-game winner (moneyline) contracts that are
  mapped to a canonical game and have a complete spec in force at the
  decision time (Task 013). Spread and total contracts are out: Task 013
  refuses to price them.
- **Games.** Every game with at least one such contract whose settlement
  Mantua has recorded (`contract_settlements`). Regular season and
  playoffs. A game without a recorded settlement is counted as "not
  settled yet" and left out.
- **Decision times.** Exactly two, each its own test:
  **kickoff − 24 h** and **kickoff − 1 h**, where kickoff is
  `canonical_games.kickoff_at`. The decision time is an instant, not a
  window.
- **What may be known at a decision time (no look-ahead).**
  - The book: the last book stored at or before the decision time, by
    Mantua's receive time, and fresh by Task 012's rule.
  - The consensus: `getConsensus(game, decision time)`, the last row at
    or before the decision time and before kickoff (median of
    proportional no-vig probabilities, The Odds API).
  - **Consensus age.** The consensus row must be at most **90 minutes**
    older than the decision time. A game whose consensus is older is left
    out and counted. The reason: an old consensus against a fresh book
    shows a gap that is only the book knowing later news.
- **Eligible game.** A game is eligible at a decision time when at least
  one of its two sides can be evaluated there: `expected_value` returns
  an evaluable result (spec, open market, fresh two-sided book,
  consensus, a fill, a cost estimate) and the consensus age passes.

## 4. The rule

For each eligible game at a decision time, each side (the home team's
token and the away team's token) is evaluated by

    expected_value(contract, "yes", 10 contracts, decision time, Task 016 cost model)

and nothing else. From that one result:

- **Payout probability** is Task 013's `payoutProbability` of the
  consensus under the contract's own rules (the tie rule included).
- **Executable ask** is the average fill price of Task 012's book walk of
  10 contracts up the stored asks.
- **Costs** are Task 016's `estimate_costs` for a taker order held to
  settlement.
- **Net edge per contract** is Task 016's net EV per contract:
  payout probability − average fill − (fees + delay + other) per
  contract. Spread and impact are inside the fill price and are not
  subtracted twice.

**Trade a side when its net edge per contract is at least the threshold.**
"The side the consensus favours" means the side the consensus values
above the venue's price, whether or not it is the favourite to win.

- **Primary threshold: 0.01** (one cent per contract after every cost).
- **Secondary thresholds: 0.00 and 0.02.** They are reported beside the
  primary one and never produce a verdict.
- **One trade per game per decision time.** If both sides pass, the side
  with the larger net edge is taken; if they are equal, the home side.
- **Size.** 10 contracts, fixed. It is Task 014's backtest size.

## 5. The fill assumption

- The fill is the book walk of 10 contracts from the best ask of the
  stored book. At this size that is the top of the book unless the best
  level holds fewer than 10 contracts, in which case the walk's average
  price is paid.
- A trade counts only if all 10 contracts fill and Task 017's usable
  depth (displayed ask depth less the measured fragile share; unmeasured
  depth at half) is at least 10 contracts.
- **Capacity** is Task 017's central EV capacity (the largest size at
  which net EV per contract stays above zero), reported per trade and
  summed. The test claims nothing about any size above 10 contracts; the
  capacity figures say how much room the rule would have had, not what
  it would have earned there.
- No resting order is assumed, no price improvement, no partial exit.
  Every position is held to settlement.
- **Reported, not a condition:** the number of trades where a
  top-of-book change received after the stored book shows a different
  best ask (books are stored at most every five minutes, top-of-book
  changes always). The primary measure is also shown without those
  trades, as a robustness line that produces no verdict.

## 6. The outcome measures

Per trade, per contract, exactly as Task 014's backtest defines them:

- **Charged** = Task 016's fees + other per contract. The delay component
  is a forecast used to decide, not money charged, so it is in the rule
  and not in the result.
- **Stake** = average fill + charged.
- **Profit** = the venue's recorded settlement payout − stake.

**Primary measure: net profit per dollar staked**, the mean over trades
of profit ÷ stake. Every trade therefore carries the same dollars. Its
**95% interval** is the percentile bootstrap that resamples games, from
the shared `bootstrapMeanCi` (seed 20261129, 2,000 resamples). There is
at most one trade per game at a decision time, so a trade is a game.

**Secondary measures** (reported with the same bootstrap; none produces a
verdict):

- **Closing-line value** per contract: the closing consensus's payout
  probability (last consensus row before kickoff, through Task 013) −
  stake. Read beside the mean net edge at entry, because this measure is
  positive by construction whenever the consensus does not move: what it
  shows is how much of the entry gap the consensus still agrees with at
  the close.
- **Venue close:** the mid of the last fresh stored book at kickoff,
  minus the average fill, where such a book exists. It shows whether the
  venue's price moved toward the consensus.
- Total profit ÷ total stake at 10 contracts a trade; the share of trades
  that paid; mean net edge at entry; summed capacity.

## 7. Minimum sample, readings and verdicts

Let n be the number of trades at the primary threshold at a decision
time.

- **Below 100 trades at either decision time: "interim, no verdict."**
  The counts and intervals are reported and labelled interim. Nothing is
  concluded from them, in either direction.
- **First reading:** the first run in which both decision times have at
  least 100 trades.
- **Final reading:** if the first reading gives neither verdict below,
  the first run in which both have at least 300 trades. There are no
  other readings, so the result is looked at for a verdict at most twice.

At a reading:

- **An edge** is the primary measure's 95% interval lying wholly above
  zero at **both** decision times.
- **A loss** is that interval lying wholly below zero at either decision
  time. The rule is rejected and the test ends.
- Otherwise the first reading says "not shown yet" and the test
  continues; the final reading says **"no reproducible edge shown"** and
  the test ends.

**Why 100, and what this test cannot see.** A contract near 50 cents
returns about +1 or −1 per dollar, so the standard deviation of the
primary measure is about 1 per trade. With 100 trades the interval is
about ±0.20 per dollar wide on each side, and with 300 about ±0.11. So
this test can confirm only a large edge (a mean return above roughly 11
to 20 cents per dollar). A real edge of two or three cents per dollar
would read "no reproducible edge shown" here, and proving one that small
from profit alone needs thousands of trades. That limit is stated now so
that it is not discovered later and used to soften the rule. The
closing-line measure is far less noisy and will say sooner whether the
gaps are real or stale, but by this plan it cannot make a verdict.

**What a verdict would and would not do.** An "edge" verdict approves
nothing. D-163 stands (no approved signal), no order is placed, and the
owner signs any verdict and any next step.

## 8. What will not be done

- No threshold, size, decision time, age limit or filter is changed
  after a result is read.
- No subgroup (favourites, underdogs, prime-time games, a price band) is
  searched for a positive result. If any breakdown is shown it is
  labelled descriptive.
- No outcome is read outside the script, and no production data is read
  except through a read-only workflow.
- No price series, vault season or venue other than Polymarket
  (international) is used.

## 9. How it runs

`npm run edge:price-gap -w @mantua/server -- out=<dir>` reads only, and in
production runs through a workflow whose connection is forced read-only
(`default_transaction_read_only=on`), as `gate-audit` and `ev-backtest`
do. It writes `price-gap.json` and `price-gap.md`: the coverage counts
(mapped games, settled, with a stored book, with a fresh book, with a
consensus, with a consensus within 90 minutes, eligible, and the reasons
a side could not be evaluated), then the trades, the measures, the
intervals and one line that says "interim, no verdict" or the verdict.
The first result is committed beside this file.
