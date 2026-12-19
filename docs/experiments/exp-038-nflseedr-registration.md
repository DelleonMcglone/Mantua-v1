# EXP-038: NFL tiebreaker reference from nflseedR, registration

**Registered:** 2026-12-19, before nflseedR has been run. The commit that adds this file to `main` is the registration time.
**Origin:** proposal P-8 of `docs/audits/2026-12-18-open-source-integration-phase-0.md`.
**Role:** descriptive. This is a correctness check of a rules engine, not a forecasting claim. No probability, simulation or market comparison is made here.

## Why

Mantua does not compute NFL tiebreakers or clinching. `server/src/lib/season/playoff-picture.ts` shows the feed's seeds and says clinching is not computed. Season and playoff simulations (the plan's March item) need a tiebreak engine that can rank hypothetical results, which the feed cannot do. Before building or porting one, there must be trusted reference answers to test it against.

## Question

Does nflseedR's implementation of the NFL tie-breaking procedures reproduce the **official final regular-season ranking** of every team, for seasons **2020 to 2025** (the six seasons played under the seven-seed format)?

## Method (fixed now)

- **Engine:** nflseedR 2.1.0 (CRAN, MIT + file LICENSE), `nfl_standings(games, ranks = "CONF", tiebreaker_depth = "SOS", playoff_seeds = 16)` on each season's regular-season games. `research/r/nflseedr-reference/reference.R`, run only by the manual `nflseedr-reference` workflow on a GitHub runner (R 4.6.2). No R on any Mantua server, no secret, no Mantua database.
- **Input:** nflverse schedules through `nflreadr::load_schedules(2020:2025)`, regular season only. The script stops if any regular-season game has no result.
- **Official reference:** ESPN's standings feed (`/apis/v2/sports/football/nfl/standings?season=<year>&seasontype=2`), the `playoffSeed` of each team (1 to 16 in each conference), read once and stored as a fixture. This is the same provider as Mantua's stored standings (`espn-site-api`, D-168).
- **Comparison:** for each of the 192 team-seasons (32 teams × 6 seasons): conference rank (nflseedR) against `playoffSeed` (ESPN), and wins, losses and ties against ESPN's. Team abbreviations are mapped by a fixed table (for example `LA` ↔ `LAR`, `WAS` ↔ `WSH`).
- **Counts reported:** agreement on seeds 1–7 (84 playoff seeds), on ranks 1–16 (192), on records (192), and how many of the 192 positions sit in a tie on record that a tiebreaker had to resolve, since those are the cases that test the engine.

## Known limit, stated before the run

`tiebreaker_depth = "SOS"` applies the procedures through strength of schedule and then breaks any remaining tie at random. The NFL's later steps (conference and overall rankings in points scored and allowed, net points, net touchdowns) are not implemented by nflseedR. A disagreement that traces to those steps is a limit of the engine, not an error in the data, and is reported as such.

## Targets and what follows (fixed now)

- **Target:** 84 of 84 playoff seeds and 192 of 192 conference ranks.
- **If met:** the outputs are committed as test fixtures (`server/src/lib/season/fixtures/`), and the recommendation is to write Mantua's own TypeScript tiebreak engine tested against them, rather than run R in production. Writing that engine is a separate task.
- **If not met:** every disagreement is listed with both rankings and the likely step. Fixtures are still committed, with the disagreeing positions marked so no test treats them as truth. Whether nflseedR is good enough as a reference is then the owner's call.
- **No production change either way.** Nothing here is shown to users. nflverse's commercial status is still unverified (OD-1), so nothing derived from these files is displayed until that is settled; the official ranks themselves come from ESPN.

## Rights and dependencies

- nflseedR and nflreadr: MIT. No package source code is copied into this repository; only their output (rankings, which are facts) and the public game results.
- New CI dependency: `r-lib/actions` (setup-r, setup-r-dependencies), pinned to a commit, in a dispatch-only workflow with `contents: read` and no secrets.
- This does not decide proposal P-1 (a Python or R research runtime). R runs only on a throwaway CI runner for this reference.

## Amendments

None.
