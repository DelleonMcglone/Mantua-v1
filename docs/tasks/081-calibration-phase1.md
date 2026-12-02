# Task 081 — NFL forecast calibration and evaluation: Phase 1 (instrumentation)

Owner brief, 2026-11-02 ("Mantua NFL Forecast Calibration and Evaluation",
prompt history `2026-11-02-calibration-phase1.md`). Approved scope for this
phase: instrument, evaluate, reproduce the November 1 discrepancy where the
data allows, report coverage and limits, and stop before Phase 2. **No
model weight, trading rule or user-facing probability changed.**

## 1. What already existed (reused, not rebuilt)

| Brief item                                                           | Where it lives                                                          |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Append-only forecast snapshot with provenance, model version, inputs | Task 077 ledger (`forecasts`, `forecast_outcomes`)                      |
| Brier, log loss, bins, CLV, slices                                   | `lib/forecast/scoring.ts`, `slices.ts`, `/api/calibration`              |
| No-vig odds conversion (proportional), tested                        | `lib/sports/espn-odds.ts`                                               |
| Leakage-safe results-only replay and weight grid                     | Task 079 `lib/forecast/reconstruct.ts`, `npm run estimator:reconstruct` |
| Attribution, timing, edge gate                                       | Task 080                                                                |

## 2. Delivered in this phase

- **Market observations** (`market_observations`, migration 0034;
  `lib/sports/market-observations.ts`): every sportsbook quote the feed
  carries is appended with its own timestamp, raw home/away prices, the
  book ESPN names, the no-vig method and hours-to-kickoff. Labels `open`
  (first seen), `t24` (first inside 24 h), `t1` (first inside 1 h), `tick`
  (any other change). Rows are never updated; the closing line is defined
  at read time as the last row before kickoff. Recorded by the daily sync
  (opening lines for this week and next) and by the live tick (every
  5 minutes around games, hourly otherwise), never on delayed data.
  **Decision D-128:** 1 h is the primary benchmark, 24 h the early signal.
- **Raw prices through the pipeline:** `ProviderEvent.rawOdds` from ESPN's
  odds block (`rawMoneylines`), so the observation stores what the book
  actually posted, not only the derived probability.
- **Four labelled probabilities** on every analysis
  (`probabilities`: `independentHomeBps`, `marketHomeBps`,
  `calibratedHomeBps: null`, `tradeFairHomeBps` = independent, with labels
  and the trade-fair rationale). Calibrated stays null until Phase 2 earns
  it.
- **Home-gap report** (`lib/forecast/home-gap.ts`, `homeGap` in
  `/api/calibration`): one home-perspective view per game (latest pregame),
  distribution of independent − market, share below the book, Brier for
  both on the same games, the paired per-game Brier difference with a
  normal 95% interval, picks/passes for both, the home-favourite subgroup,
  and the same by kickoff date. `/api/calibration?from=YYYY-MM-DD&to=…`
  reproduces one slate.
- **Historical benchmark:** `lib/forecast/nflverse.ts` parses nflverse's
  public `games.csv` (closing moneylines, spread, scores, ESPN id); the
  replay pairs every reconstructed game with its closing no-vig line.

> Task 089 (2026-11-04, D-136): a closing reference is pre-kickoff by
> construction. The live tick never writes a post-kickoff feed line or pool
> capture as the closing reference, and a stored reference captured at or
> after kickoff is dropped at read time, replaced by the last pre-kickoff
> observation, and counted in `/api/calibration.totals.closingCapturedAfterKickoff`.

## 3. Data coverage and limits (owner asked for these explicitly)

