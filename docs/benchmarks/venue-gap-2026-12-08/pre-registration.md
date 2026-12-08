# Venue-gap test: pre-registration

**Plan id:** `venue-gap-2026-12-08`. Drafted on 2026-12-08, **before any
code for this test exists and before any stored price was read for it**.
The commit that adds this file contains nothing else. The script that runs
the test will print this file's SHA-256 in every result, so a result can
be matched to the plan it ran under.

**Status: draft, not signed.** The owner signs this plan by merging it to
`main`. From that merge, nothing in sections 4 to 9 may change. A change is
a new pre-registration with a new plan id, and it counts only games that
kick off after its own merge.

## 1. The question

When the same NFL game can be bought on two venues, and buying one team on
one venue and the other team on the other costs less than the $1 the pair
pays out, after every fee and the cost of filling both legs, does that
happen often enough, for long enough and at enough size to be worth
anything, and does the pair actually settle for $1?

This is not a forecast. Every forecast Mantua has tested ties or loses to
the closing line (D-153, D-155, D-156, D-160, Task 005, the Task 007 vault),
and the one-venue price-gap test was stopped with no verdict (D-180). A
pair of opposite sides on two venues does not depend on who wins: in every
normal outcome exactly one leg pays $1. What it depends on is whether the
gap exists, whether both legs can be filled before it closes, and whether
the two venues settle the same game the same way.

## 2. What was looked at before this plan

- **Read:** the stopped plan `price-gap-2026-11-29` and its published
  result (`docs/benchmarks/price-gap-2026-11-29/`); D-164, D-167 and D-180;
  `docs/venues/kalshi.md`, `docs/venues/polymarket-settlement.md` and both
  fee schedules in `docs/venues/fee-schedules/`; the aggregator's code
  (`server/src/lib/aggregator/`).
- **Seen in passing, before this plan:** the live aggregator answer for one
  game on 2026-12-07 and 2026-12-08 (Chicago at Miami: Polymarket 92/93
  cents, Kalshi 92/93 cents for the Bears, no gap). That game kicks off
  before any game this test can count (section 4).
- **Not read:** any stored book, any settlement, any production table for
  this purpose. No stored Kalshi data exists: Mantua does not store Kalshi
  prices (D-164).

## 3. Preconditions (nothing runs until all hold)

1. **Kalshi's written authorization.** Kalshi's Developer Agreement limits
   API use to a member's own trading and bars storing, caching and
   benchmarking. D-164 excludes Kalshi until Kalshi grants written
   authorization for storage and internal benchmarking. This test needs
   both. Asking is the owner's action; the agent sends nothing.
