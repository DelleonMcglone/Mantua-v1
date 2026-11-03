# Task 085 — NFL team-strength foundation: audit, two candidates, chronological replay

Owner brief, 2026-11-03 ("Mantua NFL Team Strength Foundation"; prompt
history `2026-11-03-team-strength.md`). **Offline only. No production
forecast, pricing or trading change. Stops here for founder approval.**

## A. Audit and data inventory

**Existing code reused (not rebuilt):**

| Concern                                       | Path                                                          | Tests                                    |
| --------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------- |
| Legacy independent estimator and attribution  | `server/src/lib/agent/sports-intelligence.ts`                 | `sports-intelligence*.test.ts` (4 files) |
| Leakage-safe replay, weight overrides         | `server/src/lib/forecast/reconstruct.ts`                      | `reconstruct.test.ts`                    |
| Elo candidate (from Task 083)                 | `server/src/lib/forecast/elo.ts`                              | `elo.test.ts`                            |
| nflverse schedule + closing lines             | `server/src/lib/forecast/nflverse.ts`                         | `nflverse.test.ts`                       |
| Odds conversion, no-vig                       | `server/src/lib/sports/espn-odds.ts`                          | `espn-odds.test.ts`                      |
| Market-anchored calibration grid              | `server/src/lib/forecast/calibration-blend.ts`                | `calibration-blend.test.ts`              |
| Ledger, outcomes, scoring, home gap, CLV, sim | `server/src/lib/forecast/{scoring,home-gap,clv,trade-sim}.ts` | each has a test                          |
| Injury semantics (D-124, D-127, D-132)        | `sports-intelligence.ts`, `roster-rules.ts`, `ingest.ts`      | preserved; untouched here                |

**Data availability (verified 2026-11-03, not assumed):**

| Source                               | Fields                                                                        | Coverage                                                                                | Point-in-time                                                                                                                                         | Licence/cost                                                                 |
| ------------------------------------ | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| nflverse `games.csv`                 | schedule, scores, closing moneylines, spread, neutral-site flag, ESPN id      | 1999–2026; 2024 and 2025 complete (272 games each, all with lines); 2026 through week 8 | closing line only, no timestamp; game date is Eastern                                                                                                 | free; terms not found at the checked URLs — internal evaluation only (D-129) |
| nflverse `play_by_play_YYYY.csv.gz`  | per-play EPA, success, pass/run, teams, game date, season type                | 2024 (99 MB), 2025 (98 MB), 2026 to week 8 (42 MB), refreshed 2026-11-02                | derived from completed games; usable from a game's end; no publication clock, so `sourcePublishedAt` is null and availability is bounded by game date | free, same terms caveat                                                      |
| Sportradar / ESPN (production feeds) | schedule, scores, injuries, one book's line; play-by-play for live games only | from ingestion dates (2026 season)                                                      | timestamped from 2026-10-29 (observations)                                                                                                            | existing                                                                     |
| Mantua ledger                        | forecasts, outcomes, observations                                             | from 2026-10-29                                                                         | yes                                                                                                                                                   | —                                                                            |

No pregame team statistics feed exists in production; the efficiency
candidate's inputs are **not ingested**, so it can run offline only until
a source decision. No new dependency, subscription or migration was added.

**Architecture note.** A candidate plugs in beside the baseline, never
instead of it: `buildSnapshot` (point-in-time features) → a candidate
(`elo.ts` or `efficiency-model.ts`) → a probability that the analysis
would carry as `probabilities.teamStrengthCandidateHomeBps` (today null,
with `teamStrengthStatus` saying why). `tradeFairHomeBps` stays the legacy
independent number by decision; `calibratedHomeBps` stays null (D-130).
Flag `TEAM_STRENGTH_MODEL_ENABLED` exists and is unset; "1" is reserved
for shadow mode once inputs are ingested and only changes that one
labelled field.

## B. Snapshot (`lib/forecast/team-strength/snapshot.ts`)

