# Prospective research protocol for the 2027 NFL season: draft

**Status: draft for the owner's review. Not a pre-registration, not an experiment entry, and nothing in it has started.** It becomes binding only when it is registered (with an EXP id) before the first forecast is recorded, and that registration waits on the data rights decisions in section 2.
**Date:** 2026-12-19.
**Scope:** research only. No production forecast changes, nothing is shown to users, and the promotion criteria are untouched (D-163, D-178, D-191).

## 1. Why prospective, and what for

The historical seasons are used up (`research-synthesis-2026-12.md`). What they left open, in priority order:

1. **Benchmark against market consensus.** No season-long forecast here has ever been compared to a market. Until one is, "better than a coin flip" says little about usefulness.
2. **Probability calibration.** Fixed Elo is overconfident; the one correction tried over-corrected.
3. **Uncertainty estimates that hold with few clusters.** EXP-042's primary test and its sensitivity analysis disagreed because eight clusters are too few for an ordinary cluster bootstrap.

## 2. Gate: data rights (nothing below starts before these are decided)

| Data                                                                        | Needed for                 | Open question                                                                                                                                                                                                                                      | Owner            |
| --------------------------------------------------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| NFL schedule and results                                                    | every forecast and outcome | Which source may be stored and used for model evaluation: Sportradar under contract (D-186, review pending under D-191 item 1) or nflverse (OD-1 open; the `nfldata` games file has no licence)                                                    | Founder, counsel |
| Season-long market prices (division winner, to make the playoffs, top seed) | the market benchmark       | Whether Polymarket and Kalshi prices may be stored and used for research (D-191 item 2, verification pending); whether a sportsbook futures feed is licensed for this (The Odds API plan covers game lines; futures coverage and terms unverified) | Founder, counsel |
| Reference standings (nflseedR)                                              | outcome cross-check        | Follows the nflverse answer                                                                                                                                                                                                                        | Founder          |

Rules: default to deny when rights are unknown; no collection "to be safe" before clearance; if the market data is not cleared, the protocol runs without the benchmark and says that its main question is unanswered.

## 3. What would be recorded

- **When:** once a week, after the last game of each week 1 to 17 is final and before the next week's first kickoff.
- **How:** an append-only record per week: timestamp, commit, input fingerprint, seed, every team's odds. Written before outcomes exist, never edited; a missed week is recorded as missed, not back-filled.
- **Forecasters, all frozen at registration:**
  - `elo`: the fixed-rating Elo simulation exactly as in EXP-040 to EXP-042.
  - `even`: the coin-flip simulation.
  - base rate.
  - `market`: the de-vigged market consensus for the same target at the same time, where cleared (proportional de-vig; EXP-036 found the method does not matter measurably).
  - At most one calibrated variant of `elo`, fixed before the season from seasons already consumed, declared as development-fitted.
- **Targets:** division title (primary), making the playoffs, top seed.
- **Checkpoints scored:** after weeks 3, 6, 9, 12, 15, as before; every week is recorded.

## 4. Questions, in priority order

1. **Market benchmark (primary).** For the division title: is `elo` worse than, indistinguishable from, or better than `market`? The honest prior is "worse or indistinguishable"; game-level work here found the same. Also: does `elo` add anything to `market` (a pre-declared blend weight tested against zero)?
2. **Replication.** Is `elo` better than `even` for the division title, prospectively? This is the only route by which EXP-042's qualified positive can become unqualified, or fail.
3. **Calibration** of each forecaster, per target.

## 5. Statistics, fixed before the season

- **One season cannot confirm anything.** A season is two conferences and eight divisions. The confirmatory analysis is therefore multi-season and declared up front: run it once, after a fixed number of seasons (proposed: five, 2027–2031), with no interim test. Each January gets a descriptive report (signs, sizes, tables) and nothing else. 2026, scored in January 2027, is descriptive season 1 and is not pooled into the confirmatory set: it is one forecast from one mid-week cut, made under a slightly different seeding.
- **Uncertainty, three ways, all reported, one declared primary:**
  - primary: season-division clusters for the division title (the contest's natural unit; the more conservative choice in EXP-042), season-conference for the other targets;
  - a season-level block bootstrap, which is the honest unit if seasons differ as a whole;
  - a sign-flip permutation test at the primary cluster level, which does not rely on large-sample behaviour.
    A result counts only if the primary and the permutation test agree; disagreement is reported as "not robust", as EXP-042 should be read.
- **Few-cluster honesty:** report the number of clusters beside every interval; no interval from fewer than about 30 clusters is called a confidence interval without that warning.
- **Practical sizes:** 2% of the base-rate Brier score, as in EXP-042, and against the market the same size in either direction.
- **Multiplicity:** Holm over the confirmatory family, which is listed in full at registration.
- **Calibration:** band table always; a slope verdict only when the sample passes a size rule fixed at registration (proposed: at least 1,000 forecasts and 30 clusters), otherwise "not assessable yet".

## 6. What it will not do

- No tuning during the season. No forecaster added mid-season. No peeking test.
- No use of the vault or of any consumed holdout as confirmation.
- No production path: nothing here feeds a served forecast, a market price, a card or the chat. Promotion remains governed by the existing criteria and the owner.
- No data sent to any third party beyond what D-191 allows.

## 7. Before registration (checklist)

- [ ] Rights decisions in section 2 recorded, with the source registry updated to match.
- [ ] Recording job designed as a read-only research workflow with its own owner switch, off by default.
- [ ] The forecaster code frozen and hashed; the calibrated variant, if any, fixed.
- [ ] The confirmatory family, the horizon and the primary cluster definitions written into a pre-registration with an EXP id, merged before week 1 of 2027.
- [ ] A dry run on a consumed season to prove the recording and scoring work, clearly labelled as plumbing, with no result reported.

## 8. Cost and capacity

Deliberately small: one weekly read-only job and one report a year. It is written so that it does not compete with the current priorities (security readiness, data governance, operational reliability, user traction).
