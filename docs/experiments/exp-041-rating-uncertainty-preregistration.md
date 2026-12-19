# EXP-041: rating uncertainty in the NFL playoff simulation, pre-registration

**Registered:** 2026-12-19, before any code for this experiment exists and before the test seasons have been loaded.
**Status:** registered, not built, not run.
**Follows:** EXP-040 (`exp-040-playoff-odds-results.md`), which found the Elo playoff odds overconfident (calibration slope 0.70 [0.58, 0.90]) and not shown better than a coin-flip simulation.
**Scope:** research only. No production change, nothing shown to users, no model promoted, whatever the result (D-163, D-178).

## Question

EXP-040's simulation treats each team's Elo rating as exactly known and fixed for the rest of the season. If each simulated season instead draws every team's strength from a spread around its rating, are the playoff odds more accurate, and are they calibrated?

This is a new model, so it gets a new test on seasons that have not been looked at. The seasons EXP-040 scored (2021–2025) are used only to choose the one new setting.

## The model under test ("Elo with uncertainty")

Identical to EXP-040's Elo simulation except for one step. At the start of each simulated season, every team's rating is replaced by

`rating + σ × z`, with `z` an independent standard normal draw per team,

and that drawn rating is used for all of that team's remaining games in that simulated season (and in the simulated bracket). Everything else is unchanged: `DEFAULT_ELO` (K 20, home 55, carry 2/3, margin multiplier), ratings taken after the checkpoint week, the tiebreak engine, 20,000 simulated seasons.

- **One new setting, σ, in Elo points, the same at every checkpoint.**
- With σ = 0 the model is exactly EXP-040's Elo simulation.
- Not in scope: a spread that shrinks as the season goes on, updating ratings after simulated games, or any change to the Elo settings. Each would be a different model and a different registration.
- The EXP-040 code (`playoff-sim.ts`, `playoff-sim-input.ts`, `nfl-tiebreak.ts`, `forecast/elo.ts`) is not changed in behaviour. If `playoff-sim.ts` needs an optional hook for the draw, a test must show the fixed-rating simulation still reproduces EXP-040's stored forecasts exactly.

## Stage 1: choose σ on the development seasons (2021–2025)

- **Data:** the committed fixture EXP-040 used (sha256 `793ba265…baac7`). These seasons have been scored already; they are development data here and support no claim.
- **Grid:** σ ∈ {0, 25, 50, 75, 100, 125, 150, 200}.
- **Rule:** the σ with the lowest mean Brier score for making the playoffs over the same 800 forecasts (seasons 2021–2025, after weeks 3, 6, 9, 12, 15). A tie within 0.0001 goes to the smaller σ.
- **Seeds:** simulation seed `20261222 + season × 100 + week`; rating draws from a separate stream seeded `simulation seed + 500000`. Normal draws by Box–Muller on `seededRandom`.
- **Stop rule:** if the rule picks σ = 0, the experiment ends as "no spread improves the development seasons", Stage 2 is not run, and the test seasons stay sealed.
- **Freeze:** the chosen σ, the full grid table and the commit are written into this document as an amendment and merged to `main` **before** the Stage 2 data file is added to the repository. σ is not revisited after that.

## Stage 2: one confirmatory run on sealed seasons (2011–2019)