`TeamStrengthSnapshot`: team, opponent, season, week, seasonType,
`asOfDate`, source, `sourcePublishedAt` (null — honest), ingestedAt,
`featureVersion` (`team-strength-2026-11-03.1`), prior rating, games,
plays, raw and opponent-adjusted offence/defence EPA per play, success
rate, strength of schedule from opponents' **prior** ratings, and
`missingness` (no prior, no games before cutoff, fewer than 4 games,
opponent prior missing). Only regular-season lines dated strictly before
the cutoff are used. Opponent adjustment: five deterministic passes of
offence = mean(EPA − opponent's adjusted defence), defence mirrored, shrunk
by phantom plays. Tests pin: a game cannot affect its own snapshot; a
later week never reaches an earlier forecast; preseason excluded; SOS from
priors only; determinism and version.

## C. Candidates (no market input anywhere)

- **Candidate 1 — Elo.** `E = 1/(1+10^(−(Rh+H−Ra)/400))`, update
  `K·m·(S−E)` with the margin multiplier `ln(|margin|+1)·2.2/(0.001·diff+2.2)`,
  ties S = 0.5, neutral site H = 0, seasons seeded from the previous
  season's end ratings regressed toward 1500 by `carry`. Grid on 2025:
  K ∈ {12, 20, 28}, H ∈ {35, 55, 75}, carry ∈ {0.5, ⅔, 0.8}. Selected:
  **K 28, H 35, carry 0.5** (validation Brier 0.2226).
- **Candidate 2 — opponent-adjusted efficiency.** Expected home margin =
  β_off·ΔadjOff + β_def·ΔadjDef + β_prior·Δprior/25 + h·home, ridge least
  squares on training games; win probability = logistic(margin/σ), σ by
  training log loss. Grid on 2025: λ ∈ {0.1, 1, 10}, prior plays ∈ {150,
  300, 600}. Selected **λ 0.1, 150 plays** (validation Brier 0.2344);
  refit on 2024+2025: β_off 41.1, β_def 27.0, β_prior 0.42, **home 1.93
  points**, σ 8.
- **Predeclared combination:** the mean of the two, no fitted weight.

## D. Replay (`npm run team-strength:replay`)

Train 2024 → select on 2025 → one evaluation on 2026 weeks 1–8 (119
decided games). Only the closing line exists historically, so there is no
24 h / 1 h checkpoint before 2026-10-29; those checkpoints are reported as
unavailable rather than synthesised. Determinism: the script is pure given
its inputs and a fixed bootstrap seed.

## E. Results

### Holdout, 2026 weeks 1–8 (n 119) — Brier, lower is better

| Model                                    | Brier      | Log loss | Accuracy | Home residual | Δ vs legacy [95% bootstrap]    | Δ vs closing [95%]         |
| ---------------------------------------- | ---------- | -------- | -------- | ------------- | ------------------------------ | -------------------------- |
| Legacy independent (venue, record, form) | 0.2413     | 0.6749   | 0.598    | +0.004        | —                              | +0.0154 [−0.0118, +0.0371] |
| **Candidate 1 — Elo**                    | **0.2276** | 0.6444   | 0.639    | +0.038        | **−0.0137 [−0.0289, +0.0047]** | +0.0017 [−0.0171, +0.0150] |
| Candidate 2 — efficiency                 | 0.2327     | 0.6563   | 0.605    | +0.044        | −0.0086 [−0.0254, +0.0113]     | +0.0068 [−0.0113, +0.0230] |
| Combination (mean)                       | 0.2283     | 0.6468   | 0.630    | +0.041        | −0.0130 [−0.0275, +0.0050]     | +0.0024 [−0.0140, +0.0160] |
| Closing no-vig line                      | 0.2259     | 0.6457   | 0.655    | +0.040        | −0.0154 [−0.0367, +0.0119]     | —                          |

### Validation, 2025 (n 271, the selection set)

| Model                                  | Brier  | Δ vs legacy [95%]          | Δ vs closing [95%]         |
| -------------------------------------- | ------ | -------------------------- | -------------------------- |
| Legacy independent                     | 0.2227 | —                          | +0.0106 [−0.0020, +0.0235] |
| Candidate 1 — Elo                      | 0.2226 | −0.0002 [−0.0121, +0.0097] | +0.0104 [+0.0018, +0.0199] |
| Candidate 2 — efficiency (fit on 2024) | 0.2344 | +0.0117 [−0.0006, +0.0235] | +0.0222 [+0.0125, +0.0342] |
| Closing line                           | 0.2121 | −0.0106                    | —                          |

### Ablations, 2026 holdout (Δ Brier vs the full candidate)

| Ablation                                           | Brier  | Δ [95%]                        |
| -------------------------------------------------- | ------ | ------------------------------ |
| Candidate 2 without preseason prior                | 0.2422 | **+0.0096 [+0.0026, +0.0165]** |
| Candidate 2 without opponent adjustment (raw EPA)  | 0.2428 | +0.0101 [−0.0020, +0.0240]     |
| Candidate 2 without efficiency (prior + home only) | 0.2313 | −0.0014 [−0.0226, +0.0146]     |
| Candidate 2 without home term                      | 0.2326 | −0.0001 [−0.0099, +0.0093]     |
| Candidate 1 without seed (1500 for all)            | 0.2422 | +0.0147 [−0.0003, +0.0279]     |
| Candidate 1 without home term                      | 0.2275 | −0.0001 [−0.0091, +0.0086]     |
| Candidate 1 without MOV multiplier                 | 0.2257 | −0.0019 [−0.0103, +0.0049]     |

Not applicable: point differential, record/form and injury ablations live
in the legacy model (Tasks 079 and 083).

### Market-anchored path (separate; book-only is the baseline)

Chronological half split on the 2026 holdout (59 / 60 pairs): adding the
legacy model to the book never helps (w = 0 best, 0.2208). Adding
Candidate 2 at w = 0.3 gives 0.2199 vs 0.2208; the combination the same.
An improvement of 0.0009 on 60 pairs is inside noise and is reported, not
acted on.

CLV and trade simulation: not run — no timestamped pregame observations
exist for these seasons and no executable pool quotes (Task 083's
sections cover the live ledger).

## F. Attribution

- **What carries the information:** the preseason prior. Removing it from
  Candidate 2 is the one ablation whose interval excludes zero
  (+0.0096 [+0.0026, +0.0165]); removing the seed from Elo costs +0.0147.
  Opponent adjustment helps on the point estimate (+0.0101 without it) but
  the interval includes zero. The home term, in either candidate, has no
  measurable effect on Brier at these sample sizes (the fitted home
  advantage is 1.93 points, consistent with the era, and it changes the
  home residual by 0.05 while leaving accuracy alone).
- **Seattle–Chicago (Mon 2026-11-02 20:15 EST, home Seattle; cutoff
  2026-11-02, games through week 8):** the legacy model read 36.7% (now
  38.7% after D-132) against a 60.4% feed line. Computed with the selected
  hyperparameters and pregame data only:

  | Candidate                     | Seattle home probability | What drove it                                                                                                              |
  | ----------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
  | Elo (K 28, H 35, carry 0.5)   | **62.1%**                | ratings SEA 1645 vs CHI 1594 after week 8; seed from 2025 SEA 1624 vs CHI 1529                                             |
  | Efficiency (λ 0.1, 150 plays) | **60.7%**                | SEA adjusted defence −0.099 EPA/play allowed vs CHI +0.014; CHI adjusted offence +0.050 vs SEA −0.026; prior gap 3.8 units |

  Both snapshots had 7 games, no missingness. The persisted legacy
  attribution shows its gap came from record (−333), form (−500) and
  injuries (−750, since corrected) against +250 venue: a 4-3 team cannot
  out-rank a 5-2 team in a record-only model, and nothing in it could see
  Seattle's defence or its prior-season strength. That is the proven cause
  of the discrepancy. That the candidates agree with Kalshi and Polymarket
  on this game is one observation, not validation; the holdout tables
  above are the evidence, and they say "not yet".

- **November 1 home discount:** the legacy model's home residual on the
  holdout is +0.004 (unbiased on average) while the candidates and the
  market sit at +0.04; the discount the owner saw on one slate is a
  record-and-form artefact on that slate, not a systematic venue bias —
  consistent with Task 083's finding that raising home advantage hurts.

## G. Safety

Leakage tests (own game, later week, preseason, cutoff), neutral-site
tests, missing-input fallbacks named in output, determinism, feature and
model versions. Existing injury logic and ledger invariants untouched;
legacy estimator tests unchanged and green. Flag off; no request-path
computation; no schema migration; no new dependency.

## H. Recommendation

**Gather more data in shadow, do not enable.** Candidate 1 (Elo with a
regressed prior-season seed) is the only candidate that is never worse
than the legacy model across both seasons (−0.0002 in 2025, −0.0137 in 2026) and is within noise of the closing line in 2026 — but neither
interval excludes zero, and 2025 shows no gain at all. Candidate 2 is
worse than legacy in 2025 and better in 2026: mixed. The brief's bar
("consistent, material improvement beyond uncertainty") is not met.

Proposed next step for approval: shadow-mode Elo, computed from the
events table (which already holds the finals) seeded from the 2025
nflverse schedule, written to the ledger as a separate source so it is
scored against outcomes and the 1-hour line through the rest of 2026 —
then decide on a third season of evidence. The efficiency candidate
needs play-by-play ingestion (a new data dependency) before it can
shadow; that is a source decision for the owner. No weight, pricing or
trading change is proposed.
