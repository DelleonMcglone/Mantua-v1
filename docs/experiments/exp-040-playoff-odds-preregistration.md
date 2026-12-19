# EXP-040: accuracy of the simulated NFL playoff odds, pre-registration

**Registered:** 2026-12-19, before any evaluation has been run. The commit that adds this file to `main` is the registration time; the run must come after it.
**Subject:** the playoff simulation merged in #534 (`server/src/lib/season/playoff-sim.ts`, `playoff-sim-input.ts`) on the tiebreak engine of #530, exactly as on `main` at commit `5988ba1e` (the run records its own commit). Any change to those files before the run is a deviation and must be reported.

## Why

The simulation produces a chance of making the playoffs for every team. Nobody has checked whether those numbers are right. Until that is known they cannot be relied on for anything, including internal research.

## Questions

1. **Does team strength add anything?** Are the playoff odds from the Elo-driven simulation more accurate than the same simulation with every remaining game a coin flip (`even`), which knows only the standings and the schedule?
2. **Are the Elo odds calibrated?** When the simulation says 70%, does it happen about 70% of the time?

This is not a comparison with the market. Mantua stores no playoff futures prices, so nothing here can say the odds are better or worse than a sportsbook's. Earlier studies found Elo game forecasts no better than the closing line (Tasks 002–005, EXP-037); this experiment makes a different, weaker claim, about a season-long quantity against a schedule-only baseline.

## Data (fixed now)

- **Games:** `server/src/lib/season/fixtures/nfl-regular-season-games-2020-2025.csv`, the 1,615 regular-season results committed in #526 (nflverse; registry source `nflverse`, cleared for model evaluation). No database is read.
- **Outcomes:** each season's final standings from the tiebreak engine on the full season's results. These equal the official final seeds for all 192 team-seasons (EXP-038, #530). Playoffs = conference rank 1–7; division title = division rank 1; top seed = conference rank 1.
- **Scored seasons:** 2021, 2022, 2023, 2024, 2025. Season 2020 is used only to seed the 2021 ratings.
- **Checkpoints:** after weeks 3, 6, 9, 12 and 15 of each scored season. At a checkpoint every game of a later week is unplayed, whatever its date.
- **Forecasts scored:** 5 seasons × 5 checkpoints × 32 teams = 800 per model and target.

## Models (fixed now)

- **`elo`:** `eloRatings(season, previous, throughWeek)` with `DEFAULT_ELO` (K 20, home 55, carry 2/3, margin multiplier on), seeded from the previous season's regular-season games in the fixture. Ratings are those after the checkpoint week and stay fixed through the simulation. This differs from the production script in one way: the fixture has no playoff games, so the seed uses the previous regular season only.
- **`even`:** every remaining game 50%.
- **Reference, not a model:** 7/16 for every team (the share of teams that qualify).
- **Simulation:** `simulatePlayoffs` with 20,000 simulated seasons per season, checkpoint and model. Seed `20261220 + season × 100 + week`, the same for both models.

The Elo settings were fixed in Task 083 (2026-11), before this experiment, and are not changed or tuned here.

## Analysis (fixed now)

**Metric:** Brier score of the playoff probability, (p − y)², per team, season and checkpoint.

**One confirmatory test, H1.** d = mean Brier(`elo`) − mean Brier(`even`) over the 800 forecasts.

- Interval and two-sided p from a cluster bootstrap, 10,000 resamples, seed 20261220, where a cluster is one season's conference (10 clusters; the 16 teams of a conference compete for the same seven places, and a team's five checkpoints are the same season).
- **`elo` better:** p ≤ 0.05, d ≤ −0.005, and d below zero in at least four of the five seasons taken singly.
- **`elo` worse:** p ≤ 0.05 and d ≥ +0.005.
- **No practical difference:** p ≤ 0.05 and |d| < 0.005.
- **Inconclusive:** anything else.

Ten clusters is few, and a bootstrap on ten clusters tends to give intervals that are too narrow. The four-of-five-seasons condition is there for that reason, and the result must be read as modest evidence either way. One test, so no multiplicity correction.

**Calibration of `elo` (descriptive, criteria declared now).** Over the 800 `elo` playoff forecasts:

- reliability in five bands of the forecast: under 5%, 5–25%, 25–75%, 75–95%, over 95% (count, mean forecast, share that qualified);
- expected calibration error over those bands, weighted by count;
- slope and intercept of a logistic fit of the outcome on the forecast's log-odds (forecasts clipped to 0.5%–99.5%), with a cluster-bootstrap 95% interval for the slope.
- **Described as "calibrated within what this sample can show"** if the error is at most 0.05 and the slope's interval contains 1; otherwise as "miscalibrated", saying in which direction (slope under 1 is overconfident).

**Also reported, not tested:** Brier by checkpoint and by season for both models and the 7/16 reference; the same for the division title and the top seed; log loss (clipped as above); how often a tie among seeds 1–8 fell to a points step or a coin toss.

## Prospective record (descriptive)

The production run of 2026-12-19 (workflow run 50436331849: 2026 season, 209 games played, `elo`, 20,000 seasons) is stored with this registration as `docs/experiments/exp-040-artifacts/2026-week15-forecast.json`. After the 2026 regular season ends (week 18, January 2027) its 32 playoff probabilities are scored against the final standings and reported beside the retrospective numbers. One season at one late checkpoint proves little; it is recorded because it is the only forecast made before its outcome.

