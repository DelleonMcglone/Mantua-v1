# Mantua forecast scorecard — 2026-11-07

| Provenance                 | Value                                                            |
| -------------------------- | ---------------------------------------------------------------- |
| Scorecard renderer         | 2026-11-04.1                                                     |
| Report generated at        | 2026-11-07T01:05:39.664Z                                         |
| Rendered at                | 2026-11-07T01:05:40.281Z                                         |
| Source                     | https://www.mantua.ai/api/calibration                            |
| Input SHA-256              | 21ec01a10d71e133cf49f59582205b4192d8cf3d1a459f8f848d9938d053a495 |
| Legacy model versions      | 5a82ce5072185ae1, 6c00e4e7546e1923, f967c5d9cb60fa92             |
| Shadow model versions      | elo-shadow-k28-h35-c0.5-elo-seed-2026.1                          |
| Promotion criteria version | 2026-11-05.1                                                     |
| Alignment windows version  | 2026-11-04.1                                                     |
| Autonomy rules version     | 2026-10-24.1                                                     |

Forecast accuracy, market-price disagreement, hypothetical simulated returns and realized execution are reported in separate sections and must not be read as one number.

## 1. Sample

| Count                                                              | Value |
| ------------------------------------------------------------------ | ----- |
| Ledger records                                                     | 19    |
| Unique views (one per side per session)                            | 19    |
| Scoreable (settled, pregame, not voided)                           | 18    |
| Pending (not yet settled)                                          | 1     |
| Voided                                                             | 0     |
| Logged at or after kickoff (excluded from every score)             | 0     |
| Shadow-model rows (scored only in section 4)                       | 2     |
| Legacy checkpoint rows (paired only in section 4)                  | 1     |
| Closing references captured post-kickoff and replaced at read time | 0     |

**Forecast coverage (version 2026-11-05.1)** — resolved regular-season games from 2026-09-10 to 2026-11-06

| Resolved games with…                                    | Count (share) |
| ------------------------------------------------------- | ------------- |
| any ledger row                                          | 15 (10.9%)    |
| a legacy pregame view                                   | 15 (10.9%)    |
| a legacy pregame view with a sportsbook reference       | 15 (10.9%)    |
| a settled pregame row                                   | 15 (10.9%)    |
| a shadow t24 row                                        | 1 (0.7%)      |
| a shadow t1 row                                         | 1 (0.7%)      |
| a legacy checkpoint t24 row                             | 0 (0.0%)      |
| a legacy checkpoint t1 row                              | 1 (0.7%)      |
| a scheduled pair (shadow + checkpoint, same checkpoint) | 1 (0.7%)      |

Total resolved games: 138.

## 2. Forecast quality — legacy independent model

The reference is the de-vigged sportsbook line at forecast time when the feed carried one, else the Mantua pool price. Lower Brier and log loss are better.

| Slice                  | n   | Brier (model) | Log loss (model) | n with reference | Brier (reference) | Log loss (reference) | Calibration error |
| ---------------------- | --- | ------------- | ---------------- | ---------------- | ----------------- | -------------------- | ----------------- |
| All views              | 18  | 0.1911        | 0.5715           | 18               | 0.1822            | 0.5466               | 23.8 pts          |
| Proposed to a user     | 0   | —             | —                | 0                | —                 | —                    | —                 |
| Not proposed           | 18  | 0.1911        | 0.5715           | 18               | 0.1822            | 0.5466               | 23.8 pts          |
| Fills only             | 0   | —             | —                | 0                | —                 | —                    | —                 |
| Horizon 2-24h          | 5   | 0.1600        | 0.5080           | 5                | 0.1082            | 0.3875               | 23.4 pts          |
| Horizon 24-72h         | 1   | 0.1408        | 0.4703           | 1                | 0.1570            | 0.5045               | 37.5 pts          |
| Horizon 72h+           | 0   | —             | —                | 0                | —                 | —                    | —                 |
| Horizon <2h            | 12  | 0.2082        | 0.6063           | 12               | 0.2151            | 0.6164               | 24.5 pts          |
| Confidence high        | 18  | 0.1911        | 0.5715           | 18               | 0.1822            | 0.5466               | 23.8 pts          |
| League nfl             | 18  | 0.1911        | 0.5715           | 18               | 0.1822            | 0.5466               | 23.8 pts          |
| Model 5a82ce5072185ae1 | 1   | 0.2384        | 0.6700           | 1                | 0.1425            | 0.4740               | 48.8 pts          |
| Model 6c00e4e7546e1923 | 2   | 0.1896        | 0.5702           | 2                | 0.1497            | 0.4893               | 43.2 pts          |
| Model f967c5d9cb60fa92 | 15  | 0.1881        | 0.5651           | 15               | 0.1892            | 0.5591               | 19.6 pts          |

