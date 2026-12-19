# Scoring the stored 2026 week-15 forecast: procedure for January 2027

**Fixed:** 2026-12-19, before the rest of the 2026 regular season has been played, and before anything has been scored against it.
**Registered in:** EXP-040's pre-registration ("the 2026 week-15 production forecast is stored … for scoring in January 2027"). This document makes the steps exact. It adds no test and changes no criterion.
**Scope:** research only. The result is not shown to users and approves no signal (D-163, D-178).

## The record being scored

`docs/experiments/exp-040-artifacts/2026-week15-forecast.json`, sha256 `4030790ea96125fe0fc551861bda0c344c9d81492485520b018c2005344c1033`. **Do not modify it.** The scoring run checks this hash first and stops if it differs.

What it holds: the fixed-rating Elo simulation's odds for all 32 teams from the production games that were final at 2026-12-19 03:14:37Z, 20,000 simulations, seed 20261219 (workflow run 50436331849). Per team: making the playoffs, division title, top seed, each seed, conference title, championship.

**The cut is part-way through week 15, not the end of it.** 209 games were final and 63 remained: all of weeks 1 to 14 (208 games) and the first game of week 15. "Week-15 forecast" is the name it was stored under; the cut is the timestamp.

One difference from the historical experiments, to be stated with the result: this run seeded its ratings from all of the previous season's stored games, playoffs included (285 rows), where EXP-040 to EXP-042 seeded from the regular season only.

## When

- **Part 1** after every week-18 game of the 2026 regular season is final in `canonical_games` (January 2027).
- **Part 2** after the Super Bowl (February 2027), for conference title and championship.

## Outcomes

- From production `canonical_games`, 2026 regular season, read only, ranked by the tiebreak engine (`nfl-tiebreak.ts`): playoffs = conference rank 1 to 7, division title = division rank 1, top seed = conference rank 1.
- **Check:** the `nflseedr-reference` workflow for 2026 must give the same division ranks and conference seeds 1 to 7. If they differ, both are reported and nflseedR's decide, as in EXP-042.
- Part 2: conference champions and the champion from the stored postseason games.
- Every regular-season game must be final; otherwise the run stops.

## The comparison forecast

The coin-flip simulation from the **same cut**: every regular-season game that was final at 2026-12-19 03:14:37Z counts as played and every other game as still to play, with `seed` 20261219 and 20,000 simulations. It uses only the standings and schedule as of the cut, so producing it in January uses nothing that was unknown then.

- The existing `playoff:sim` script cuts by whole week (`through=`), which cannot reproduce this cut. The scoring script takes the cut as a timestamp instead.
- It must reproduce the stored record's counts (209 played, 63 remaining) and each team's wins, losses and ties as stored, before the comparison is used. If stored results have since been corrected and they do not match, that is said and the comparison is reported as approximate.

Base rates: 7/16, 1/4, 1/16.

## What is computed

For each of making the playoffs, division title and top seed, over the 32 teams:

- Brier score and log loss (forecasts clipped to 0.5%–99.5%) for Elo, the coin flip and the base rate.
- d = Brier(Elo) − Brier(coin flip).
- The full table: every team's three forecasts beside what happened.
- Part 2: Brier for conference title (base rate 1/16) and championship (1/32), Elo against the base rate only.

## How it may be read (fixed now)

- **Descriptive only. No test, no p-value, no verdict.** One season is two conference clusters; nothing can be confirmed or refuted from it.
- It is recorded as **prospective season 1** for three open questions, by sign and size only:
  - division title (EXP-042's qualified positive: is d negative again?);
  - making the playoffs (three inconclusive samples);
  - top seed (inconclusive).
- No calibration verdict from 32 forecasts. The band table is shown without a slope.
- Whatever it shows: no production change, no promotion, no re-tuning, and no new historical experiment in response.

## Steps

1. Confirm the hash of the stored forecast.
2. Dispatch the read-only production workflow for final 2026 standings and the coin-flip counterpart; dispatch `nflseedr-reference` for 2026.
3. Compute the tables above with a small script written and merged before it is run; the script reads the stored forecast and never writes to it.
4. Publish `docs/experiments/exp-040-2026-prospective-scoring.md` and the JSON beside the stored forecast, with the run commit and workflow run ids; add them to EXP-040's registry artifacts. EXP-040's registered verdict does not change.
5. Repeat for Part 2 in February.

## Depends on

- Production read access through the existing read-only workflow (owner's `DATABASE_URL` secret, as for the December run).
- The nflverse rights question (OD-1) for the nflseedR cross-check. If nflverse use is suspended by then, the check is skipped and the engine's standings are used alone, which is said in the result.
