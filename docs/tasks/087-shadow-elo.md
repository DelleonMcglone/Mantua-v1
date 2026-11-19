# Task 087 — Elo in shadow mode, with promotion criteria declared first

Owner decision, 2026-11-03: merge the validation (#182), **enable Elo in
shadow mode**, and keep the legacy model as the production baseline until
prospective evaluation justifies promotion. Five requirements were set;
this task maps to them one by one. Prompt history
`2026-11-03-team-strength.md`; decision D-134.

## 1. Shadow mode — both models run, nothing user-facing changes

`lib/forecast/team-strength/shadow-elo.ts`, hooked into the live tick
(`routes/cron-live-sync.ts`) behind `TEAM_STRENGTH_MODEL_ENABLED=1`, NFL
only, never on delayed data. Each tick computes Elo ratings from the
committed 2026 seed updated by this season's regular-season finals in the
canonical events table (kickoff order, preseason excluded, teams with no
final yet keep their seed) and writes a home-win forecast for every
scheduled game at two checkpoints: the first tick inside 24 hours and the
first inside 1 hour of kickoff — the same checkpoints the market
observations use (D-128). The legacy model keeps producing every number
the product shows; the analysis response still carries
`teamStrengthCandidateHomeBps: null` because shadow rows live in the
ledger, not in the request path. Trading reads nothing new.

Task 103 (2026-11-05, D-142): at the same tick, for exactly the
(game, checkpoint) rows the shadow recorder wrote, the legacy estimator
is run once for the home side and its view is appended under source
`checkpoint` (`lib/forecast/legacy-checkpoint.ts`), so the two models are
compared on equal information. Same guard, no new flag.

## 2. Immutable forecasts with lineage

Each shadow forecast is an append-only `forecasts` row (the table refuses
updates and deletes): `source: "shadow_elo"`, `modelVersion`
`elo-shadow-k28-h35-c0.5-elo-seed-2026.1`, `outcomeIndex 0`, the feed's
line at that moment as `referenceBookBps`, `afterKickoff: false`, and an
`inputsSnapshot` with the checkpoint, hours to kickoff, the computation
time, both ratings, the home points, the seed version, how many finals
were used and the latest one's date, and the raw moneylines the feed
carried. The seed module `elo-seed-2026.ts` states its own provenance:
nflverse schedules (file hash), seasons 2022–2025 chained with K 28,
home 35, MOV on, carry 0.5, generated offline, never recomputed live.

**On lineage, as the owner noted:** the leakage sentinel in Task 086 is a
positive control, not a proof. The shadow path's inputs are: finals from
the events table dated before the tick (kickoff timestamp, status final),
and a seed computed from prior seasons only. Those are the only two
inputs, both timestamped, and the snapshot records which were used.

## 3. Calibration monitoring

`/api/calibration.shadow[]` (`lib/forecast/team-strength/shadow-report.ts`):
for each shadow model version, the latest settled checkpoint per game is
paired with the legacy model's latest pregame view of the same game (home
perspective). It reports rows, settled, paired, rows by checkpoint, Brier
and log loss for shadow, legacy and the feed line on the same games, the
paired Brier difference with a seeded 95% bootstrap interval,
favourite-band calibration (by the feed's line), and home-favourite /
home-underdog subgroups. Re-computed on every read as the ledger grows.

Task 088 (2026-11-04) adds, per pair, when the two views were formed and
the gap between them, an `alignment` summary per checkpoint against the
declared windows (t24 ± 6 h, t1 ± 2 h, `shadow-alignment.ts`), and
`promotionAligned`: the same criteria judged on the equal-information
pairs only. The best-available block above is unchanged.

Task 090 (2026-11-04, D-137): the legacy sections of the same report
(`all`, slices, `homeGap`, `clv`, `tradeSimulation`, `hitl`, `readiness`)
read non-shadow rows only; `totals.shadowRows` counts the shadow rows.

Task 103 (2026-11-05, D-142): the pairing prefers the `checkpoint` row of
the same (game, checkpoint) and falls back to the latest legacy view of
any source. `checkpoint` rows join `shadow_elo` in `EVALUATION_SOURCES`:
out of every legacy section and out of the edge qualifier's calibration
count; `totals.checkpointRows` counts them.

## 4. Market disagreement analysis

The same report buckets paired games by |shadow − closing| and shows how
often the shadow's side beat the closing line's side, with Brier for both.
The closing line is the last pre-kickoff observation (Task 081). Only
executable pool quotes could make this a trading claim; the feed line is a
reference.

## 5. Promotion criteria, declared before the sample (D-134)

`promotion-criteria.ts`, version `2026-11-03.1`:

| Criterion                                               | Threshold                         |
| ------------------------------------------------------- | --------------------------------- | ------------ | --------------- |
| Paired settled pregame games                            | ≥ 120                             |
| Brier improvement, legacy − shadow                      | ≥ 0.005                           |
| 95% bootstrap interval of the paired difference         | excludes zero                     |
| Log loss                                                | shadow no worse than legacy       |
| Subgroups (home/away × favourite/underdog), n ≥ 20 each | shadow worse by no more than 0.01 |
| Calibration error (mean                                 | predicted − observed              | across bins) | shadow ≤ legacy |

The report prints each line's observed value and status. All must hold
before promotion is proposed; the thresholds are not revisited after
looking at the sample. 120 paired games is roughly the remainder of the
2026 regular season.

Task 106 (2026-11-05, D-134 amendment, version `2026-11-05.1`): the
thresholds are unchanged and the sample is read at two pre-declared
looks — 120 paired games is a checkpoint (criteria printed, nothing
decided) and 260 (about the end of 2027 week 8) decides. The status
carries `look` and `promotable` beside `allMet`; the scorecard prints
the look and whether promotion is proposed.

## Tests

`shadow-elo.test.ts` (checkpoints; row provenance; one row per
checkpoint; unknown team → no row; seed covers 32 canonical keys),
`shadow-report.test.ts` (pairing to the latest settled checkpoint and the
legacy view; Brier/log loss hand-checked; bands, subgroups, disagreement;
criteria statuses). Existing suites green.

## Operating notes

- Flag set in Vercel production after merge; first rows land at the first
  tick inside 24 h of the next kickoff.
- `npm run team-strength:replay` and `npm run team-strength:validate`
  remain the offline evaluators.
- To stop shadow mode: unset the flag. Rows already written stay (the
  ledger is append-only) and keep being scored.

## Erratum (2026-11-17): bootstrap random generator

The seeded generator behind this task's bootstrap intervals,
`(s · 1103515245 + 12345) mod 2^31` computed in floating point, exceeds
2^53, drifts off the integer sequence after one step and falls into short
cycles (11,460 distinct values in 200,000 draws), so its intervals were
too narrow and lopsided. It is replaced by an exact 32-bit generator
(`server/src/lib/forecast/seeded-random.ts`, Mulberry32), keeping the
same seed. Point estimates are unchanged. The shadow report's paired Brier interval (`pairedBrierCi95`, read by the promotion criteria) now comes from the corrected generator; it reads the production ledger, so the corrected interval appears on `/api/calibration` after the next deploy rather than here.