**Calibration by predicted band (all views)**

| Band   | n   | Mean predicted    | Hit rate            | Predicted − observed |
| ------ | --- | ----------------- | ------------------- | -------------------- |
| 30–40% | 5   | 3,684 bps (36.8%) | 2,000 bps (20.0%)   | +1,684 bps           |
| 40–50% | 3   | 4,474 bps (44.7%) | 3,333 bps (33.3%)   | +1,141 bps           |
| 50–60% | 7   | 5,460 bps (54.6%) | 8,571 bps (85.7%)   | -3,111 bps           |
| 60–70% | 2   | 6,706 bps (67.1%) | 10,000 bps (100.0%) | -3,294 bps           |
| 70–80% | 1   | 7,340 bps (73.4%) | 10,000 bps (100.0%) | -2,660 bps           |

## 3. Matched games — independent model vs sportsbook line (home perspective)

| Measure                                        | Value                     |
| ---------------------------------------------- | ------------------------- |
| Games (latest pregame view each)               | 15                        |
| Games with a book line                         | 15                        |
| Mean gap, independent − book                   | -715 bps                  |
| Median gap                                     | -1,108 bps                |
| Share of games below the book                  | 73.3%                     |
| Brier — independent                            | 0.1951                    |
| Brier — book                                   | 0.1744                    |
| Paired Brier difference (independent − book)   | 0.0207                    |
| 95% interval                                   | [-0.0392, 0.0806]         |
| Picks — independent (correct / picks / passes) | 11 / 14 / 1               |
| Picks — book                                   | 11 / 15 / 0               |
| Home favourites: hit rate independent vs book  | 12 games — 75.0% vs 75.0% |

## 3b. Confidence — does the model sit too close to 50%?

| Measure                                                      | Value                                         |
| ------------------------------------------------------------ | --------------------------------------------- |
| Settled pregame views / with a book line                     | 18 / 18                                       |
| Mean \|p − 50%\| — model                                     | 9.5 pts                                       |
| Mean \|p − 50%\| — book                                      | 15.7 pts                                      |
| Difference, model − book (negative = model nearer 50%)       | -6.2 pts, 95% [-9.4, -3.0]                    |
| Share of views where the model is nearer 50%                 | 66.7%                                         |
| Market slope: logit(model) on logit(book) (1 = same spread)  | slope 0.49, intercept -0.16                   |
| Outcome slope — model (1 = calibrated, > 1 = underconfident) | slope 4.48, intercept 0.85, 95% [1.75, 29.64] |
| Outcome slope — book                                         | slope 2.01, intercept -0.21                   |

