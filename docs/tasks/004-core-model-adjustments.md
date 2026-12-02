# Task 004 — Core model adjustments: team strength, home field and rest, QB availability, injuries (Stage 1, P0)

Owner brief, 2026-11-16. Branch `004-core-model-adjustments` (stacked on
`003-fix-favorite-undervaluation`, PR #236); decision D-156. Builds on
the Task 001 feed, the Task 002 harness and Task 003's `v_fix` (the live
D-154 estimator, the shadow-mode candidate).

## Task description

Improve the four adjustments behind the pre-game probability, in a fixed
order, each as its own version scored against the previous version and
against the market, out of sample and with intervals; combine the
components that earn their place into `v_adjustments`; recommend whether
it should replace `v_fix` as the shadow candidate.

| Version         | Adds                                   | Columns (home − away)                                                                                                                                                                     |
| --------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `v_fix`         | — (baseline; the deployed estimator)   | —                                                                                                                                                                                         |
| `v_a1`          | WS1 team strength                      | v_fix's strength logit without its venue term; tuned Elo difference; a constant home edge                                                                                                 |
| `v_a2`          | WS2 home field, rest, travel           | home field 0 at neutral sites, era treatment chosen on training (fixed / post-2020 step / trend); rest difference, bye, short week; visitor km, time zones crossed, early-West body clock |
| `v_a3`          | WS3 QB availability                    | expected-starter value minus the value behind the rating, points                                                                                                                          |
| `v_a4`          | WS4 other injuries                     | expected starter-level absences by OL / skill / DL / LB / DB; two-or-more-OL cluster                                                                                                      |
| `v_adjustments` | the components that pass the keep rule | —                                                                                                                                                                                         |

Code: `server/src/lib/adjust/`; command `npm run adjust:run -w @mantua/server`.

## Method

**Fitting.** One ridge logistic regression per version; strength and
home-field columns unpenalised, every situational and player column
penalised (shrinkage), the penalty and the home-field era mode chosen on
an inner split of the training seasons. Elo parameters (K 16–28, home
30–60, carry 0.5–0.8, margin multiplier on/off) chosen on the training
seasons by Elo's own Brier. Nothing is chosen on a test season.

**Evaluation.** Walk-forward folds: test 2021, 2022, 2023, 2024, 2025,
each trained on 2016 to the season before (results only; ~1,400 games
per decision time). 2025 also against the market through the Task 002
harness at the same decision time. Every difference: paired per-game,
seeded bootstrap 95% interval (seed 20261116).

**Keep rule.** A component stays when removing it from the full model
makes pooled walk-forward Brier worse with an interval above 0. Team
strength and home field stay regardless (the model needs strength; the
home term carries the neutral-site rule) and say so.

**Decision times (time discipline).** Report time = kickoff − 24 h: after
the final injury report for every slot (Friday's report for a Sunday
game). Inactives time = kickoff − 1 h: after the inactives list (90 min
before) and starter announcements; the market's own snapshot at T − 1 h
matches it. Every input is filtered to its as_of: finals count 3.5 h
after kickoff; QB and snap histories only from finished games; injury
rows by their filing time (2015–2024) or the official final-report time
(2025, no timestamp in the source); the announced starter and the
inactives proxy only at the inactives time.

## Data coverage and sources (all free, nflverse; no paid source needed)

| Input                                              | Source                                                         | Seasons | as_of                                                                                                     | Gaps and how they are handled                                                                                                                                             |
| -------------------------------------------------- | -------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Schedule, rest days, neutral flag, starting QB ids | `games.csv`                                                    | 1999–   | rest is fixed by the schedule; starters known at the inactives time                                       | none for 2016–2025                                                                                                                                                        |
| QB value                                           | `stats_player_week_<y>.csv` (passing + rushing EPA, dropbacks) | 2013–   | game end (kickoff + 3.5 h)                                                                                | rookies and backups shrink to replacement level                                                                                                                           |
| Injury reports                                     | `injuries_<y>.csv` (final report status per player-week)       | 2015–   | `date_modified` 2015–2024 (median 47–55 h before kickoff); 2025 imputed at the official final-report time | Wed/Thu practice detail not published; the 2025 rule would call 0.61% of rows available at T − 24 h too early (measured on 2022–2024)                                     |
| Player roles, inactives proxy                      | `snap_counts_<y>.csv` + `players.csv` crosswalk                | 2015–   | game end                                                                                                  | the inactives list itself is not published; "no snap in the game" stands in for it at the inactives time only (also catches active-but-unused players, rare for starters) |
| Preseason win totals                               | —                                                              | —       | —                                                                                                         | not available free; the preseason prior is regression to the mean plus the QB adjustment (an offseason QB change shows up at week 1 when the starter is known)            |

