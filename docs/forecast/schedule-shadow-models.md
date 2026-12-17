# Schedule leagues: forecasting models in shadow

Owner, 2026-12-15: build a forecasting model for every league and market, shadow first (D-163 kept). Pages and chat show facts and odds (the sportsbook line, and the Mantua market price where a market is open). No league's model number is shown, used for a pick or traded on until it passes the rule below and the owner promotes it.

## The model

`server/src/lib/forecast/schedule-elo/model.ts`, version `elo-league-v1-<league>-k…-h…-c…-m…[-d…]` (every setting is in the version string).

- Elo per league from the stored finals of that league (`events`, provider `espn`, preseason games left out), using the NFL experiment's formulas (`lib/forecast/elo.ts`): expected home score from the rating gap plus home advantage, margin-of-victory multiplier, and the rating used for a game is the one before it.
- A team returning from more than 60 days without a game is pulled toward the mean (share `carry` kept). That is how a new season starts, without relying on season labels.
- Soccer has a third result: P(draw) = D · 4E(1−E), largest between equal sides; P(home) = E − ½P(draw). The draw share D is 0.26.
- A side with fewer than `minGames` finals on record gets no forecast. No number is invented.

The settings were set before any result was looked at, from published sport-by-sport Elo practice. They are not fit to Mantua's data, and changing one is a new version.

| Leagues                                                              |   K | Home | Carry | Min games | Draw |
| -------------------------------------------------------------------- | --: | ---: | ----: | --------: | ---: |
| NBA                                                                  |  20 |  100 |  0.75 |        10 |      |
| WNBA                                                                 |  20 |   80 |  0.75 |         8 |      |
| MLB                                                                  |   4 |   24 |  0.67 |        15 |      |
| NHL                                                                  |   6 |   35 |  0.70 |        10 |      |
| College football                                                     |  25 |   55 |  0.60 |         5 |      |
| College basketball (men, women)                                      |  25 |   85 |  0.60 |         8 |      |
| Soccer (MLS, the big five, Liga MX, Champions League, Europa League) |  20 |   65 |  0.80 |         8 | 0.26 |

## Recording (shadow)

`server/src/lib/forecast/schedule-elo/shadow.ts`, called from the schedule sync's pass (`/api/cron/schedule-sync`, every 5 minutes from cron-job.org) when the owner's switch `SCHEDULE_SHADOW_MODELS` is `1`.

- At the first pass inside 24 hours of a game's start and the first inside 1 hour (the NFL shadow's checkpoints), one forecast-ledger row per result (home, away, and the Draw in soccer), source `shadow_league`, action `no_trade`, the sportsbook line stored at that moment as `referenceBookBps`, and the ratings and finals behind it in `inputsSnapshot`.
- `shadow_league` is an evaluation source (`EVALUATION_SOURCES` in `team-strength/shadow-report.ts`), so every user-facing reader of the ledger drops these rows (`lifecycle/isolation.ts`, tested). No page, chat, agent or trade reads them.
- A league's failure is logged and never stops the schedule pass.

## The promotion rule (declared 2026-12-15, before the first forecast)

`RULE_VERSION = schedule-shadow-rule-v1`, in `server/src/lib/forecast/schedule-elo/report.ts`. For each league, on the prospective 24-hour forecasts only:

1. At least 300 finished games with both a model forecast and a stored sportsbook line.
2. The model's Brier score minus the line's, game by game (multi-class Brier for soccer), has a 95% bootstrap interval entirely below zero. The model must be better than the book, not just level with it.
3. The model's calibration error on the home win (ten bins) is at most 0.03.

A league that passes becomes a candidate. Promotion, and showing its number, are the owner's decision. Changing the rule is a new rule that starts its own count. The walk-forward backtest is evidence about the settings, never the test.

Expectation, stated now: published research and Mantua's own NFL work (D-155, Tasks 003 to 008) found that ratings like these rarely beat the closing line. "Not better than the line" is the likely result for most leagues, and the report will say so.

## Rule v2 (audit A-5, decided 2026-12-17 before any league had a paired game under it)

`RULE_V2_VERSION = schedule-shadow-rule-v2`, in `server/src/lib/forecast/schedule-elo/rule-v2.ts`. It replaces v1 as the rule a league must pass, because:

- v1's "ECE at most 0.03 at 300 games" is passed by a perfectly calibrated model only about 4% of the time;
- v1 resamples games one at a time, though games on the same day are not independent;
- v1 makes 16 league claims with no correction.

On the prospective 24-hour forecasts, for each league and model version:

1. At least 300 paired games. Unchanged.
2. Better than the line. The mean of (model − line) Brier gets a one-sided p-value from a bootstrap that resamples whole days. The p-values of every league and version that has reached 300 are Holm-adjusted together, and a claim passes when its adjusted p is at most 0.05.
3. Calibrated. The day-resampled 95% intervals of the calibration slope (logistic regression of the home result on logit p) must contain 1, and of the intercept must contain 0. ECE is reported with no threshold.

The report prints v1's verdict beside v2's so the change is visible. A pass is still only a candidate for the owner.

## v2 model: seeded from team history (audit A-2)

`elo-league-v2-<league>-…-hist3`, recorded beside v1 under the same switch, with the same settings. Differences:

- Before the schedule's own finals, the ratings are fed the last three years of `team_game_stats` that were available before the forecast.
- History team ids are mapped to the schedule's keys by the registry's `teamKeyBy`.
- A league where fewer than 90% of the schedule's teams are found in the history gets no v2 forecast at all, rather than one seeded from the wrong teams.

v1 keeps recording unchanged, so its record is not lost. Code: `history.ts`; the `leagueFinalsV2` and `recordLeagueV2` functions in `shadow.ts`.

## Soccer settles on 90 minutes (audit A-4)

A soccer game whose ending says extra time or penalties (`final_detail` such as "AET" or "FT-Pens") has no stored 90-minute result. It is left out of every score in the report and out of v2's inputs (`regulation.ts`). v1's inputs are unchanged, as part of its fixed version.

## Line history (audit A-3)

The sync stores every book's opening line once, and each change of its latest line, in `event_line_history` (migration 0084, append-only; `lib/schedule/line-history.ts`). The report adds a line coverage table per league:

- games;
- games with an opening line;
- books per game;
- hours between the last line read and the start.

This makes "closing" measurable instead of assumed.

## Report

`npm run schedule-elo:report -w @mantua/server -- [out=<dir>] [league=<id>]`, or the `schedule-elo-report` workflow (weekly on Tuesday, or by hand; needs the repo secret `DATABASE_URL`). Read-only. For each league it writes the prospective score and verdict, plus the walk-forward backtest over the stored finals.

## Not done here

- v1 uses only what the schedule store holds for each league. v2 (above) joins `team_game_stats` where its team keys match the schedule's; a league where they do not match gets no v2 forecast.
- No injuries, rest, travel or line movement.
- Nothing is shown. Showing a league's number needs the rule above and the owner.
