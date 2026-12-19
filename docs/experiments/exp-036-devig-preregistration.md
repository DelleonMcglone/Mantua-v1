# EXP-036: de-vig method comparison, pre-registration

**Registered:** 2026-12-18, before any run on real data. The commit that adds this file to `main` is the registration time. Any later change is a dated amendment listed at the end; nothing above it is edited.
**Origin:** proposal P-6 of `docs/audits/2026-12-18-open-source-integration-phase-0.md`; closes the open item C3 left in PR #482 ("no study has compared the four de-vig methods on outcomes yet").
**Role:** confirmatory, Holm-corrected family of four tests.

## Question

Does any other margin-removal method give better-scored NFL moneyline probabilities than **proportional**, the method in the production consensus (`NO_VIG_METHOD = "proportional"`, median across books, D-129/D-152)?

Methods under test (`server/src/lib/odds/convert.ts`, `server/src/lib/odds/devig-extra.ts`, unchanged):

- `proportional`: π_i / Σπ (baseline).
- `additive`: π_i − (Σπ − 1)/n.
- `power`: π_i^k with k chosen so the sides sum to one.
- `shin`: Shin (1993). **Two-way markets give exactly the additive answer** (tested in `devig-extra.test.ts`), so Shin is reported but not tested separately. If any game's Shin and additive consensus differ by more than 1e-9, that difference is reported as a finding.

## Data (fixed now)

- **Source:** The Odds API historical `h2h` snapshots (`raw_odds_snapshots`, provider `the-odds-api`, `in_play = false`), US and EU regions, as stored under D-152. The study reads the local copy that was restored into production on 2026-11-21 (`odds-restore`), so the rows are the same.
- **Games:** NFL **2025 season**, regular season and postseason: 285 games in `canonical_games` (season 2025), all with final scores.
- **Exclusions, decided now:**
  - ties: no binary outcome (2 games);
  - games with no usable book at a forecast time;
  - for a book at a forecast time: a missing side, a price that does not convert, or a book with no margin (Σπ ≤ 1);
  - rows that a team-name match does not tie to the game's home and away team.
    Every exclusion is counted and reported.
- **No later data.** Seasons 2020–2024 loaded after this registration are **not** added to this run. A wider run is a new entry.
- **Holdouts:** none needed. The four methods have no fitted parameters, so nothing is tuned on any data, and the whole sample is evaluation data. 2025 was spent as `nfl-2025-confirmation` (EXP-003) and is read here as ordinary data. The vault (2006–2009) is not touched.

## Forecast times

- **t24:** kickoff − 24 h. **t1:** kickoff − 1 h.
- The snapshot used is the **latest `as_of` at or before** the forecast time (strict, point in time). Snapshots are hourly, so it is at most about an hour old. If the gap is more than 3 h, the game is excluded at that time.
- **Per book:** both prices from that book in that snapshot, converted by `americanToImplied`. Each method is applied per book. The game's probability for a method is the **median across books** (`aggregateConsensus(..., "median")`, the production aggregate). Only the de-vig method varies.

## Outcome and metrics

- Outcome y = 1 if the home team won.
- **Primary metric:** log loss, −[y ln p + (1−y) ln(1−p)], with p clipped to [1e-6, 1 − 1e-6].
- **Test statistic:** the mean per-game difference d = logloss(method) − logloss(proportional), over games scored by both. Negative means the method is better.
- **Uncertainty:** a **week-clustered bootstrap** (resampling whole NFL weeks; postseason rounds count as weeks), 2,000 resamples, seed **20261218**, 95% percentile interval.
- **p-value:** two-sided, p = 2·min(P*(d̄* ≥ 0), P*(d̄* ≤ 0)) with the +1 correction, capped at 1. P\* is the share of resampled means on each side of zero.

## Confirmatory family (Holm, α = 0.05, two-sided)

| ID  | Comparison               | Time |
| --- | ------------------------ | ---- |
| H1  | additive vs proportional | t1   |
| H2  | additive vs proportional | t24  |
| H3  | power vs proportional    | t1   |
| H4  | power vs proportional    | t24  |

## Descriptive only (not tested, no decision)

- Brier score per method and time.
- Calibration intercept and slope (logistic regression of y on logit p) per method and time.
- Favourite–longshot pattern: mean (y − p) by band of p (< 0.3, 0.3–0.7, > 0.7) per method.
- Book level: the same differences on book-game pairs (each book's own de-vigged price), clustered by week.
- The minimum detectable effect, from the observed clustered standard deviation, at 80% power.

## Expectation and power, stated before the run

Between proportional and additive, two-way differences are small (fractions of a percentage point, larger on long shots), so log-loss differences on about 280 games are expected around 10⁻⁴. **The likely result is inconclusive.** An inconclusive result is recorded as inconclusive, not as "no difference".

## Decision rule (fixed now)

- **This study changes nothing in production, whatever it finds.** The consensus method changes only through the existing promotion gates and the owner.
- A method that beats proportional after Holm **at both t1 and t24** is recorded as level-3 evidence (preregistered, multiplicity-controlled, single season, in-sample in the sense that no holdout was sealed). It goes to the owner as a proposal to confirm on 2020–2024 before anything else.
- Otherwise: proportional stays, and the result is recorded as negative or inconclusive in `docs/experiments/registry.json`.

## Artifacts

- Study code: `server/src/lib/benchmark/devig-study.ts` (pure) and `server/src/scripts/devig-study.ts` (read-only DB loader + report). The pure code is unit-tested on synthetic data before the real run.
- Results: `docs/experiments/exp-036-devig-results.md` and a JSON artifact with the run's config, seed, row counts and git commit.

## Amendments

None.
