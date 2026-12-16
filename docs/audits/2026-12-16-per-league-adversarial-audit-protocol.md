# Per-league shadow models: adversarial audit protocol (pre-registered)

Requested by the owner on 2026-12-16 as an independent validation exercise, not a model improvement. The aim is to **falsify** the claim that a Mantua per-league model adds predictive information beyond the market.

This file is committed **before** the audit script below is run on production data. The commit time is the pre-registration time.

**Disclosed before registration.** The auditor had already seen the output of the existing read-only `schedule-elo-report` run 49712614631 (2026-12-16 03:45Z). At that time it showed 0 prospective scored games in every league, and backtest summary numbers (Brier and ECE, with at most 20 paired games per league). Those backtest numbers are therefore not unseen. They are evidence only and are never used for a classification.

## Scope

- The per-league Elo models `elo-league-v1-<league>-…` (`server/src/lib/forecast/schedule-elo/`) for the 16 schedule leagues other than the NFL: NBA, WNBA, MLB, NHL, college football, men's and women's college basketball, MLS, EPL, La Liga, Bundesliga, Serie A, Ligue 1, Liga MX, Champions League, Europa League. Each one is evaluated on its own and never pooled.
- The NFL: no new test. Its models were tested under D-153 to D-163. The vault is spent (Task 007), and it is not reused here. The NFL section reports the recorded evidence only.
- The Mantua score (D-181): how the word "edge" is used.

## Restrictions

Read-only. No forecast, model, weight, promotion rule (`schedule-shadow-rule-v1`), lifecycle slot, switch or kill switch is changed. No holdout is reused. Where point-in-time history does not exist, the limitation is reported and no history is reconstructed. Remediation is recommended only, never applied.

## Data

- Prospective: forecast-ledger rows with source `shadow_league`, at the 24-hour checkpoint (the promotion test's checkpoint). The 1-hour checkpoint is secondary. The reference is the sportsbook line stored at the same moment (`reference_book_bps`), so the comparison is **contemporaneous**.
- Backtest (evidence only): a walk-forward over the stored finals in `events` (`backtestLeague`). Its line is `events.line_*`, the **last line read before the start**, so it is close to the closing line. It is labelled "near-close", never "at forecast time".
- Not available, and not reconstructed: opening lines (the store keeps only the last read), multi-book consensus (one book, as the feed names it), and lines before 2026-12-15 (migration 0075).

## Leakage and integrity checks (declared now)

- L1: every shadow row was created before its game's recorded start and before its game's current start.
- L2: the ratings' `latestFinalAt` in the snapshot is earlier than the row's `created_at`.
- L3: replay. Re-rate the league from finals that started at or before `created_at` and compare with the recorded forecast. A difference is explained only by finals stored after the forecast (data lag). Any other difference is a defect.
- L4: in the backtest, every stored line was last read before its game started (`line_at` < `starts_at`).
- L5: shadow rows whose game was rescheduled, postponed or cancelled after the row was written (`schedule_changes`).
- L6: soccer games that went to extra time (`final_detail` AET or Pens). Markets settle on 90 minutes, but the stored score can include extra time.
- L7: duplicate rows per game, checkpoint and outcome.
- L8: score corrections. `events` overwrites a score and keeps no history, so point-in-time scores cannot be checked. This is reported as a limitation.

A league with a confirmed L1, L2, L3 or L7 defect in its prospective rows is **Not eligible for evaluation** until the defect is fixed.

## Metrics (per league; prospective and backtest reported apart)

- Multi-class Brier (as in the rule), and Brier skill against the line: 1 − Brier(model) / Brier(line), on paired games.
- Log loss (probability floored at 1e-6). Two-way games that ended level are left out of the log loss and the binary metrics.
- Home-win calibration: intercept and slope of a logistic fit of the result on logit(p), the ECE over ten equal bins, and a reliability table (n, mean p, observed share per bin).
- Favourite and underdog bias: the mean probability given to the model's favourite minus the favourite's observed win share. The same for the line.
- Baselines: uniform (½, or ⅓ in soccer); the league's rolling base rate from earlier games only (Laplace-smoothed); and the line where one is stored.
- Uncertainty: a **day-clustered** bootstrap (games resampled by UTC start date), 2,000 resamples, seed 20261216, 95% percentile intervals. The game-level bootstrap of the existing rule is reported next to it.
- Multiple testing: a one-sided bootstrap p-value for "model Brier < line Brier" per league, Holm-adjusted across the 16 leagues at family-wise α = 0.05.

## Classification (prospective 24-hour rows only)

1. **Not eligible for evaluation**: an L1, L2, L3 or L7 defect, as above.
2. **Inconclusive**: fewer than 300 paired, settled games. This is the existing rule's own minimum, which the audit does not change. The direction and interval are shown as interim evidence and are never a verdict.
3. **Validated** (predictive only): at least 300 paired games, the Holm-adjusted p < 0.05 with the day-clustered interval for model − line Brier entirely below zero, home ECE ≤ 0.03, and a calibration slope whose 95% interval contains 1.
4. **Failed**: at least 300 paired games and any condition of 3 not met.

"Validated" would only make a league eligible for an economic test and for the owner's decision. It promotes nothing.

## Economic validity

This is assessed only for a Validated league. It would need recorded fills, spreads and depth on that league's markets (Tasks 016 to 018). Where none exist, it is reported as not assessable. Predictive accuracy and profitability are never inferred from each other.

## Mantua score (D-181)

Find each place "edge" is shown or said for the Mantua score. Decide whether it is a validated advantage (which would need a pass under D-163 or D-179) or a model minus market disagreement. Recommend wording. Nothing is changed.