A paid source would add daily practice reports and the official
inactives list with timestamps (e.g. SportsDataIO injuries). Not
recommended unless the results below show the injury component carries
signal that the free proxies cannot capture.

## Results (run `adjustments-2026-11-17-18581`, seed 20261116)

Full report: `docs/benchmarks/adjustments-2026-11-17-18581/report.md`
(machine-readable: `run.json` with every fold's Elo choice, penalty,
home-field mode, columns and coefficients).

**Revisions after the first run, recorded.** (1) The bootstrap generator
was broken (see "Statistical correction" below) and was replaced before
any number here was read; (2) the 2024 weekly stats file had been fetched
from an older release without game ids, leaving 2024 QB values empty; (3)
the Elo grid was widened (home 15, carry 0.35) because the first run's
choices sat at its edge — the choices did not move; (4) neutral sites got
their own penalised home column (the brief's "0 or reduced"); (5) v_fix's
strength column was made to earn its place like any other. Everything
below is the second run.

### Walk-forward 2021–2025 (1,420 games; each season fitted on 2016 to the season before)

| Version       | Report time Brier | Δ vs previous [95%]                     | Inactives time Brier | Δ vs previous [95%]                     |
| ------------- | ----------------- | --------------------------------------- | -------------------- | --------------------------------------- |
| v_fix         | 0.2294            | reference                               | 0.2294               | reference                               |
| v_a1          | 0.2239            | −0.0054 [−0.0096, −0.0014]              | 0.2239               | −0.0054 [−0.0096, −0.0014]              |
| v_a2          | 0.2257            | +0.0017 [−0.0002, 0.0038]               | 0.2257               | +0.0017 [−0.0002, 0.0038]               |
| v_a3          | 0.2248            | −0.0009 [−0.0018, −0.0000]              | 0.2227               | −0.0029 [−0.0046, −0.0012]              |
| v_a4          | 0.2245            | −0.0003 [−0.0015, 0.0008]               | 0.2228               | +0.0001 [−0.0012, 0.0013]               |
| v_adjustments | 0.2248            | **vs v_fix −0.0045 [−0.0088, −0.0004]** | 0.2229               | **vs v_fix −0.0064 [−0.0108, −0.0021]** |

v_adjustments vs v_fix, log loss: −0.0085 [−0.0180, 0.0007] (report),
−0.0131 [−0.0230, −0.0037] (inactives). Calibration slope 0.894 [0.725,
1.087] and 0.922 [0.745, 1.106]. By season (inactives time) v_adjustments
beats v_fix in all five: 0.2312 / 0.2418, 0.2289 / 0.2293, 0.2310 /
0.2414, 0.2064 / 0.2151, 0.2172 / 0.2191; at report time in four, with
2025 level (0.2195 / 0.2191). Caveat in v_fix's favour: its D-154 weights
were chosen on 2020–2024, so its 2021–2024 scores are partly in-sample;
2025 is the only season clean for both.

### Against the market, held-out 2025 (284 games, same decision time)

| Version       | Time      | Brier  | Slope [95%]          | Δ Brier vs market [95%]   | 80+ model − actual [95%] |
| ------------- | --------- | ------ | -------------------- | ------------------------- | ------------------------ |
| v_fix         | report    | 0.2191 | 1.085 [0.752, 1.507] | +0.0073 [−0.0047, 0.0196] | −0.142 [−0.234, −0.034]  |
| v_adjustments | report    | 0.2195 | 0.980 [0.675, 1.348] | +0.0077 [−0.0012, 0.0167] | −0.115 [−0.204, −0.007]  |
| v_fix         | inactives | 0.2191 | 1.085 [0.752, 1.507] | +0.0075 [−0.0049, 0.0203] | −0.154 [−0.235, −0.054]  |
| v_adjustments | inactives | 0.2172 | 0.997 [0.703, 1.359] | +0.0056 [−0.0025, 0.0137] | −0.109 [−0.186, −0.006]  |
| market        | T − 1 h   | 0.2116 | 1.008                | —                         | −0.067 [−0.144, 0.035]   |

Both are indistinguishable from the market; neither beats it. The other
three favourite bands include 0 for every version.

### Each workstream

**WS1 team strength — kept.** Elo chosen on training seasons: K 20, home
30, carry 0.5 (ratings regress halfway to 1500 between seasons), margin
multiplier with autocorrelation correction on (the 2021 fold chose K 24,
home 45). Removing it costs +0.0060 [0.0023, 0.0098] (report) and +0.0067
[0.0028, 0.0107] (inactives). The gain is in the early season: v_a1 −
v_fix −0.0165 [−0.0255, −0.0073] in weeks 1–6 (464 games); late season
+0.0035 [−0.0022, 0.0089]. **Update speed:** v_fix is over-confident early
(slope 0.42 [0.01, 0.78] in weeks 1–6, records from a handful of games);
the Elo prior carried from last season fixes it (0.94 [0.59, 1.33]); mid
and late season both are near 1. v_fix's own strength column adds nothing
once Elo is in (coefficient −0.07 / −0.09; removing it −0.0002 [−0.0004,
0.0000]) and is **removed**.

**WS2 home field, rest, travel — home kept (structural), rest and travel
removed.** The home term (0.29–0.30 on the logit, ≈ 7 points of win
probability at even strength) stays under the declared rule, but the data
do not support its refinements: removing the era / neutral-site treatment
in favour of one constant home edge would _improve_ Brier by 0.0016
[−0.0032, 0.0000]; the training seasons mostly chose the fixed mode (the
post-2020 decline is not what wins out of sample); the neutral-site column
shrank to 0.008; on the 32 neutral games v_a2 − v_a1 is +0.0130 [−0.0046,
0.0309]. Team-specific home field: +0.0003 [−0.0006, 0.0013] against the
shared value, rejected. Rest (bye +0.04, rest difference +0.03 per week)
and travel (−0.07 per time zone crossed) have the expected signs and no
out-of-sample value: +0.0001 and +0.0004 (report), −0.0000 and +0.0000
(inactives), all intervals through 0; short-rest games 87, Δ +0.0008
[−0.0057, 0.0069].

**WS3 QB availability — kept, and the largest adjustment.** Removing it
costs +0.0008 [0.0000, 0.0017] at report time and +0.0026 [0.0010, 0.0042]
at the inactives time; in games with a QB change (336 at the inactives
time) v_a3 − v_a2 is −0.0078 [−0.0136, −0.0022]; at report time (83 games,
only injury-driven changes are visible) −0.0049 [−0.0128, 0.0026].
Coefficient 0.045 (report) and 0.074 (inactives) per point of QB value —
the report-time adjustment is blended by status and so carries less.
Empirical play rate of a Questionable incumbent QB: 0.688 (80 cases,
2016–2020); Doubtful has 10 cases, so the 0.20 default applies.

**WS4 other injuries — removed.** Removing the injury load changes Brier
by +0.0003 [−0.0008, 0.0015] (report) and −0.0001 [−0.0013, 0.0012]
(inactives); in heavy-injury games (a team with three or more expected
starters out) +0.0009 [−0.0022, 0.0043] and +0.0001 [−0.0025, 0.0029];
against the market on 2025, v_a4 − v_a3 is +0.0003 and −0.0003, both
through 0. **Said plainly: with free data, non-QB injuries add nothing
beyond team strength and the QB adjustment, at either decision time.**
A starter misses 27.4% of games when listed Questionable (4,521 cases)
and 98.7% when Doubtful (533). A paid injury source is not recommended:
the limiting factor is not the timeliness of the report but that
position-group absences carry little signal once strength and the QB are
in.

### Recommendation

**Replace v_fix with v_adjustments (Elo strength + home field + QB) as the
shadow-mode candidate, scored at the inactives decision time.** It is
better than v_fix out of sample with intervals excluding 0 at both
decision times, better in every walk-forward season at the inactives time,
calibrated (slope intervals include 1 pooled and on 2025), and narrows the
80+ favourite gap from −0.154 to −0.109. By Task 003's promotion rule it
is in the same position as v_fix: every condition holds except the 80+
band, whose interval still excludes 0 on 37 games — re-test when a second
consensus season exists. It does not beat the market; nothing here does.

Making it the live shadow candidate needs production plumbing this task
did not build: live Elo ratings with these parameters (the Task 087
shadow Elo uses K 20, home 55, carry 0.667) and live QB values from the
ESPN injury and stats feeds. That is a separate task.

### Statistical correction (affects Tasks 002 and 003)

The bootstrap's random generator (`seededRandom`, `lib/benchmark/
significance.ts`) computed `s · 1103515245` in floating point; above
2^53 the product loses its low bits, the sequence leaves the integer LCG
after the first step and falls into short cycles (11,460 distinct values
in 200,000 draws). Every bootstrap interval in Tasks 002 and 003 used it.
It is replaced by Mulberry32 (exact 32-bit integer arithmetic), with
uniformity and pinned-value tests. Tasks 002 and 003 were re-run
(`2026-11-17-95852c99`, `2026-11-17-ad781f4c`,
`favourites-2026-11-17-18581`): **no verdict changed**; intervals are
corrected in their docs. The same generator still exists in four modules
outside this task (`lib/forecast/confidence.ts`, `confidence-fit.ts`,
`team-strength/shadow-report.ts`, `team-strength/replay-lib.ts`) — a
separate fix.

## Success criteria

- [x] Each adjustment implemented, versioned and scored, with intervals,
      for incremental value and skill against the market.
- [ ] `v_adjustments` equal to or better than `v_fix` on Brier and log loss
      on held-out seasons, calibrated (slope interval includes 1;
      favourite bands unbiased) — better on Brier and log loss, slope
      interval includes 1; **the 80+ band still excludes 0** (narrower gap
      than v_fix).
- [x] Improvement shown in the segments each adjustment targets (early
      season for WS1, QB-change games for WS3; WS2 and WS4 showed none and
      were removed).
- [x] Ablation shows each component's contribution; components that did
      not help removed, with the reason.
- [x] No look-ahead leakage, proven by tests.

## Failure conditions

- Injury or QB information used before it was public — guarded by the
  as_of filters and tests (`injuries.test.ts`, `qb.test.ts`,
  `injury-load.test.ts`, `elo-stream.test.ts`, `adj-models.test.ts`).
- QB value counted twice — the adjustment is expected starter minus the
  starters behind the rating; same starter gives exactly 0 (tested).
- Tuning on test seasons — every choice inside a fold reads its training
  seasons only; `assertNoTestInTrain` refuses the rest (tested).
- A component kept without out-of-sample evidence — the keep rule.
- Undoing Task 003 — the favourite bands and slope are reported for
  every version.
- A paid data source integrated without approval — none used.

## Edge cases

- Late QB scratches: the report-time forecast keeps the incumbent; the
  inactives-time forecast sees the announced starter. Questionable QBs
  who play: blended by the empirical play rate. Mid-game QB changes: the
  pre-game forecast is fixed. Rookies and backups: shrink to
  replacement. Returns from injured reserve: the baseline is the last
  four starters, so a starter's return is a positive adjustment.
- Flexed and rescheduled games: rest comes from the played dates.
  International and neutral sites: home field and travel 0. Consecutive
  road games and bye timing: through the rest features. 17-game seasons:
  week ranges, not counts. Older seasons without injury timestamps: none
  in 2015–2024; 2025 uses the official rule.

## Checklist

### Workstream 1 — team strength

- [x] Walk-forward Elo stream (finals known 3.5 h after kickoff; MOV with autocorrelation correction; carry between seasons) — tests
- [x] Grid over K, home, carry, MOV chosen on training seasons
- [x] Results, favourite-band re-check, calibration by season stage

### Workstream 2 — home field and rest

- [x] Neutral-site rule, era modes, rest and travel features — tests
- [x] Results, team-specific home field experiment

### Workstream 3 — QB availability

- [x] QB value (shrunk EPA per dropback), expected starter, status blend, double-counting guard — tests
- [x] Results, QB-change segment

### Workstream 4 — other injuries

- [x] Report rows with as_of, starter roles from snaps, positional groups, OL cluster — tests
- [x] Results, heavy-injury segment, skill against the market

### Combined

- [x] Ablation, keep rule, v_adjustments, recommendation
