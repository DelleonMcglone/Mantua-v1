# Task 086 — Five validations after the team-strength foundation

Owner, 2026-11-03: validate favourite calibration, the preseason prior's
contribution, directional bias, out-of-sample persistence across seasons,
and trading relevance — "the priority is a stronger independent estimate
of team quality, not agreement with sportsbooks". Script:
`npm run team-strength:validate -- pbpDir=<dir>`; shared plumbing moved to
`lib/forecast/team-strength/replay-lib.ts` so the replay and the
validation run the same code. Offline only; nothing in production changed.

The 2026 holdout now holds 120 decided games (one more final landed since
Task 085); the replay's numbers moved by under 0.002 and its conclusions
are unchanged.

## 1. Favourite calibration (2026 weeks 1–8, by closing-line band)

| Market band | n   | Home won | Market mean | Legacy mean | Elo mean | Eff. mean |
| ----------- | --- | -------- | ----------- | ----------- | -------- | --------- |
| 0–35%       | 14  | 0.14     | 0.29        | **0.44**    | 0.35     | 0.42      |
| 35–45%      | 23  | 0.39     | 0.41        | 0.49        | 0.45     | 0.48      |
| 45–55%      | 17  | 0.53     | 0.51        | 0.51        | 0.51     | 0.52      |
| 55–65%      | 27  | 0.63     | 0.60        | **0.50**    | 0.57     | 0.57      |
| 65–75%      | 23  | 0.65     | 0.71        | **0.57**    | 0.67     | 0.64      |
| 75–100%     | 16  | 0.63     | 0.80        | **0.63**    | 0.76     | 0.74      |

The legacy model is flat: it gives 44% to home teams the market has at
29% (who won 14%) and 63% to home teams the market has at 80%. Elo tracks
the market's means within 1–5 points without seeing them. One caveat the
same table shows: in the 75–100% band the market itself ran hot this
season (0.80 priced, 0.63 won), and there the flat legacy model scores
best. That is the market being wrong on a small band, not the legacy
model being right for a reason.

## 2. What the preseason prior adds

| Model                                                           | Brier      | Δ vs legacy [95%]          |
| --------------------------------------------------------------- | ---------- | -------------------------- |
| Legacy (venue + record + form)                                  | 0.2409     | —                          |
| Preseason prior alone (regressed 2025 Elo, no in-season update) | 0.2308     | −0.0101 [−0.0368, +0.0156] |
| Legacy + prior, log-odds blend, weight chosen on 2025           | 0.2409     | 0 (2025 chose legacy-only) |
| Elo (prior + in-season updates)                                 | **0.2288** | −0.0121 [−0.0289, +0.0062] |
| Efficiency (prior + adjusted EPA)                               | 0.2338     | −0.0071 [−0.0219, +0.0083] |

The prior alone beats record-and-form in 2026 — and would have hurt in
2025 (0.2422 vs 0.2227), which is why a weight chosen honestly on 2025
keeps the legacy model as it is. The prior is not a free add-on; it only
helps when it is kept current by in-season updates. That combination is
Elo.

## 3. Directional bias (by closing line)

| Group          | n   | Won  | Market mean | Legacy mean | Elo mean |
| -------------- | --- | ---- | ----------- | ----------- | -------- |
| Home favourite | 76  | 0.63 | 0.66        | 0.55        | 0.64     |
| Away favourite | 44  | 0.68 | 0.62        | 0.53        | 0.58     |
| Home underdog  | 44  | 0.32 | 0.38        | 0.47        | 0.42     |
| Away underdog  | 76  | 0.37 | 0.34        | 0.45        | 0.36     |

Mean probability given to the market favourite: legacy **0.546**, Elo
0.619, efficiency 0.596, market 0.648; market favourites won 0.650. The
legacy model under-rates favourites by about ten points whether they are
home (0.55 vs 0.63 won) or away (0.53 vs 0.68 won). **The problem is
favourite underestimation, not a home-field bias.** The home residual
confirms it: legacy +0.007, unbiased on average.

## 4. Out-of-sample persistence and a leakage sentinel

| Holdout season | n   | Legacy | Prior only | **Elo**    | Efficiency                | Closing | Δ Elo − legacy [95%]           |
| -------------- | --- | ------ | ---------- | ---------- | ------------------------- | ------- | ------------------------------ |
| 2024           | 272 | 0.2217 | 0.2387     | **0.2098** | 0.2203 (one train season) | 0.2002  | **−0.0119 [−0.0226, −0.0020]** |
| 2025           | 271 | 0.2227 | 0.2422     | 0.2226     | 0.2317                    | 0.2121  | −0.0001 [−0.0122, +0.0098]     |
| 2026 wk 1–8    | 120 | 0.2409 | 0.2308     | **0.2288** | 0.2338                    | 0.2270  | −0.0121 [−0.0289, +0.0062]     |

Three seasons, three chains seeded only from the season before: Elo is
never worse than the legacy model, better in two of three, and in 2024
the interval excludes zero on 272 games. The efficiency candidate is
mixed (≈ legacy, worse, better). Leakage sentinel: seeding 2026 from its
own final ratings — illegal — scores 0.2116 against the honest 0.2288, so
the honest path demonstrably does not see the future.

## 5. Trading relevance

| Model      | gap to market | n   | model side beat market side | Δ Brier (model − market) [95%] |
| ---------- | ------------- | --- | --------------------------- | ------------------------------ |
| Legacy     | 10–20 pts     | 56  | 20/56 (36%)                 | +0.0248 [−0.0154, +0.0575]     |
| Legacy     | 20+ pts       | 16  | 5/16 (31%)                  | +0.0251                        |
| Elo        | 10–20 pts     | 39  | 20/39 (51%)                 | +0.0014 [−0.0452, +0.0466]     |
| Elo        | 20+ pts       | 2   | 1/2                         | —                              |
| Efficiency | 10–20 pts     | 38  | 13/38 (34%)                 | +0.0142                        |

Where the legacy model disagrees with the market by more than ten points,
the market's side wins about two-thirds of the time. After the
team-strength correction the large disagreements mostly disappear (Elo has
two games above 20 points against the legacy model's sixteen) and the
ones that remain are coin flips with Δ ≈ 0. **Disagreement is not value
in any model here**, and the correction removes false disagreement rather
than creating true edge. That is the right outcome for the stated
priority: a better estimate of team quality, judged against results.

## What this changes in the recommendation

Nothing about production: still off, still awaiting approval. The
evidence for shadow-mode Elo is stronger than in Task 085 — three
seasons, never worse, one interval clear of zero — and the mechanism is
now attributed: favourite underestimation from under-separated teams, not
venue. The efficiency candidate stays an experiment.

## Erratum (2026-11-17): bootstrap random generator

The seeded generator behind this task's bootstrap intervals,
`(s · 1103515245 + 12345) mod 2^31` computed in floating point, exceeds
2^53, drifts off the integer sequence after one step and falls into short
cycles (11,460 distinct values in 200,000 draws), so its intervals were
too narrow and lopsided. It is replaced by an exact 32-bit generator
(`server/src/lib/forecast/seeded-random.ts`, Mulberry32), keeping the
same seed. Point estimates are unchanged. Re-running `team-strength:validate` with both generators on the same code (main at 70502bf) moves only the intervals, and no interval changes whether it excludes 0; for example Elo minus legacy on 2026 weeks 1–8 is −0.0131 [−0.0342, 0.0003] with the old generator and −0.0131 [−0.0277, 0.0027] with the new one. Every conclusion above stands.