- **Seasons scored:** 2011 to 2019, nine seasons. 2010 is read only to seed the 2011 ratings, as 2020 was for 2021 in EXP-040.
- **Why these:** no playoff odds have been computed for them here; they sit outside the vault (2006–2009), which stays closed; the league had its present 32 teams and eight divisions. Registered as holdout `nfl-playoff-odds-2011-2019`, sealed.
- **Data:** nflverse `games.csv`, regular-season and postseason rows for 2010–2019, committed as a fixture with its sha256 recorded in an amendment before the run. Use `model_training` under the data-source registry (`assertUse`); internal only. Moved franchises are mapped to their present keys (STL→LA, SD→LAC, OAK→LV).
- **Format difference, handled in the target, not the code:** before 2020 six teams per conference qualified. The forecast scored is the simulated probability of finishing as **seed 1 to 6** in the conference (from the simulation's per-seed probabilities). Base rate 6/16.
- **Outcome:** 1 if the team played a postseason game that season in the nflverse file, else 0. This does not depend on the tiebreak engine.
- **Engine check (reported, not a gate):** for each season, whether the engine's final top six per conference equals the actual playoff field. Mismatches are listed; the outcome above is used regardless.
- **Checkpoints:** after weeks 3, 6, 9, 12, 15. 9 × 5 × 32 = **1,440 forecasts per model**.
- **Models:** `elo-u` (σ from Stage 1), `elo` (σ = 0), `even` (every game 50%). Same simulation seed for all three at each checkpoint: `20261222 + season × 100 + week`; draws stream as in Stage 1. 20,000 simulations each.

### Confirmatory tests (two, Holm-corrected, family α = 0.05)

d is a difference in mean Brier score on the seed-1-to-6 target; negative favours `elo-u`. Cluster bootstrap, 10,000 resamples, seed `20261222`, cluster = season-conference (18 clusters), two-sided p.

|        | Comparison       | "Better" needs all of                                                |
| ------ | ---------------- | -------------------------------------------------------------------- |
| **H1** | `elo-u` − `elo`  | Holm-adjusted p ≤ 0.05; d ≤ −0.005; d < 0 in at least 7 of 9 seasons |
| **H2** | `elo-u` − `even` | Holm-adjusted p ≤ 0.05; d ≤ −0.005; d < 0 in at least 7 of 9 seasons |

For each: "worse" if adjusted p ≤ 0.05 and d ≥ +0.005; "no practical difference" if adjusted p ≤ 0.05 and |d| < 0.005; otherwise inconclusive.

### Calibration of `elo-u` (criteria declared, same as EXP-040 as amended)

Bands under 5%, 5–25%, 25–75%, 75–95%, over 95%; count-weighted calibration error; logistic fit of outcome on log-odds (clipped to 0.5%–99.5%) by the EXP-040 harness's `logisticFit`; slope interval from the cluster bootstrap (seed `20261223`). Verdict in this order: interval below 1, overconfident; above 1, underconfident; contains 1 and error ≤ 0.05, calibrated within what this sample can show; contains 1 and error > 0.05, miscalibrated. If the fit fails or more than 1% of resamples cannot be fitted: slope not determinable.

### Overall reading (fixed now)

- **Supported:** H1 better **and** calibration verdict "calibrated within what this sample can show".
- **Supported, and useful beyond the schedule:** the above and H2 better.
- **Not supported:** anything else. An improvement in H1 with a calibration verdict of overconfident or underconfident is reported as "improved, still miscalibrated".

### Also reported, not tested

Brier and log loss for all three models and the base rate, overall, by checkpoint and by season; calibration tables for `elo` and `even`; division title and top seed against the engine's final standings; `elo` − `even` on these seasons (a second look at EXP-040's H1 on new data); the share of simulations decided by a points step or coin toss.

## What has already been seen

- EXP-040's full results on 2021–2025, which motivate this model and are why those seasons are development data here.
- Game-level Elo results on 2016–2025 in earlier tasks (Task 004 trained and walked forward on 2016 onward with a different Elo implementation; Tasks 083 and 085 on 2025). So it is known that Elo carries game-level information in 2016–2019.
- Nothing on playoff odds, standings simulations or calibration for 2011–2019. The tiebreak engine has been checked against official seeds for 2020–2025 only.
- The Elo settings were not tuned on 2011–2019 and are not changed here.

## Limits stated in advance

- Eighteen clusters is still few; intervals will be wide.
- One σ for the whole season is a simplification; early-season ratings are less certain than late ones.
- A positive result says the spread improves these odds historically. It does not make them a forecast anyone should be shown, and it says nothing about markets: there is no market benchmark for playoff odds here.
- The 2011–2019 target is six seeds, the 2021–2025 development target seven. σ is chosen on one and tested on the other.

## Decisions fixed now

- Whatever the result: no production change, nothing shown to users, no promotion. The market stays the served forecast.
- The holdout is read for a verdict once. After the run it is marked spent.
- No threshold, grid, checkpoint, seed or criterion changes after any Stage 2 number is seen. Any change before then is a dated amendment below.
- The stored 2026 week-15 forecast of EXP-040 is untouched. A 2026 forecast from `elo-u` may be stored alongside it for January 2027 scoring only if it is produced, from the same week-15 cut, before the week-18 games are played; otherwise none is stored.

## Outputs

