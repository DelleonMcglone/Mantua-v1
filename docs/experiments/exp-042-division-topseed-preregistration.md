# EXP-042: Elo for the division title and the top seed, pre-registration

**Registered:** 2026-12-19, before any code for this experiment exists and before the test seasons have been loaded.
**Status:** registered, not built, not run.
**Follows:** EXP-040 and EXP-041. Neither found that Elo improves the odds of making the playoffs over a coin-flip simulation. Both showed, in untested tables, Elo ahead of the coin flip for the division title and the top seed.
**Scope:** research only. No production change, nothing shown to users, no model promoted, whatever the result (D-163, D-178).

## Question

Are the fixed-rating Elo simulation's probabilities of winning the division and of taking the conference's top seed more accurate than the coin-flip simulation's?

## Why new seasons

The hypothesis came from looking at 2021–2025 (EXP-040) and 2011–2019 (EXP-041), so neither can test it. What those seasons showed, for the record (Brier, Elo − coin flip; not evidence here):

|                             |                   Division title |                         Top seed |
| --------------------------- | -------------------------------: | -------------------------------: |
| 2021–2025 (800 forecasts)   |                          −0.0022 |                          −0.0035 |
| 2011–2019 (1,440 forecasts) | −0.0113, lower in 8 of 9 seasons | −0.0036, lower in 7 of 9 seasons |

The only earlier seasons with the present eight divisions that are outside the vault (2006–2009, closed and spent) are **2002 to 2005**. They are the test. Registered as holdout `nfl-division-topseed-2002-2005`, sealed.

## Models (both exactly as in EXP-040; nothing tuned)