2. **Kalshi's fee rates read first-hand.** The stored Kalshi schedule is
   marked unverified (PR #325): its 7% and 1.75% rates came from a search
   extract. No result is read while the schedule in force is unverified.
3. **Continuous recording of both venues.** Every NFL game window, pregame
   from kickoff − 48 h to kickoff, for both venues, with books stored and
   every top-of-book change received. Today's venue feed (Task 012) records
   Polymarket only, in four scheduled windows a week, and in November two
   Sunday runs started more than five hours late (D-180). The recorder for
   this test is built after this plan is signed and is not part of it.
4. **The owner's signature** (the merge of this file).

**Start date** is the first kickoff after the last of these holds. The
result states it.

## 4. The sample

- **Venues:** Polymarket (international) and Kalshi. No other venue; not
  Mantua's own pools (too few and too thin to pair).
- **Contracts:** full-game winner contracts only. Polymarket's game market
  (two outcome tokens) and Kalshi's `KXNFLGAME` pair (one market per team),
  mapped to one canonical game. Spread, total and prop markets are out.
- **Games:** every NFL game, regular season and playoffs, that kicks off
  on or after the start date and is mapped on both venues. A game mapped on
  one venue only is counted and left out.
- **When:** pregame only, from kickoff − 48 h to kickoff. In-play prices
  are recorded but used only in section 7's descriptive lines: in-play
  books move faster than any stored timestamp can be trusted for two legs.
- **Fresh:** a book counts at an instant only if it was received at most
  **60 seconds** earlier and the venue's feed for it shows no gap.

## 5. The rule

At every instant where both venues have a fresh book for a game, each of
the two pairings is evaluated:

- buy team A on Polymarket and team B on Kalshi, or
- buy team B on Polymarket and team A on Kalshi.

For a pairing at size **q = 10 contracts each leg**:

    cost = fill(A, venue X, q) + fill(B, venue Y, q)
         + taker fee(A, X, q) + taker fee(B, Y, q)          (per pair, in dollars ÷ q)
    lock = 1 − cost

`fill` is the average price of walking q contracts up the stored asks.
Fees are those of the stored, verified schedules in force at that instant
(Task 016's `estimate_costs`, held to settlement). Nothing else is
subtracted; spread and impact are inside the fill price.

**An opportunity opens** when a pairing's lock is at least the threshold.

- **Primary threshold: 1 cent per pair.**
- **Secondary thresholds: 0 and 2 cents.** Reported beside the primary
  one; they produce no verdict.
- **Episodes.** Consecutive instants at which the same pairing for the same
  game stays at or above the threshold are one episode, counted once, at
  its first instant.

## 6. Filling the pair

Two legs are never filled at the same instant. The test assumes:

- **First leg:** the venue whose leg is cheaper to fill, at the episode's
  first instant, by the book walk above.
- **Second leg:** placed **L = 5 seconds** later, against the other venue's
  book at that time (the last book and top-of-book change received by
  then). It fills only if all q contracts fill at a total that still
  leaves the pair's lock at or above zero.
- **A missed second leg** is an unwind: the first leg is sold at its
  venue's best bid at that time, paying the fee again. Its loss counts.
- **Robustness lines** (no verdict): L = 1 s and L = 15 s.
- **Capacity:** the largest q at which the episode's first-instant lock
  stays at or above zero on both books, reported per episode and summed by
  week. The test claims nothing about any size above 10 contracts.

No resting orders, no price improvement, no partial pairs: a pair is both
legs of q, or an unwind.

## 7. What is measured

Per formed pair, at settlement:

- **Paid:** what the two venues actually paid for the two legs, from their
  recorded settlements. In every normal outcome this is $1, ties included:
  both venues settle a tie at 50 cents a side. It is not $1 when the two
  venues' rules diverge: a game postponed more than 48 hours (Kalshi: a
  fair price; Polymarket: 50-50 after its deadline) or abandoned (Kalshi:
  the last fair price before 55 minutes of play; Polymarket: 50-50). Every
  pair that paid less than $1 is listed with the reason.
- **Net:** paid − cost, per pair; for an unwind, its loss.

**Primary measure:** total net ÷ total dollars staked, over formed pairs and
unwinds together, with a **95% interval** by percentile bootstrap that
resamples games (shared `bootstrapMeanCi`, seed 20261208, 2,000
resamples).

**Reported with it (no verdict):** episodes opened; pairs formed and
unwinds; median and longest episode length; summed capacity per week, in
dollars of lock; the same at the secondary thresholds and the robustness
delays; in-play episodes, labelled descriptive.

## 8. Readings and verdicts

There are exactly two readings:

- **First reading:** after **8 complete NFL weeks** on or after the start
  date (a playoff round counts as a week).
- **Final reading:** if the first gives no verdict, after **16**, or at the
  end of the season's playoffs if that comes first. If the season ends
  before the first reading, the test resumes with the next season's first
  week; it is not read early.

At a reading, at the primary threshold and L = 5 s:

- **Arbitrage shown** only if all hold:
  1. at least **30 formed pairs**, from at least **6 different weeks**;
  2. the primary measure's 95% interval lies wholly above zero.
- **A loss:** the interval lies wholly below zero. The rule is rejected and
  the test ends.
- **Otherwise:** the first reading says "not shown yet"; the final reading
  says **"no arbitrage shown"** and the test ends. Fewer than 30 formed
  pairs at the final reading is "no arbitrage shown".

**Why 30 pairs is enough here when the price-gap test needed 100 to 300.**
A formed pair pays about $1 whatever the score, so its net barely varies;
the noise is in unwinds and in rare settlement mismatches, not in who won.
What this test can fail to see is a gap that exists but closes inside 5
seconds: an automated system faster than that might find pairs this test
counts as unwinds. That limit is stated now so it is not used later to
soften the rule.

**What a verdict does not do.** "Arbitrage shown" says the gaps existed
and settled. It does not say they are worth building for: the summed
capacity says how many dollars a week were available, and the owner judges
that. It approves nothing. D-163 stands (no approved signal), D-167 stands
(no venue account integration), and Kalshi's terms limit API use to a
member's own trading: placing any order on either venue is a separate
decision, the owner's alone.

## 9. What will not be done

- No threshold, size, delay, freshness limit, window or reading is changed
  after the start date.
- No subgroup (favourites, prime time, a price band, a venue direction) is
  searched for a positive result. Any breakdown shown is labelled
  descriptive.
- No Kalshi data is stored or read for this test before precondition 1
  holds. No result is read before precondition 2 holds.
- No outcome is read outside the script, and production is read only
  through a read-only workflow (`default_transaction_read_only=on`), as
  `gate-audit` and `price-gap` do.
- No order is placed on any venue.

## 10. How it runs

`npm run edge:venue-gap -w @mantua/server -- out=<dir>`, read-only, through
a dispatch-only workflow. It writes `venue-gap.json` and `venue-gap.md`:
the start date and how each precondition was met; coverage (games, mapped
on both venues, with fresh books on both, instants evaluated); then the
episodes, pairs, unwinds, settlements below $1, the measures, the interval,
and one line: "interim", "not shown yet", or the verdict. Each reading is
committed beside this file.