**nflverse `games.csv`** (https://github.com/nflverse/nflverse-data/releases/download/schedules/games.csv):

- 2026 regular season: 272 rows; home/away moneylines present for every
  played game (weeks 1–8, 121 games) and for week 9; absent for weeks 10+.
  Scores present for weeks 1–8. Seasons back to 1999 carry the same fields.
- The lines are **closing** consensus with **no timestamp, no opening
  price and no per-book identity**. They can benchmark a forecast against
  the close; they cannot form a "market at forecast time" baseline for any
  past game. Spot check: Carolina at Green Bay, nflverse −192/+160 (close)
  vs ESPN −185/+154 observed 70 minutes before kickoff — consistent.
- **Licence:** not stated in the README or a LICENSE file at the URLs
  checked on 2026-11-02 (`nflverse-data` and `nfldata` repositories). The
  nflverse packages are MIT; the data's terms are unverified. Used here
  for internal evaluation only; owner to confirm terms before any
  external use. No paid provider was contacted.

**ESPN scoreboard (live feed):** one book (DraftKings on the games
checked), `close` and `open` moneyline fields, available only for unplayed
games — the odds block disappears once a game is final. Timestamped at
observation from today; nothing before 2026-11-02.

**Mantua ledger:** forecasts from 2026-10-29 (chat, page, analyst sources);
book reference captured per row; closing book line captured in the last
pre-kickoff tick for games with a minted market; injuries carry a report
date from 2026-10-30. Nothing earlier is reconstructible with injuries or
a time-aligned book.

## 4. Replay against the closing line (2026 weeks 1–8, run 2026-11-02)

Results-only estimator (venue, record, form; no injuries, no book) versus
nflverse closing no-vig, on the same 119 decided games:

| Forecast               | Brier  | Favourite hit rate |
| ---------------------- | ------ | ------------------ |
| Results-only estimator | 0.2413 | 0.598 (70/117)     |
| Closing line           | 0.2259 | 0.655 (78/119)     |

Paired Brier difference (estimator − market) **+0.0154**, 95% ≈
[−0.0098, +0.0406]: the market is better on the point estimate and the
interval includes zero on 119 games. Home gap (estimator − closing, home
perspective): **mean −359 bps, below the market in 72 of 119 games
(61%)**.

| Week | n   | Estimator | Market | Mean gap bps |
| ---- | --- | --------- | ------ | ------------ |
| 1    | 16  | 0.2444    | 0.2136 | −695         |
| 2    | 16  | 0.2601    | 0.2306 | −973         |
| 3    | 16  | 0.2288    | 0.2541 | −59          |
| 4    | 16  | 0.2246    | 0.2193 | +297         |
| 5    | 14  | 0.2359    | 0.2267 | −550         |
| 6    | 14  | 0.2520    | 0.2585 | +224         |
| 7    | 14  | 0.2725    | 0.2311 | −341         |
| 8    | 13  | 0.2110    | 0.1673 | −810         |

**Reading.** The home discount the brief observed on November 1 (below the
book in 9 of 10) shows up across the season in the results-only replay
too: below the close in 61% of games, mean −359 bps. In this replay the
estimator has no injury term, so the discount is in venue + record + form
alone — a 250 bps home edge against a market that prices roughly 1.5–2
spread points, plus record shrinkage that keeps home favourites near
50%. That is the direction the brief's section 8 hypothesis points, and
it is now a measured number rather than a ten-game impression. It is
**not** attributed yet: Phase 4 tests the home-field prior and the record
weight one at a time.

## 5. November 1 reproduction

Pending the deploy of this branch: `/api/calibration?from=2026-11-01&to=2026-11-02`
returns the ledger's own home-gap report for that slate (independent vs
the feed's book line at forecast time, paired Brier, picks). The figures
the brief quotes (7/10 vs 8/10, Brier 0.202 vs 0.165, below the book in 9
of 10) will be compared against it and any difference reported, not
forced.

## 6. Tests added

`market-observations.test.ts` (labels, windows, ticks, after-kickoff,
spread-only), `home-gap.test.ts` (orientation, latest-view selection,
gap distribution, paired Brier and interval, picks, favourite subgroup,
by-date, empty), `nflverse.test.ts` (parse, nulls, Eastern→UTC across
DST, no-vig). ESPN odds tests unchanged and passing.

## 7. Decisions recorded

- **D-128** forecast cutoffs: 24 h and 1 h observations; 1 h primary.
- **D-129** no-vig method and sources: proportional normalization as the
  baseline; ESPN feed for live observations; nflverse closing lines for
  the historical benchmark, terms unverified; no paid provider.

## 8. Recommended next steps (for approval, not started)

1. Let observations accumulate through week 10 so the 1 h benchmark has
   two slates, then re-run the home-gap report on the ledger.
2. Phase 2: the logit shrinkage candidate, off by default, scored on the
   replay with the closing line as the market input (the only historical
   market available), with the caveat that closing ≠ forecast-time.
3. Phase 4 first ablation: the home-field prior (250 bps vs a 1.5–2 point
   spread equivalent), since the measured discount points there.

## 9. Settlement gap found and closed (second PR, 2026-11-02)

The first deploy showed the November 1 slate as **twelve pending rows**:
outcome rows are written only when a Mantua market resolves, and none of
those games had a minted market, so the ledger could never score them.
`lib/forecast/settle-from-finals.ts` + `settleFromFinals` in the reader:
a record with no outcome row takes its outcome from the canonical final
(tie → voided) and its closing reference from the last sportsbook
observation before kickoff, at read time. Ledger rows stay as written.
Tests: `settle-from-finals.test.ts`.

## 10. November 1 reproduced from the ledger (2026-11-02, after the settlement fix)

`/api/calibration?from=2026-11-01&to=2026-11-02` — 12 records, 11 games
(one game carries two views), all settled from finals, none after kickoff:

| Figure                       | Brief (owner, 10 games)  | Ledger (11 games)                                | Note                                                                                               |
| ---------------------------- | ------------------------ | ------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| Mantua picks                 | 7 right, 2 wrong, 1 pass | **7 right, 3 wrong, 1 pass** (10 picks)          | the extra game is the 11th                                                                         |
| Book picks                   | 8                        | **8 of 11**                                      |                                                                                                    |
| Mantua Brier                 | 0.202                    | **0.2005** (12 records) / 0.2059 (11 home views) | matches                                                                                            |
| Book Brier                   | 0.165                    | **0.1780** (feed line at forecast time)          | the brief's 0.165 is a closing-line figure; nflverse closing on the 12 decided games scores 0.1699 |
| Below the book               | 9 of 10                  | **8 of 11 (73%)**                                | mean −689 bps, median −1010                                                                        |
| Paired Brier diff            | —                        | **+0.026**, 95% ≈ [−0.039, +0.091]               | market better on the point estimate; interval through zero                                         |
| Home favourites (book > 50%) | —                        | 9 games: Mantua 6/9, book 7/9                    |                                                                                                    |

Differences are explained, not forced: the ledger's reference is the
feed's line **at forecast time** (the brief's own rule), the brief's
0.165 was the close; the eleventh game was outside the owner's ten. The
discount is confirmed on the slate (73% below the book, −689 bps) and,
from §4, across the season (61%, −359 bps on results-only inputs).
Eleven games decide nothing about which forecast is better; the interval
says so.