- `elo`: `DEFAULT_ELO` (K 20, home 55, carry 2/3, margin multiplier), ratings after the checkpoint week, held fixed (no spread: EXP-041's σ is not used).
- `even`: every remaining game 50%.
- 20,000 simulated seasons; simulation seed `20261224 + season × 100 + week`, the same for both models.
- 2001 is read only to seed the 2002 ratings (Houston, new in 2002, starts at 1500).

## Data and outcomes

- **Games:** nflverse `games.csv`, regular-season and postseason rows for 2001–2005, committed as a fixture with its sha256 recorded in an amendment before the run. Use `model_training` under the data-source registry; internal only. Moved franchises mapped to present keys (STL→LA, SD→LAC, OAK→LV, JAX→JAC).
- **Outcomes:** division winner (division rank 1) and top seed (conference seed 1) from **nflseedR 2.1.0** `nfl_standings()` for 2002–2005, produced by the existing `nflseedr-reference` workflow and committed with the games file. In EXP-038 nflseedR matched the official seeds in 192 of 192 team-seasons for 2020–2025. This keeps the outcome independent of Mantua's tiebreak engine, which has not been checked on these seasons.
- **Checks reported with the result, not gates:** whether the engine's final division winners and top seeds equal nflseedR's; whether nflseedR's top six per conference equal the teams that played a postseason game. Any disagreement is listed. If nflseedR's top six do not match the actual playoff field in a season, that season's outcomes are suspect and it is reported both included and excluded, with the included figure deciding.
- If the workflow cannot produce standings for these seasons, the run does not go ahead and the reason is recorded in an amendment.

## Forecasts scored

Seasons 2002–2005, after weeks 3, 6, 9, 12, 15: 4 × 5 × 32 = **640 forecasts per model and target.**

## Confirmatory tests (two, Holm-corrected, family α = 0.05)

d = mean Brier(`elo`) − mean Brier(`even`); negative favours Elo. Cluster bootstrap, 10,000 resamples, seed `20261224`, cluster = season-conference (8 clusters), two-sided p.

|        | Target         | Practical size | "Elo better" needs all of                                              |
| ------ | -------------- | -------------: | ---------------------------------------------------------------------- |
| **H1** | Division title |        0.00375 | Holm-adjusted p ≤ 0.05; d ≤ −0.00375; d < 0 in at least 3 of 4 seasons |
| **H2** | Top seed       |        0.00117 | Holm-adjusted p ≤ 0.05; d ≤ −0.00117; d < 0 in at least 3 of 4 seasons |

The practical size is 2% of the base-rate Brier score for the target (0.1875 and 0.0586), the same proportion as EXP-040's 0.005 on 0.246. For each test: "Elo worse" if adjusted p ≤ 0.05 and d at or beyond the practical size in the other direction; "no practical difference" if adjusted p ≤ 0.05 and |d| under it; otherwise inconclusive.

## Calibration (descriptive, criteria declared)

For `elo` on each target, the EXP-040 method as amended: bands under 5%, 5–25%, 25–75%, 75–95%, over 95%; calibration error; logistic slope with a cluster-bootstrap interval (seed `20261225`); the same verdict order, including "slope not determinable".

## Also reported, not tested

- Brier and log loss for both models and the base rate, by checkpoint and by season, for both targets.
- **Sensitivity for H1:** the same test with clusters = season-division (32 clusters). Divisions in one season share opponents, so this is less conservative; it is shown beside the registered test and decides nothing.
- Making the playoffs (seed 1 to 6 against having played a postseason game), as a third look at the EXP-040 question.
- The share of simulations decided by a points step or coin toss.

## What has already been seen

- The two tables above, which are where the hypothesis comes from.
- Task 007 fitted and froze game-level candidate models on 2001–2005 (the vault's training window). So game results for these seasons have been used for model fitting before, at game level, with other models. The Elo settings tested here were written later (Task 083) without reference to these seasons and are not changed.
- Nothing on standings, division titles, seeds or simulations for 2002–2005.

## Limits stated in advance

- **Four seasons and eight clusters.** This is a small test. The bootstrap is coarse on eight clusters, intervals will be wide, and an inconclusive result is the most likely outcome even if the effect seen in 2011–2019 is real. It is run because these are the only untouched seasons, not because they are enough.
- A "better" verdict here would rest on four seasons twenty years old; a null would not undo the pattern in the later seasons. Either way the stronger evidence will be prospective: 2026 onward.
- No market benchmark exists for these targets here, so nothing is said about markets.
- The simulated bracket uses seven seeds; neither target depends on it.

## Decisions fixed now

- Whatever the result: no production change, nothing shown to users, no promotion.
- The holdout is read for a verdict once and then marked spent.
- No threshold, seed, checkpoint or criterion changes after any result is seen. Changes before the run are dated amendments below.
- EXP-040's stored 2026 week-15 forecast is untouched.

## Outputs

`docs/experiments/exp-042-division-topseed-results.md` and `docs/experiments/exp-042-artifacts/exp-042-result.json` (config, seeds, fixture hashes, run commit, checks, every forecast).

## Amendments

### Amendment 1, 2026-12-19: data added and pinned, reference script fixed, before the run

Made after the harness was written and before any evaluation has been run. No forecast or score for 2002–2005 has been computed; the harness tests use made-up forecasts and the 2020 season. Nothing below changes a threshold, a model setting, a checkpoint or a criterion.

1. **Games:** `server/src/lib/season/fixtures/nfl-games-2001-2005.csv`, sha256 `f9b052f249c9fbb9c2de185b31bb34f355948e736cd4dac43013d6b748f5e86c`. nflverse `games.csv` (source file sha256 `fdf196ad…eb07`, read 2026-12-19), rows with season 2001 to 2005, sorted by season, week and game id; 1,327 rows. Format checks only: 256 regular-season and 11 postseason games in each of 2002–2005 (248 and 11 in 2001); 32 team codes mapping onto the present keys.
2. **Reference standings:** `server/src/lib/season/fixtures/nfl-final-standings-2002-2005.nflseedr.csv`, sha256 `0685a33398e29105caff7d28856221ce0991721fe2cb6890c96ac8d2f1cc05f1`. nflseedR 2.1.0 `nfl_standings()` with nflreadr 1.5.1 and R 4.6.2, workflow run 50491111724; 128 rows, 16 games a team, eight division winners and two top seeds in each season. The regular-season results the workflow read are the same as those in the games file.
3. **Reference script fix.** The first workflow run (50490881009) failed: nflseedR refuses the abbreviations of franchises that have since moved (OAK, SD, STL). `research/r/nflseedr-reference/reference.R` now converts team codes to the present ones (`nflreadr::clean_team_abbrs`) before computing standings. This changes nothing for 2020–2025, where the codes are already current, and nothing about the standings method.
4. **The script refuses any other bytes** for either file.
5. **Seen while preparing the data:** the counts above. The standings file holds the outcomes; it was checked for shape (rows, teams, one winner per division) and not otherwise read.
6. **The "suspect season" rule, made exact.** If nflseedR's top six in a conference differ from the teams that played a postseason game in some season, the result file also carries the same analysis without those seasons (with "at least 3 seasons" capped at the seasons left). The analysis on all four seasons decides, as registered.
