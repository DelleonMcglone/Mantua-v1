# Research synthesis, December 2026: EXP-036 to EXP-042

**Date:** 2026-12-19.
**Status of the phase:** the historical confirmatory research phase that began with the open-source integration plan (2026-12-17) is **closed** by owner instruction of 2026-12-19. No further historical confirmatory experiment is to be started on consumed data, the remaining vault stays shut, and the model promotion criteria are unchanged.
**Standing decisions:** D-163 (no approved model signal), D-178 (kill switch on, market consensus served) and D-191 (data and model ownership) remain in force. Nothing in this document changes production, and no experimental probability is shown to users.

Each line below is the registered verdict. Detail, artifacts and run metadata are in the experiment's own results document and in `registry.json`.

## What was tested and what came of it

| Experiment | Question                                                                                                            | Registered verdict                                                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EXP-036    | Does the choice of de-vig method (proportional, additive, power, Shin) matter for NFL moneylines?                   | **Inconclusive.** Differences about 1e-4 log loss, far below what 284 games can detect.                                                                          |
| EXP-037    | Is Glicko-2 better than the schedule-league Elo across leagues?                                                     | **Negative.** Better in no league; worse in nine. Not to be re-run.                                                                                              |
| EXP-038    | Does nflseedR reproduce the official NFL final standings?                                                           | **Target met.** 192 of 192 ranks, 2020–2025. Led to the TypeScript tiebreak engine, which matches it.                                                            |
| EXP-039    | (Interruption record: ESPN-trained shadow Elo recording suspended under D-191.)                                     | Not an experiment result.                                                                                                                                        |
| EXP-040    | Are Elo-simulated odds of making the playoffs more accurate than a coin-flip simulation, 2021–2025, and calibrated? | **Not supported.** Inconclusive against the coin flip (d = +0.0064, p = 0.43); overconfident (slope 0.70 [0.58, 0.90]).                                          |
| EXP-041    | Does a spread on the ratings fix that, on sealed 2011–2019?                                                         | **Not supported.** Inconclusive against fixed Elo and against the coin flip (Holm p 0.27 and 0.088); over-corrected to underconfident (slope 1.18 [1.03, 1.38]). |
| EXP-042    | Are Elo odds better than the coin flip for the division title and the top seed, on sealed 2002–2005?                | **Division title: qualified positive. Top seed: inconclusive.** See below.                                                                                       |

## The one positive result, and its qualification

**Division title (EXP-042, H1).** By the registered primary test Elo is better than the coin-flip simulation: d = −0.0084 Brier, 95% interval [−0.0149, −0.0024], Holm-adjusted p = 0.011, lower in 4 of 4 seasons, beyond the registered practical size (0.00375). 640 forecasts, 8 season-conference clusters.

**The registered sensitivity analysis does not confirm it.** With one cluster per season and division (32 clusters) the interval is [−0.0204, +0.0041], p = 0.18. Both results stand as registered: the primary test decides the verdict ("Elo better"), and the sensitivity result qualifies how much weight it can bear. Neither is reinterpreted here.

How to cite it: _"a qualified positive result for division-title odds on four seasons (2002–2005); passes the registered test, not robust to the registered alternative clustering; not an approved signal."_ It must not be cited without the qualification.

Supporting, but not independent: the division-title difference favours Elo in all three samples (−0.0022 in 2021–2025, −0.0113 in 2011–2019, −0.0084 in 2002–2005) and in 16 of 18 seasons. The first two samples are where the hypothesis came from.

**Top seed (EXP-042, H2).** Inconclusive: d = −0.0015 [−0.0070, +0.0046], adjusted p = 0.60, 2 of 4 seasons.

## What is established, what is not

Established (within research, none of it an approved signal):

- The tiebreak engine reproduces official and nflseedR standings wherever checked: all ranks 2020–2025, playoff fields 2011–2019, division winners and top seeds 2002–2005.
- Standings and schedule run through the engine carry most of the information about who makes the playoffs: every simulation, including the coin flip, beats the base rate by a wide margin in all three samples.
- Fixed-rating Elo playoff odds are overconfident (slopes 0.70 and 0.79 in two samples).
- Glicko-2 does not improve on the schedule Elo; the de-vig method does not measurably matter at NFL sample sizes.

Not established:

- That Elo improves the odds of making the playoffs over the coin-flip simulation. Three samples, three inconclusive results, differing in sign (+0.0064, −0.0030, −0.0055).
- That any simple correction calibrates the Elo odds. The one tried over-corrected.
- That Elo helps for the top seed.
- **Anything relative to a market.** No experiment in this phase had a market benchmark for season-long odds. This is the largest gap.

## Holdouts

| Holdout                                  | Status                                                                              |
| ---------------------------------------- | ----------------------------------------------------------------------------------- |
| `vault-2006-2009`                        | Spent (Task 007). Closed. **Not to be opened.**                                     |
| `nfl-2025-confirmation`, `nfl-2026-w1-8` | Spent (earlier tasks).                                                              |
| `nfl-playoff-odds-2011-2019`             | Spent by EXP-041.                                                                   |
| `nfl-division-topseed-2002-2005`         | Spent by EXP-042. **Permanently consumed for independent confirmatory evaluation.** |

Seasons 2021–2025 were scored by EXP-040 and used as development data by EXP-041. With the vault shut, **no untouched historical NFL seasons with the present divisions remain.** Any further confirmatory evidence on season-long odds has to be prospective.

## Preserved records

- Every experiment's result file with all forecasts and outcomes, the run commit, the pre-registration commit and the dataset sha256: `docs/experiments/exp-04{0,1,2}-artifacts/`.
- Dataset fingerprints: 2020–2025 games `793ba265…baac7`; 2010–2019 games `f5841f35…7d99`; 2001–2005 games `f9b052f2…5e86c`; 2002–2005 nflseedR standings `0685a333…c05f1`. The run scripts refuse any other bytes.
- The stored 2026 week-15 forecast, `exp-040-artifacts/2026-week15-forecast.json`, sha256 `4030790ea96125fe0fc551861bda0c344c9d81492485520b018c2005344c1033`, unchanged since it was committed in #540.

## A data-rights note that applies to all of the above

The NFL experiments read nflverse files under the data-source registry's present entry (`model_training`, internal only). The licence reading of 2026-12-18/19 (`docs/strategy/data-model-ownership/nflverse-licence-verification.md`, OD-1, open) found that the CC-BY licence on nflverse's compilation does not settle the rights in the underlying data, and that the `nfldata` games file, the source of the three game fixtures here, carries no licence file. Until OD-1 is decided these results and fixtures stay internal research material, and no new collection for the 2027 protocol begins.

## What happens next

1. **January 2027:** score the stored 2026 forecast by the procedure fixed in `exp-040-2026-scoring-procedure.md`. Descriptive only.
2. **Before the 2027 season:** decide the data rights questions, then register a prospective protocol; a draft is in `prospective-protocol-2027-draft.md`. Its priorities are a market-consensus benchmark, calibration, and uncertainty estimates that hold with few clusters.
3. **Until then:** no new historical confirmatory experiment, no vault opening, no change to promotion criteria, no production or user-facing change. Engineering capacity goes to security readiness, data governance, operational reliability and user traction.