`docs/experiments/exp-041-rating-uncertainty-results.md` and `docs/experiments/exp-041-artifacts/` (Stage 1 grid table; Stage 2 result with config, seeds, fixture sha256, run commit and every forecast).

## Amendments

### Amendment 1, 2026-12-19: Stage 1 result, σ frozen at 150

Stage 1 was run once, 2026-12-19 12:10:30Z, from a clean checkout of `main` at `6b129883` (harness #552), on the development fixture (sha256 `793ba265…baac7`, 1,615 games). No 2010–2019 game has been loaded; the test fixture is not in the repository. Artifact: `docs/experiments/exp-041-artifacts/exp-041-stage1-grid.json`.

Mean Brier score for making the playoffs, 800 development forecasts (2021–2025), by σ:

|   σ |   Brier | Log loss | Week 3 | Week 6 | Week 9 | Week 12 | Week 15 |
| --: | ------: | -------: | -----: | -----: | -----: | ------: | ------: |
|   0 | 0.14175 |   0.4317 | 0.1955 | 0.1541 | 0.1521 |  0.1265 |  0.0806 |
|  25 | 0.14115 |   0.4285 | 0.1944 | 0.1535 | 0.1515 |  0.1259 |  0.0804 |
|  50 | 0.13969 |   0.4215 | 0.1917 | 0.1524 | 0.1496 |  0.1246 |  0.0800 |
|  75 | 0.13814 |   0.4148 | 0.1894 | 0.1514 | 0.1473 |  0.1232 |  0.0794 |
| 100 | 0.13690 |   0.4101 | 0.1881 | 0.1508 | 0.1451 |  0.1217 |  0.0788 |
| 125 | 0.13623 |   0.4084 | 0.1879 | 0.1512 | 0.1437 |  0.1202 |  0.0782 |
| 150 | 0.13601 |   0.4084 | 0.1886 | 0.1522 | 0.1424 |  0.1191 |  0.0777 |
| 200 | 0.13641 |   0.4114 | 0.1910 | 0.1551 | 0.1416 |  0.1175 |  0.0768 |

- **Chosen by the registered rule: σ = 150** (lowest Brier, 0.13601; the next, σ = 125 at 0.13623, is more than 0.0001 away, so no tie). Not zero, so the experiment continues to Stage 2.
- **Frozen:** `FROZEN_SIGMA = 150` in `playoff-uncertainty-study.ts`. It is not revisited.
- **What this does and does not show.** These are the seasons the model was fitted to, so the improvement over σ = 0 (0.1418 to 0.1360) is not evidence. Even after fitting, the development Brier is no better than EXP-040's coin-flip simulation on the same seasons (0.1353, from a different simulation seed). The curve is flat between 125 and 200, and the best σ differs by checkpoint (smaller early, larger late) and by season, which the one-σ model cannot follow. None of this changes the design.
- **Next, in order:** add the 2010–2019 fixture with its sha256 in a second amendment, then run Stage 2 once.

### Amendment 2, 2026-12-19: test data added and pinned, before the Stage 2 run

Made after σ was frozen on `main` (Amendment 1, #555) and before Stage 2 has been run. No forecast, score or standings for 2011–2019 has been computed.

- **File:** `server/src/lib/season/fixtures/nfl-games-2010-2019.csv`, sha256 `f5841f354602bf76e0cd200aa0d2eb7dcba83679e69f281a7f9445f7347a7d99`. The script refuses any other bytes.
- **Source:** nflverse `games.csv` (github.com/nflverse/nfldata, `data/games.csv`), read 2026-12-19, source file sha256 `fdf196adf4bee69615681a817a2e41b09b0744925271f3a879b5d952eb74eb07`. Rows with season 2010 to 2019, sorted by season, week and game id; columns season, week, game_id, gameday, away_team, home_team, away_score, home_score, location, div_game, game_type. Nothing else changed.
- **Checked, format only:** 2,670 rows; each season has 256 regular-season and 11 postseason games; game types REG, WC, DIV, CON, SB; 34 team codes, which map onto the 32 present keys (STL→LA, SD→LAC, OAK→LV, JAX→JAC). No result was looked at.
- **Use:** `model_training` under the data-source registry; internal only, not for display.
- Stage 1 can no longer be run (the script refuses once this file exists), which is intended.