## What has already been seen

Stated so the result can be weighed honestly:

- The tiebreak engine was tested on these six seasons' final standings (ranks only, no probabilities).
- While building the simulation, the 2025 season was run as of week 12 and the table was looked at, and a unit test checks that 2025 Elo odds at week 16 score better than at week 6 (the scores themselves were not inspected). 2025 is therefore not untouched. No `even` result and no other season's odds have been seen.
- The 2026 production table was seen; its outcome is not known.

No sealed holdout is used. The forecasts are out of sample in time (ratings use only earlier games), but the seasons are historical and one of them has been glimpsed.

## Decisions (fixed now)

- **Whatever the result: no production change, nothing shown to users, the market stays the served forecast (D-163, D-178).**
- **`elo` better and calibrated:** the simulation may be cited internally as a research tool with these stated limits. Any thought of showing playoff odds needs a market comparison first (stored futures prices do not exist yet) and the owner's decision.
- **Inconclusive, no difference, or worse:** the Elo odds are described as unvalidated; the `even` simulation remains usable for questions that depend only on standings and schedule (who can still qualify). No re-run with other settings without a new registration.
- **Miscalibrated:** reported with its direction. Fitting a correction on these seasons would be a new model and a new registration.

## Run

A pure harness `server/src/lib/season/playoff-odds-study.ts` with tests, and a script `server/src/scripts/playoff-odds-study.ts` that reads only the fixture file, refuses to run unless this file is on `origin/main`, and writes `docs/experiments/exp-040-artifacts/exp-040-result.json`. Results in `docs/experiments/exp-040-playoff-odds-results.md`. Both are built after this registration merges.

## Amendments

### Amendment 1, 2026-12-19, before the run

Made after the harness was written and before any evaluation was run. No number the experiment reports had been computed; the harness tests use made-up forecasts and the 2020 season, which is not scored. Nothing below changes a threshold, a model setting, a checkpoint or a criterion.

1. **Fixed inputs recorded.**
   - Registration first on `main` at `9ba711c8` (2026-12-19 03:26:37Z, #540).
   - Game fixture sha256 `793ba265a4a1c2810f7cb7ed23cdb4d3bad5e6f8c3feb232eb96e09e5b9baac7` (1,615 rows, as committed in #526 at `a053c44f`). The script refuses to run on any other bytes.
   - Code under test: `playoff-sim.ts` and `playoff-sim-input.ts` at `5988ba1e`, `nfl-tiebreak.ts` at `5d8d044b`, `forecast/elo.ts` at `51f761ce` (unchanged since 2026-11-02).
   - Simulation seed for a season and checkpoint: `20261220 + season × 100 + week`, the same for both models. Bootstrap seed `20261220` for the test and `20261221` for the calibration slope, 10,000 resamples each.
2. **The calibration fit, spelled out.** "A logistic fit" is `logisticFit` in `playoff-odds-study.ts`: Newton's method from intercept 0 and slope 1, each step halved until the likelihood does not fall, at most 200 iterations. It returns no fit when the system is singular, the slope leaves ±50, or it has not converged. The repository's older fit (`schedule-elo/rule-v2.ts`) takes full Newton steps and diverges when many forecasts sit at the clip, which late-season playoff odds do; that was found on made-up data, not on the experiment's forecasts. Forecasts are clipped to 0.5%–99.5% as registered; none is dropped.
3. **When the slope cannot be estimated.** The registration did not say what happens if the fit fails. Now fixed: a bootstrap resample with no fit (for example one the forecast separates perfectly) is counted and reported, never replaced. If the fit on the full sample fails, or more than 1% of resamples have no fit, the slope is reported as **not determinable** and the calibration verdict is that, not "calibrated" and not "miscalibrated". The band table and the calibration error are reported either way.
4. **The calibration verdict, in the order it is applied.** Slope interval entirely below 1: overconfident. Entirely above 1: underconfident. Interval contains 1 and error at most 0.05: calibrated within what this sample can show. Interval contains 1 and error above 0.05: miscalibrated. This is the registered rule written out; "overconfident" and "underconfident" are the two directions of "miscalibrated".
5. **What the scored seasons have been used for before, in full.** The registration's list was incomplete. Checked against the task notes:
   - **The settings under test were not tuned on any scored season.** K 20, home 55, carry 2/3 and the margin multiplier were written in Task 083 (2026-11-02) before its results, and `forecast/elo.ts` has not changed since. Task 085 searched a grid on 2025 and selected a different setting (K 28, home 35, carry 0.5), which is not used here.
   - **Game-level results of Elo on these seasons have been looked at.** Task 083 reported game-level Brier for these exact settings on 2025 weeks 5–18. Task 004 ran a walk-forward over 2021–2025 with a separate Elo implementation (`lib/benchmark`), its settings chosen on earlier training seasons within each fold. So it is known, at game level, that Elo carries information in these seasons and is no better than the closing line.
   - **Nothing has looked at playoff odds for any season**, apart from the 2025 week-12 table and the 2026 production table already listed.
   - Consequence: this is not a test on untouched data, and a finding that Elo beats a coin flip would be unsurprising given the game-level record. The calibration description and the size of the difference are what is new.
