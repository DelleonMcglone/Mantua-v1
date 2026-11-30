# Price-gap test: first result (interim, no verdict)

**Run:** read-only workflow `price-gap`, run 46326763277, 2026-11-30
00:09 UTC, on commit `7a1b142` of this branch. **Plan:**
`pre-registration.md`, SHA-256
`18294659156240e78ff408a38470f7370b5a131d5faf68f1def6dcd6ce39f761`,
committed alone in `b15f3ca` before any code for this test existed. The
generated files are beside this one, unedited: `price-gap.md` and
`price-gap.json` (counts and aggregates). The per-side detail with venue
prices is the run's artifact (`price-gap-detail.json`, kept 90 days,
operator-only under D-139 condition 2) and is not committed.

## Status: stopped by the owner (D-180, 2026-11-29)

The owner read this result and chose to stop the test. It ends at the
interim result below, **with no verdict**. Stopping is not a finding:
five evaluated game-and-time pairs say nothing about whether a price
edge exists. No more data is collected for this plan, no reading will be
taken, and the workflow no longer runs on its own. A later test of the
same question is a new pre-registration with a new plan id.

## The one line

**Interim, no verdict.** The plan needs 100 trades at each decision time
before anything is read. There are **0 trades at the primary threshold at
both decision times.** Nothing is concluded, in either direction.

## Counts

Games with a mapped Polymarket winner contract that had kicked off: 25.
Settled: 22 (eleven in week 11, eleven in week 12). Not settled yet: 3.

| Decision time  | Settled games | Any stored book | Fresh book | Consensus within 90 min | Eligible | Trades at 0.01 (primary) | at 0.00 | at 0.02 |
| -------------- | ------------- | --------------- | ---------- | ----------------------- | -------- | ------------------------ | ------- | ------- |
| kickoff − 24 h | 22            | 16              | 6          | 6                       | 2        | 0                        | 0       | 0       |
| kickoff − 1 h  | 22            | 22              | 4          | 13                      | 3        | 0                        | 1       | 0       |

No game was eligible at both decision times. The pre-registration
estimated "about three" games at kickoff − 1 h and "at most about five"
at kickoff − 24 h from the feed's run times; the count is 3 and 2.

The single trade at the 0.00 threshold is one game. Its numbers are in
`price-gap.md` because the plan says to report them; one game says
nothing about the rule, and the secondary thresholds never give a verdict.

## Why so few games could be evaluated

Counted per side (two sides a game), from the run:

- **The feed was not running at the decision time.** 36 of 44 sides at
  kickoff − 1 h and 20 of 44 at kickoff − 24 h had a stored book that was
  not fresh (no feed heartbeat within 120 seconds). At kickoff − 1 h that
  is 18 of the 22 games. The scheduled Sunday 16:30 UTC feed run started
  more than five hours late, or not at all, on both Sundays.
- **No book had been stored yet.** 12 sides (6 games) at kickoff − 24 h.
- **No contract spec in force yet.** 8 sides (4 games) at kickoff − 24 h,
  all on 2026-11-21, the day the feed began: books were stored a few
  hours before the first specs. This does not recur.
- **The consensus was too old.** At kickoff − 24 h only 6 of 22 games had
  a consensus row within 90 minutes of the decision time. Six more were
  92 minutes old, four were 3 to 5 hours old, and six were 39 hours old.
  At kickoff − 1 h, 13 of 22 were within the limit; one was 93 minutes
  old, two were 9 and 16 hours old, and six were 62 hours old. The limit
  is the plan's and was not moved. It removed one game that otherwise had
  a fresh book (kickoff − 1 h, 93 minutes); at kickoff − 24 h every game
  it removed was already out for another reason.

## What the five evaluated games show (descriptive only)

This is a description of five game-and-decision-time pairs, not a
finding. In each, on the side the consensus valued more highly against
the venue's price:

- the consensus payout probability was between 0.2 cents below and 1.4
  cents above the executable ask;
- the taker fee on that side was 1.0 to 1.25 cents a contract;
- so the net edge per contract was between −1.35 and +0.14 cents. The
  primary threshold is 1 cent. No side reached it.

By the feed's run times, the three games evaluated at kickoff − 1 h are
the week 11 Sunday night game and two Thanksgiving games: stand-alone
national games, which are among the most heavily traded markets on the
venue and so where a gap is least likely. Five games cannot say how
often a larger gap appears.

## What could not be counted or measured

- **How often the rule fires.** Zero of five is not a rate. Without a
  rate there is no honest estimate of when 100 trades arrive.
- **The outcome measures.** With no trade at the primary threshold there
  is no profit per dollar, no interval and no closing-line value to
  report at either decision time.
- **Depth reliability.** Task 017's fragile share was unmeasured for
  these books, so usable depth is displayed depth counted at half, as
  Task 017 specifies.

## What this means for the question

The test is built and frozen, and it has almost no data. Two things keep
it that way, and both are operational rather than statistical:

1. The feed was on at the decision time for about one game in five at
   kickoff − 1 h and one in four at kickoff − 24 h. The rule needs only a
   heartbeat and a stored book at the two instants, not a feed that runs
   all weekend.
2. The consensus was more than 90 minutes old for 16 of 22 games at
   kickoff − 24 h and 9 of 22 at kickoff − 1 h. The cause was not
   investigated here. The 39-hour and 62-hour gaps look like outages of
   the hourly odds job, and the six rows at 92 minutes look like its
   normal cadence landing just outside the limit.

Even with both fixed, the pre-registration's own power statement holds:
by profit alone this test can confirm only a large edge, and the first
reading needs 100 trades at each decision time. If the rule fired in one
game in ten, that would be about 1,000 covered games, more than three
seasons. On the first five games the gaps before fees were smaller than
the fee.

## For the owner

Three decisions were put to the owner with this result: keep collecting
or stop; make the feed and the consensus land on both decision instants;
and whether profit alone is the right bar. **The owner chose to stop
(D-180),** which settles the first and leaves the other two without a
purpose for this plan.

Two things the run found are true whether or not this test continues,
and are recorded here so they are not lost:

- The scheduled Sunday 16:30 UTC feed run started more than five hours
  late, or not at all, on both Sundays, so the feed was fresh at kickoff
  − 1 h for 4 of 22 games.
- The consensus was more than 90 minutes old for 16 of 22 games at
  kickoff − 24 h and 9 of 22 at kickoff − 1 h. The cause was not
  investigated.
