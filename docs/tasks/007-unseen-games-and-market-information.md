# Task 007 — Test on genuinely unseen games, and test whether model signals add information beyond market consensus (Stage 1, P0)

Owner brief, 2026-11-18. Branch `007-unseen-games-and-market-information`,
stacked on `006-calibration-measurement` (PR #240).

**Status: Part 1 audit done. Waiting for the owner to approve a vault.**
Nothing past the audit has been built. No candidate vault season has
been evaluated, and no model has been run on one.

## Part 1 — Vault audit

### Method

Every run in the run registry (`docs/benchmarks/*/run.json`) was
listed, along with every code path that fits, tunes, selects or scores.
That covers the seasons hard-coded in `server/src/lib/{adjust,models,
benchmark,calibration}` and the scripts, and the season loaders. The
earlier quant tasks 079–087 were checked as well. They predate Task 002
but used the same data.

A season counts as **used** if any of these touched it:

- **Scored or selected**: outcomes were scored, or a parameter was chosen
  on them.
- **Fitted**: it was in a training window.
- **Input**: its results fed a model as history (Elo warm-up, last-season
  priors, injury and QB history).

### Seasons used

| Season         | Scored or selected                    | Fitted (training) | Input only | By                                                                                                                                                                                    |
| -------------- | ------------------------------------- | ----------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026 (wk 1–11) | yes                                   | yes               | —          | 079 and 082 (grids chosen on weeks 1–4, judged on 5–8); 083 (attribution, weeks 5–8); 085 (holdout weeks 1–8); 086 (holdout, 120 games); 087 (shadow Elo); 006 (dry run, no outcomes) |
| 2025           | yes                                   | yes               | —          | 002 and 003 test season; 004–006 test fold; 085 selection season; 086 holdout                                                                                                         |
| 2023–2024      | yes                                   | yes               | —          | 003 calibration seasons; 004–006 test folds; 085 and 086 replays                                                                                                                      |
| 2021–2022      | yes                                   | yes               | —          | 003 weight selection (2020–2022); 004–006 test folds; 087 Elo chain (2022–)                                                                                                           |
| 2020           | yes (Elo grid, inner hold-out)        | yes               | —          | 002 and 003 training; 004 play probabilities (2016–2020); 005 test fold                                                                                                               |
| 2018–2019      | yes                                   | yes               | —          | 005 test folds and information-test fits; 004 inner hold-outs                                                                                                                         |
| 2016–2017      | yes (inner hold-outs, Elo grid Brier) | yes               | —          | first training seasons of every walk-forward in 004–006; 004 play probabilities                                                                                                       |
| 2014–2015      | no                                    | no                | yes        | margin and team-stats models read the season before 2016; injury history (2015); 004 injury timestamp audit (2015–2024)                                                               |
| 2010–2013      | no                                    | no                | yes        | Elo warm-up (the 004–006 context loads from 2010); QB history from 2013                                                                                                               |
| 1999–2009      | no                                    | no                | no         | never loaded by any code from 002–006 or 079–087                                                                                                                                      |

**Every season from 2010 to 2026 has been used.** Seasons 2016–2026 were
scored, tuned or fitted. Seasons 2010–2015 were never scored and no
parameter was chosen on them, but their results fed models as history.
**Only 1999–2009 were never used anywhere.**

To check data coverage, one look at those seasons was needed: the count
of games, finals, closing moneylines, QB ids, stadium ids and rest days
per season in nflverse's `games.csv`. No outcome rate, forecast or score
was computed for them.

### Data available in the never-used seasons

| Season    | Games   | Closing moneyline (market) | Injury reports | Snap counts | Play-by-play, player and team stats, QB ids, stadiums, rest |
| --------- | ------- | -------------------------- | -------------- | ----------- | ----------------------------------------------------------- |
| 1999–2005 | 259–267 | **none**                   | none           | none        | yes                                                         |
| 2006      | 267     | 220                        | none           | none        | yes                                                         |
| 2007      | 267     | 266                        | none           | none        | yes                                                         |
| 2008      | 267     | 194                        | none           | none        | yes                                                         |
| 2009      | 267     | 253                        | yes            | none        | yes                                                         |

The Odds API's historical NFL data starts in mid-2020. Before that, the
only market is nflverse's closing moneyline, and there is no
decision-time or opening line.

## Proposal

### Recommended: vault = 2006–2009 (never used anywhere)

There are 1,068 games, of which 933 have a closing line. These are the
only seasons that meet the brief's rule and carry a market.

**How the frozen models forecast it.** Each frozen procedure runs
walk-forward exactly as backtested:

- For each vault season, it fits on the seasons from 1999 (2000 for
  margin and team stats, which read the season before) to the season
  before.
- It uses the same grids, inner hold-outs and decision-time rules.

Nothing is fitted on a vault season. The 2016–2025 development data
stays out of the vault forecasts entirely.

**How the combinations are fitted.** The market-plus-model combinations
(the encompassing and combination-gain tests) are fitted on the 2018–2025
walk-forward forecasts that already exist, and applied unchanged to the
vault. No vault outcome enters any fit.

**Limits, stated now so they cannot be argued later:**

- **Era.** 2006–2009 football is not 2026 football: higher home edge,
  different rules and scoring. A vault verdict says whether the method
  adds information in that era. The prospective test says it for today.
- **Market.** The market is the closing line only. It is later than both
  decision times, so it is the hardest test for a model. A model that
  fails here may still add information at decision time.
- **Closing line value can't be tested on the vault.** There is no
  opening or decision-time line before 2020. That test runs on the
  prospective games only.
- **Coverage.** 135 of the 1,068 games (mostly 2006 and 2008) have no
  closing moneyline. They are scored without a market comparison and
  counted.
- **Thin data for some specialists.**
  - There are no injury reports before 2009. The injury specialist is
    silent in 2006–2008, which leaves it about 250 speaking games, and its
    verdict will likely be "insufficient data".
  - The report-time QB adjustment reads injury-report statuses, so it is
    silent before 2009.
  - There are no snap counts. The inactives-time QB rule falls back to
    the listed starter from `games.csv`, which is the kickoff − 1 h input
    the model already uses. The injury part of the inactives rule is
    unavailable.
  - `v_adjustments` (Elo, home, QB) and the three independent models have
    full inputs.
- **Loader changes.** Only the data loaders change, to reach back to 1999. No model code changes. The vault guard sits on those loaders.

### Alternatives considered

1. **2012–2015, the input-only seasons.** This is a more modern era,
   with snap counts from 2012 and injury reports throughout. But those
   seasons were not untouched: their results fed the Elo warm-up and
   last-season priors for the 2016 fold. No parameter was chosen on them,
   so contamination is small but not zero, and the brief's rule excludes
   them.
2. **Prospective only.** The remaining 2026 schedule is about 123
   regular-season games plus 13 playoff games, and it is genuinely
   unseen. A rough calculation from the Task 006 scorecards: the per-game
   Brier difference to the close has a standard deviation of about 0.09.
   That gives a smallest detectable gap of about 0.02 Brier on 136 games,
   against about 0.008 on the vault's 933. The models' observed gap is
   0.009–0.018, so 136 games alone are underpowered. The full power
   analysis is part of Part 2.
3. **The 2026 games already played.** Not eligible: Tasks 079–087 used
   them for selection and holdouts.

### Prospective test

Recommended regardless of the vault choice:

- **Candidates to freeze.** The 14 forecasters Task 006 already records:
  - the nine Task 004–005 models;
  - the five Task 003 versions, including `v_fix_structural`, the
    estimator currently in production.

  Each is frozen by version and by a hash of its source files and
  configuration.

- **Decision times.** The brief names "Friday" and "kickoff minus 90
  minutes". The models were validated at kickoff − 24 h and − 1 h, and
  Task 006 records those times. Recommendation: keep both as the primary
  times and record Friday 16:00 ET as a third. There is no Friday time for
  Thursday games. Kickoff − 90 minutes is when inactives are announced,
  so a forecast exactly then may not have them yet. − 1 h is the safer
  "after inactives" time.
- **Market at the same times.** `odds:incremental` reads the current
  board for 1 credit per call. Hourly capture costs about 720 credits a
  month, and 6,100 credits were left after the 2025 backfill. It also
  needs a database the recorder writes to.

**Blockers for the prospective test, all owner actions.** None of these
is in place yet, and every week of delay shortens an already short
window. They are the same three as for Task 006:

- The repo secret `DATABASE_URL`.
- Migration 0040 applied in production.
- GitHub Actions minutes, blocked by the $0 budget.

## Decisions requested

1. **Vault.** Approve 2006–2009 (recommended), or choose 2012–2015, or
   prospective only.
2. **Prospective set and times.** Approve the 14 forecasters and the
   decision times above: −24 h and −1 h primary, Friday 16:00 ET added.
