# Venue-gap recorder

Precondition 3 of the venue-gap test
(`docs/benchmarks/venue-gap-2026-12-08/pre-registration.md`): continuous
recording of Polymarket and Kalshi books for every NFL game from kickoff −
48 h. The owner signed it off to build on 2026-12-07, with the Kalshi side
off.

## What it records

| Venue      | How                                                                                                                   | Fresh book            | Full book stored                    |
| ---------- | --------------------------------------------------------------------------------------------------------------------- | --------------------- | ----------------------------------- |
| Polymarket | The Task 012 feed: public stream for every change, REST confirmation every 30 s                                       | Every change (stream) | When changed, at most once a minute |
| Kalshi     | Public REST books (`GET /markets/{ticker}/orderbook`, 20 levels a side), every 10 s. No stream: it needs a member key | Every 10 s            | When changed, at most once a minute |

- Every top-of-book change is a row, for both venues (Task 012's policy).
- Window: games kicking off in the next 48 h, and games still in play (4 h
  after kickoff), for the plan's descriptive in-play lines.
- Kalshi: `KXNFLGAME` (the moneyline) only, as the plan counts. Settled
  markets from the last 24 h are listed so their results (yes, no, or half
  for a tie) are stored with their status.
- Rows go to the Task 012 venue-data tables, operator-only (D-139
  condition 2), each stamped with its venue's terms date.

## Switches (all the owner's)

| Switch                                            | Where                 | Effect                                      |
| ------------------------------------------------- | --------------------- | ------------------------------------------- |
| `VENUE_GAP_RECORDING=1`                           | Actions variable      | Runs the recorder (Polymarket).             |
| `KALSHI_RECORDING=1`                              | Actions variable      | First key to the Kalshi side.               |
| `docs/venues/kalshi-authorization.json` filled in | A commit by the owner | Second key: Kalshi's written authorization. |

The Kalshi side runs only with both keys (`server/src/lib/venue-data/kalshi/gate.ts`):
the adapter cannot be constructed without the permit the gate issues, so
with either key missing no Kalshi request is made. The authorization
record needs `authorized: true`, a grant date, a reference to the document,
and `covers` including both `storage` and `internal_benchmarking`.
Unsetting `VENUE_GAP_RECORDING` is the clean stop.

## Schedule and cost

- `.github/workflows/venue-gap-recorder.yml` runs every 6 hours, each run
  recording up to 350 minutes, so runs follow each other with a few
  minutes' handover. A run with no game inside its window exits at once.
- With NFL games on Thursday, Sunday and Monday (and Saturday late in the
  season), some game is almost always within 48 h: expect the recorder to
  run nearly all week, about 10,000 Actions minutes a week.
- GitHub can start scheduled runs late (D-180: two Sunday runs over five
  hours late). A cron-job.org dispatch every 6 hours is the reliable
  trigger.
- It shares the `venue-data` queue with the Task 012 feed, so Polymarket is
  never recorded twice at once. While the recorder runs, the Task 012
  feed's own schedule is redundant: consider unsetting `VENUE_DATA_ENABLED`
  so its runs do not take the recorder's turns.
- Storage: a book stored at most once a minute per contract, Kalshi capped
  at 20 levels a side. Watch the Neon quota (the 2026-10-19 outage) in the
  first weeks.

## Before the first Kalshi run

- **The Kalshi parsers have never seen a live response.** They were
  written from Kalshi's API reference (OpenAPI 3.39.0, read 2026-12-07),
  because nothing may be stored from Kalshi before the authorization. The
  first authorized run's contracts and books must be checked against
  `server/src/lib/venue-data/kalshi/fake.ts`, in particular: team
  abbreviations in tickers, `settlement_value_dollars`, and whether
  `min_settled_ts` with `series_ticker` lists settled markets.
- **Kalshi wording goes to the review queue.** Its rules text matches no
  approved template, so Kalshi contracts are stored as `review`, still
  followed and recorded. Mapping them needs the owner to approve a Kalshi
  template, as D-165 did for Polymarket.
- **Kalshi has no kickoff.** The game is placed on Mantua's schedule by
  both teams and the Eastern date in the ticker; `startsAt` is the
  schedule's kickoff.
- **Kalshi's REST book has no time and no hash.** A book's time is the
  moment of our read; its hash is computed from the levels.

## Limits to state with any result

- Kalshi is polled every 10 s, not streamed: a Kalshi change and its
  reversal inside 10 s is not seen. The plan's second leg is placed 5 s
  after the first; at 10 s polling a Kalshi second leg is judged on a book
  up to 10 s old.
- Handovers between runs leave a few minutes unrecorded every 6 hours;
  heartbeats show exactly when.
