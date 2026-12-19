# EXP-038: NFL tiebreaker reference from nflseedR, results

**Registration:** `docs/experiments/exp-038-nflseedr-registration.md`, on `main` since #522 (2026-12-19).
**Run:** workflow `nflseedr-reference` run 50430967962, 2026-12-19 02:23Z, on a GitHub runner: R 4.6.2, nflseedR 2.1.0, nflreadr 1.5.1. No secret, no Mantua database, nothing in production touched.
**Artifacts:** `docs/experiments/exp-038-artifacts/` (comparison JSON, run metadata); fixtures in `server/src/lib/season/fixtures/`.

## Result

**Target met. nflseedR reproduces the official final ranking of every team in all six seasons.**

| Check                                                        | Agree |  Of |
| ------------------------------------------------------------ | ----: | --: |
| Playoff seeds 1–7                                            |    84 |  84 |
| Conference ranks 1–16                                        |   192 | 192 |
| Win-loss-tie records                                         |   192 | 192 |
| Positions tied on record with another team in the conference |   118 | 118 |

Each season: 32 of 32 ranks and 14 of 14 seeds. Input: 1,615 regular-season games (256 in 2020, 272 a season from 2021, 271 in 2022 after the cancelled Bills–Bengals game), five of them ties.

## How hard the test was

118 of the 192 positions were level on record with at least one other team in the conference, so a tiebreaker had to place them. The steps nflseedR reports having used:

| Step that decided a conference tie       | Teams |
| ---------------------------------------- | ----: |
| Head-to-head (two teams)                 |    21 |
| Division tiebreaker applied first        |    19 |
| Conference record (two teams)            |    12 |
| Common games (two teams)                 |     6 |
| Conference record (three or more teams)  |     4 |
| Strength of victory (two teams)          |     4 |
| Head-to-head sweep (three or more teams) |     1 |

Division ties were decided by head-to-head (14 teams), common games (8), division record (6) and strength of victory (4).

## Limits

- **Not exercised:** no tie in these seasons reached strength of schedule or beyond, so the steps nflseedR does not implement (points rankings, net points, net touchdowns, coin toss) were never needed. Agreement here says nothing about them. A simulation over hypothetical results will reach them occasionally.
- **Final standings only.** Clinching and elimination before the season ends are a different problem and are not covered.
- **One official source.** The official ranks are ESPN's. ESPN ranks non-playoff teams 8–16 by the same procedures; the NFL itself publishes only the playoff seeds and the draft order.
- **Six seasons.** Three-or-more-team ties are thin: five teams decided by a multi-team step.

## Deviations from the registration

None in method. One clarification: nflseedR's `wins` column counts a tie as half a win; records were compared on `true_wins`.

## What follows

- **Fixtures committed** (`server/src/lib/season/fixtures/`, with a test that keeps them consistent). They are internal test data: nflverse's commercial status is unverified, so nothing derived from them is displayed.
- **Recommendation: write Mantua's own TypeScript tiebreak engine and test it against these fixtures**, including the per-team tiebreak step, which pins down _why_ each tie fell the way it did. No R in production. That engine is a separate task and has not been started.
- For the untested deep steps, the engine should follow the NFL's published procedure directly and say when a tie was decided by a step with no reference answer.
- No production change. The playoff picture still shows the feed's seeds.