**Temperature grid** (chronological split: 9 train / 9 test; one stretch applied to the model's log-odds, scored out of sample)

| τ (log-odds stretch) | Brier train | Brier test | Brier all |
| -------------------- | ----------- | ---------- | --------- |
| 0.75                 | 0.2091      | 0.1963     | 0.2027    |
| 1                    | 0.1990      | 0.1832     | 0.1911    |
| 1.25                 | 0.1905      | 0.1723     | 0.1814    |
| 1.5                  | 0.1837      | 0.1635     | 0.1736    |
| 2                    | 0.1740      | 0.1508     | 0.1624    |
| 2.5                  | 0.1685      | 0.1431     | 0.1558    |
| 3                    | 0.1660      | 0.1389     | 0.1524    |

Recommendation: τ = 1 (as is): test set has 9 views, fewer than 30 — no temperature can be justified yet.

_on 18 views with a book line the model sits 6.2 points nearer 50% than the book on average (nearer on 67% of them); its log-odds move 0.49× the market's; the outcome slope is 4.48 (1 = calibrated, above 1 = underconfident) with a 95% interval of [1.75, 29.64]. τ = 1 (as is): test set has 9 views, fewer than 30 — no temperature can be justified yet._

## 4. Shadow models vs legacy (matched games, home perspective)

### elo-shadow-k28-h35-c0.5-elo-seed-2026.1

| Measure                                   | Value                    |
| ----------------------------------------- | ------------------------ |
| Rows / settled / paired                   | 2 / 2 / 1                |
| Rows by checkpoint                        | t1: 1, t24: 1            |
| Brier — shadow / legacy / book            | 0.1054 / 0.1190 / 0.0455 |
| Log loss — shadow / legacy / book         | 0.3926 / 0.4231 / 0.2399 |
| Paired Brier difference (shadow − legacy) | -0.0136                  |
| 95% bootstrap interval                    | —                        |
| Pairs inside the alignment window         | 1 (windows 2026-11-04.1) |

**Favourite bands (by the book's line)**

| Band  | n   | Home won | Book  | Shadow | Legacy |
| ----- | --- | -------- | ----- | ------ | ------ |
| 0–35% | 1   | 0.0%     | 21.3% | 32.5%  | 34.5%  |

**Subgroups**

| Subgroup                    | n   | Brier shadow | Brier legacy |
| --------------------------- | --- | ------------ | ------------ |
| home favourite (book > 50%) | 0   | —            | —            |
| home underdog (book < 50%)  | 1   | 0.1054       | 0.1190       |

**Disagreement with the closing line** (forecast disagreement, not a trading claim)

| \|shadow − closing\| | n   | Shadow side won | Brier shadow | Brier closing |
| -------------------- | --- | --------------- | ------------ | ------------- |
| 10–20 pts            | 1   | 0               | 0.1054       | 0.0455        |

**Time alignment of the pairs**

| Checkpoint | Pairs | Aligned | Window (h) | Median gap (h) | p90 gap (h) |
| ---------- | ----- | ------- | ---------- | -------------- | ----------- |
| t1         | 1     | 1       | 2          | 0.00           | 0.00        |

**Promotion criteria 2026-11-05.1 — every pair (best available)**: all met: no; look: collecting (n ≥ 0, below the first look); promotion proposed: no

| Criterion                                       | Required                                                     | Observed                 | Met |
| ----------------------------------------------- | ------------------------------------------------------------ | ------------------------ | --- |
| paired settled games                            | ≥ 120 (first look, checkpoint); ≥ 260 (second look, decides) | 1                        | no  |
| Brier improvement (legacy − shadow)             | ≥ 0.005                                                      | 0.0136                   | yes |
| 95% interval of paired difference excludes zero | yes                                                          | —                        | —   |
| log loss no worse                               | shadow − legacy ≤ 0                                          | -0.0305                  | yes |
| no subgroup worse than legacy                   | max regression ≤ 0.01 (n ≥ 20)                               | no subgroup large enough | —   |
| calibration error no worse                      | shadow ≤ legacy                                              | 32.5 vs 34.5 pts         | yes |

**Promotion criteria — aligned pairs only (equal information)**: all met: no; look: collecting (n ≥ 0, below the first look); promotion proposed: no

| Criterion                                       | Required                                                     | Observed                 | Met |
| ----------------------------------------------- | ------------------------------------------------------------ | ------------------------ | --- |
| paired settled games                            | ≥ 120 (first look, checkpoint); ≥ 260 (second look, decides) | 1                        | no  |
| Brier improvement (legacy − shadow)             | ≥ 0.005                                                      | 0.0136                   | yes |
| 95% interval of paired difference excludes zero | yes                                                          | —                        | —   |
| log loss no worse                               | shadow − legacy ≤ 0                                          | -0.0305                  | yes |
| no subgroup worse than legacy                   | max regression ≤ 0.01 (n ≥ 20)                               | no subgroup large enough | —   |
| calibration error no worse                      | shadow ≤ legacy                                              | 32.5 vs 34.5 pts         | yes |

## 5. Market movement and closing-line value — evidence, not profit

Closing line = the last pre-kickoff reference. Moves toward the model: 3 of 3 (mean +72 bps in the model's direction).

| Selection set                              | n   | Mean CLV | Median CLV | Share positive | Selected side win rate |
| ------------------------------------------ | --- | -------- | ---------- | -------------- | ---------------------- |
| All                                        | 3   | +72 bps  | +42 bps    | 100.0%         | 66.7%                  |
| Executable (pool reference)                | 0   | —        | —          | —              | —                      |
| Reference only (book line — not tradeable) | 3   | +72 bps  | +42 bps    | 100.0%         | 66.7%                  |

Skipped: no reference 0, no closing 15, no selection 0.

## 6. Hypothetical trade simulation — never executed

> Historical simulation at the pool prices the ledger recorded; flat stake; the hook's ceiling fee on the gross input and a full-range constant-product fill at the recorded depth; the other side priced as the complement of this market's pool; no trade here was executed and nothing implies a future return.

| Measure                                                    | Value                                                                                                                                              |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Assumptions                                                | stake $25.00, fee 70 bps × (1 − p) on the gross input, edge ≥ 500 bps over the all-in cost, fill constant-product-full-range-v1, min depth $500.00 |
| Candidates                                                 | 19                                                                                                                                                 |
| Skipped (no pool quote / thin depth / no edge / unsettled) | 19 / 0 / 0 / 0                                                                                                                                     |
| Simulated trades / decided / wins                          | 0 / 0 / 0                                                                                                                                          |
| Staked / net P&L / ROI                                     | $0.00 / $0.00 / —                                                                                                                                  |
| Max drawdown                                               | $0.00                                                                                                                                              |
| Mean edge at fill                                          | —                                                                                                                                                  |

## 7. Human-in-the-loop and autonomy readiness (reported, never acted on)

| Measure                                              | Value             |
| ---------------------------------------------------- | ----------------- |
| Proposals / approved / rejected / unfilled / pending | 0 / 0 / 0 / 0 / 0 |
| Approval rate                                        | —                 |
| Median time to approve / reject                      | — / —             |

Autonomy rules 2026-10-24.1: passing no; next cap step —.

| Rule                                                            | Passing | Detail                                                                         |
| --------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------ |
| at least 30 settled forecasts in every probability band used    | no      | 5 of 5 bands short: 30–40% (5), 40–50% (3), 50–60% (7), 60–70% (2), 70–80% (1) |
| at least 100 settled forecasts per league                       | no      | nfl: 18                                                                        |
| calibration error at most 7 points in every full band           | no      | no band has enough data                                                        |
| agent Brier score beats the reference price on the same records | no      | agent 0.1911 vs reference 0.1822 over 18                                       |

## 8. Limitations (generated from this report's own counts)

- Legacy sample: 18 scoreable views. Brier and log loss on fewer than ~120 games are noisy; a difference of a few thousandths is not evidence.
- Shadow elo-shadow-k28-h35-c0.5-elo-seed-2026.1: 1 paired games. At this n the paired-difference 95% interval clears zero only for a Brier gap of at least — (n < 2) (per-game SD 0.093 from the Tasks 085/086 replays), against the 0.005 the criteria ask for.
- Confidence (section 3b) is read on 18 settled views; the outcome slope's interval and the temperature grid's held-out half are the parts that say whether the direction is more than noise, and neither is settled below ~120.
- The sportsbook line is a reference nobody could trade at; a gap against it is a candidate discrepancy, never an edge. Only the executable CLV set and the simulation use pool prices.
- The closing line is the last recorded pre-kickoff reference; on a quiet pregame hour it can be hours old. 0 post-kickoff captures were replaced at read time (Task 089).
- The trade simulation is a flat-stake replay at recorded pool prices with stated fee and slippage assumptions; nothing in it was executed and realized P&L lives on the chain-derived agent ledger, not here.
- Forecast coverage: 15 of 138 resolved games have a legacy pregame view and 1 have a scheduled shadow/checkpoint pair; every score above is on the games the ledger covers, not on the season.
- Book lines come from one book through the ESPN feed; observations exist only from 2026-11-02 and only on ticks ESPN served.
