# Mantua forecast scorecard — 2026-11-09

| Provenance                 | Value                                                                                    |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| Scorecard renderer         | 2026-11-04.1                                                                             |
| Report generated at        | 2026-11-09T13:03:00.025Z                                                                 |
| Rendered at                | 2026-11-09T13:03:00.575Z                                                                 |
| Source                     | https://www.mantua.ai/api/calibration                                                    |
| Input SHA-256              | 3bff3d50dc78d780806b11ded217bf95f35ffc6104afc4c8637bcd6674836423                         |
| Legacy model versions      | 5a82ce5072185ae1, 655d5ecf0fe825ed, 6c00e4e7546e1923, ca649318f9bb86c2, f967c5d9cb60fa92 |
| Shadow model versions      | elo-shadow-k28-h35-c0.5-elo-seed-2026.1                                                  |
| Promotion criteria version | 2026-11-05.1                                                                             |
| Alignment windows version  | 2026-11-04.1                                                                             |
| Autonomy rules version     | 2026-10-24.1                                                                             |

Forecast accuracy, market-price disagreement, hypothetical simulated returns and realized execution are reported in separate sections and must not be read as one number.

## 1. Sample

| Count                                                              | Value |
| ------------------------------------------------------------------ | ----- |
| Ledger records                                                     | 39    |
| Unique views (one per side per session)                            | 39    |
| Scoreable (settled, pregame, not voided)                           | 38    |
| Pending (not yet settled)                                          | 0     |
| Voided                                                             | 0     |
| Logged at or after kickoff (excluded from every score)             | 1     |
| Shadow-model rows (scored only in section 4)                       | 29    |
| Legacy checkpoint rows (paired only in section 4)                  | 28    |
| Closing references captured post-kickoff and replaced at read time | 0     |

**Forecast coverage (version 2026-11-05.1)** — resolved regular-season games from 2026-09-10 to 2026-11-09

| Resolved games with…                                    | Count (share) |
| ------------------------------------------------------- | ------------- |
| any ledger row                                          | 28 (18.5%)    |
| a legacy pregame view                                   | 27 (17.9%)    |
| a legacy pregame view with a sportsbook reference       | 27 (17.9%)    |
| a settled pregame row                                   | 28 (18.5%)    |
| a shadow t24 row                                        | 14 (9.3%)     |
| a shadow t1 row                                         | 14 (9.3%)     |
| a legacy checkpoint t24 row                             | 13 (8.6%)     |
| a legacy checkpoint t1 row                              | 14 (9.3%)     |
| a scheduled pair (shadow + checkpoint, same checkpoint) | 14 (9.3%)     |

Total resolved games: 151.

## 2. Forecast quality — legacy independent model

The reference is the de-vigged sportsbook line at forecast time when the feed carried one, else the Mantua pool price. Lower Brier and log loss are better.

| Slice                  | n   | Brier (model) | Log loss (model) | n with reference | Brier (reference) | Log loss (reference) | Calibration error |
| ---------------------- | --- | ------------- | ---------------- | ---------------- | ----------------- | -------------------- | ----------------- |
| All views              | 38  | 0.1906        | 0.5702           | 38               | 0.1487            | 0.4745               | 17.6 pts          |
| Proposed to a user     | 0   | —             | —                | 0                | —                 | —                    | —                 |
| Not proposed           | 38  | 0.1906        | 0.5702           | 38               | 0.1487            | 0.4745               | 17.6 pts          |
| Fills only             | 0   | —             | —                | 0                | —                 | —                    | —                 |
| Horizon 2-24h          | 11  | 0.1714        | 0.5314           | 11               | 0.1173            | 0.4064               | 25.9 pts          |
| Horizon 24-72h         | 1   | 0.1408        | 0.4703           | 1                | 0.1570            | 0.5045               | 37.5 pts          |
| Horizon 72h+           | 1   | 0.2537        | 0.7006           | 1                | 0.0284            | 0.1844               | 50.4 pts          |
| Horizon <2h            | 25  | 0.1985        | 0.5860           | 25               | 0.1670            | 0.5149               | 20.3 pts          |
| Confidence high        | 38  | 0.1906        | 0.5702           | 38               | 0.1487            | 0.4745               | 17.6 pts          |
| League nfl             | 38  | 0.1906        | 0.5702           | 38               | 0.1487            | 0.4745               | 17.6 pts          |
| Model 5a82ce5072185ae1 | 1   | 0.2384        | 0.6700           | 1                | 0.1425            | 0.4740               | 48.8 pts          |
| Model 655d5ecf0fe825ed | 5   | 0.1925        | 0.5746           | 5                | 0.1360            | 0.4437               | 43.0 pts          |
| Model 6c00e4e7546e1923 | 2   | 0.1896        | 0.5702           | 2                | 0.1497            | 0.4893               | 43.2 pts          |
| Model ca649318f9bb86c2 | 14  | 0.1848        | 0.5576           | 14               | 0.1188            | 0.4135               | 19.1 pts          |
| Model f967c5d9cb60fa92 | 16  | 0.1922        | 0.5735           | 16               | 0.1791            | 0.5357               | 17.2 pts          |

**Calibration by predicted band (all views)**

| Band   | n   | Mean predicted    | Hit rate            | Predicted − observed |
| ------ | --- | ----------------- | ------------------- | -------------------- |
| 20–30% | 1   | 2,667 bps (26.7%) | 0 bps (0.0%)        | +2,667 bps           |
| 30–40% | 10  | 3,710 bps (37.1%) | 2,000 bps (20.0%)   | +1,710 bps           |
| 40–50% | 8   | 4,730 bps (47.3%) | 5,000 bps (50.0%)   | -270 bps             |
| 50–60% | 10  | 5,478 bps (54.8%) | 7,000 bps (70.0%)   | -1,522 bps           |
| 60–70% | 7   | 6,534 bps (65.3%) | 10,000 bps (100.0%) | -3,466 bps           |
| 70–80% | 2   | 7,183 bps (71.8%) | 10,000 bps (100.0%) | -2,817 bps           |

## 3. Matched games — independent model vs sportsbook line (home perspective)

| Measure                                        | Value                     |
| ---------------------------------------------- | ------------------------- |
| Games (latest pregame view each)               | 27                        |
| Games with a book line                         | 27                        |
| Mean gap, independent − book                   | -659 bps                  |
| Median gap                                     | -975 bps                  |
| Share of games below the book                  | 70.4%                     |
| Brier — independent                            | 0.1914                    |
| Brier — book                                   | 0.1520                    |
| Paired Brier difference (independent − book)   | 0.0393                    |
| 95% interval                                   | [-0.0037, 0.0823]         |
| Picks — independent (correct / picks / passes) | 20 / 26 / 1               |
| Picks — book                                   | 22 / 27 / 0               |
| Home favourites: hit rate independent vs book  | 18 games — 66.7% vs 77.8% |

## 3b. Confidence — does the model sit too close to 50%?

| Measure                                                      | Value                                        |
| ------------------------------------------------------------ | -------------------------------------------- |
| Settled pregame views / with a book line                     | 38 / 38                                      |
| Mean \|p − 50%\| — model                                     | 9.8 pts                                      |
| Mean \|p − 50%\| — book                                      | 17.9 pts                                     |
| Difference, model − book (negative = model nearer 50%)       | -8.1 pts, 95% [-11.1, -5.1]                  |
| Share of views where the model is nearer 50%                 | 78.9%                                        |
| Market slope: logit(model) on logit(book) (1 = same spread)  | slope 0.45, intercept -0.15                  |
| Outcome slope — model (1 = calibrated, > 1 = underconfident) | slope 3.78, intercept 0.45, 95% [2.24, 9.06] |
| Outcome slope — book                                         | slope 3.46, intercept -1.00                  |

**Temperature grid** (chronological split: 19 train / 19 test; one stretch applied to the model's log-odds, scored out of sample)

| τ (log-odds stretch) | Brier train | Brier test | Brier all |
| -------------------- | ----------- | ---------- | --------- |
| 0.75                 | 0.2053      | 0.1990     | 0.2022    |
| 1                    | 0.1944      | 0.1868     | 0.1906    |
| 1.25                 | 0.1853      | 0.1769     | 0.1811    |
| 1.5                  | 0.1779      | 0.1691     | 0.1735    |
| 2                    | 0.1674      | 0.1589     | 0.1631    |
| 2.5                  | 0.1613      | 0.1541     | 0.1577    |
| 3                    | 0.1582      | 0.1530     | 0.1556    |

Recommendation: τ = 1 (as is): test set has 19 views, fewer than 30 — no temperature can be justified yet.

_on 38 views with a book line the model sits 8.1 points nearer 50% than the book on average (nearer on 79% of them); its log-odds move 0.45× the market's; the outcome slope is 3.78 (1 = calibrated, above 1 = underconfident) with a 95% interval of [2.24, 9.06]. τ = 1 (as is): test set has 19 views, fewer than 30 — no temperature can be justified yet._

## 4. Shadow models vs legacy (matched games, home perspective)

### elo-shadow-k28-h35-c0.5-elo-seed-2026.1

| Measure                                   | Value                     |
| ----------------------------------------- | ------------------------- |
| Rows / settled / paired                   | 29 / 28 / 14              |
| Rows by checkpoint                        | t24: 15, t1: 14           |
| Brier — shadow / legacy / book            | 0.1292 / 0.1793 / 0.1217  |
| Log loss — shadow / legacy / book         | 0.4319 / 0.5464 / 0.4186  |
| Paired Brier difference (shadow − legacy) | -0.0501                   |
| 95% bootstrap interval                    | [-0.0934, -0.0057]        |
| Pairs inside the alignment window         | 14 (windows 2026-11-04.1) |

**Favourite bands (by the book's line)**

| Band    | n   | Home won | Book  | Shadow | Legacy |
| ------- | --- | -------- | ----- | ------ | ------ |
| 0–35%   | 5   | 0.0%     | 30.0% | 34.0%  | 41.0%  |
| 35–45%  | 3   | 0.0%     | 40.6% | 34.7%  | 34.2%  |
| 55–65%  | 2   | 50.0%    | 62.7% | 55.7%  | 46.9%  |
| 65–75%  | 1   | 100.0%   | 70.0% | 73.0%  | 64.9%  |
| 75–100% | 3   | 100.0%   | 79.0% | 80.8%  | 61.4%  |

**Subgroups**

| Subgroup                    | n   | Brier shadow | Brier legacy |
| --------------------------- | --- | ------------ | ------------ |
| home favourite (book > 50%) | 6   | 0.1391       | 0.2156       |
| home underdog (book < 50%)  | 8   | 0.1218       | 0.1521       |

**Disagreement with the closing line** (forecast disagreement, not a trading claim)

| \|shadow − closing\| | n   | Shadow side won | Brier shadow | Brier closing |
| -------------------- | --- | --------------- | ------------ | ------------- |
| 0–5 pts              | 8   | 6               | 0.1162       | 0.1199        |
| 5–10 pts             | 3   | 1               | 0.1436       | 0.1247        |
| 10–20 pts            | 3   | 1               | 0.1496       | 0.1080        |

**Time alignment of the pairs**

| Checkpoint | Pairs | Aligned | Window (h) | Median gap (h) | p90 gap (h) |
| ---------- | ----- | ------- | ---------- | -------------- | ----------- |
| t1         | 14    | 14      | 2          | 0.00           | 0.00        |

**Promotion criteria 2026-11-05.1 — every pair (best available)**: all met: no; look: collecting (n ≥ 0, below the first look); promotion proposed: no

| Criterion                                       | Required                                                     | Observed                 | Met |
| ----------------------------------------------- | ------------------------------------------------------------ | ------------------------ | --- |
| paired settled games                            | ≥ 120 (first look, checkpoint); ≥ 260 (second look, decides) | 14                       | no  |
| Brier improvement (legacy − shadow)             | ≥ 0.005                                                      | 0.0501                   | yes |
| 95% interval of paired difference excludes zero | yes                                                          | [-0.0934, -0.0057]       | yes |
| log loss no worse                               | shadow − legacy ≤ 0                                          | -0.1145                  | yes |
| no subgroup worse than legacy                   | max regression ≤ 0.01 (n ≥ 20)                               | no subgroup large enough | —   |
| calibration error no worse                      | shadow ≤ legacy                                              | 26.4 vs 25.0 pts         | no  |

**Promotion criteria — aligned pairs only (equal information)**: all met: no; look: collecting (n ≥ 0, below the first look); promotion proposed: no

| Criterion                                       | Required                                                     | Observed                 | Met |
| ----------------------------------------------- | ------------------------------------------------------------ | ------------------------ | --- |
| paired settled games                            | ≥ 120 (first look, checkpoint); ≥ 260 (second look, decides) | 14                       | no  |
| Brier improvement (legacy − shadow)             | ≥ 0.005                                                      | 0.0501                   | yes |
| 95% interval of paired difference excludes zero | yes                                                          | [-0.0934, -0.0057]       | yes |
| log loss no worse                               | shadow − legacy ≤ 0                                          | -0.1145                  | yes |
| no subgroup worse than legacy                   | max regression ≤ 0.01 (n ≥ 20)                               | no subgroup large enough | —   |
| calibration error no worse                      | shadow ≤ legacy                                              | 26.4 vs 25.0 pts         | no  |

## 5. Market movement and closing-line value — evidence, not profit

Closing line = the last pre-kickoff reference. Moves toward the model: 7 of 12 (mean +26 bps in the model's direction).

| Selection set                              | n   | Mean CLV | Median CLV | Share positive | Selected side win rate |
| ------------------------------------------ | --- | -------- | ---------- | -------------- | ---------------------- |
| All                                        | 23  | +14 bps  | 0 bps      | 30.4%          | 26.1%                  |
| Executable (pool reference)                | 0   | —        | —          | —              | —                      |
| Reference only (book line — not tradeable) | 23  | +14 bps  | 0 bps      | 30.4%          | 26.1%                  |

Skipped: no reference 0, no closing 15, no selection 0.

## 6. Hypothetical trade simulation — never executed

> Historical simulation at the pool prices the ledger recorded; flat stake; the hook's ceiling fee on the gross input and a full-range constant-product fill at the recorded depth; the other side priced as the complement of this market's pool; no trade here was executed and nothing implies a future return.

| Measure                                                    | Value                                                                                                                                              |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Assumptions                                                | stake $25.00, fee 70 bps × (1 − p) on the gross input, edge ≥ 500 bps over the all-in cost, fill constant-product-full-range-v1, min depth $500.00 |
| Candidates                                                 | 39                                                                                                                                                 |
| Skipped (no pool quote / thin depth / no edge / unsettled) | 38 / 0 / 0 / 0                                                                                                                                     |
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

| Rule                                                            | Passing | Detail                                                                                       |
| --------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------- |
| at least 30 settled forecasts in every probability band used    | no      | 6 of 6 bands short: 20–30% (1), 30–40% (10), 40–50% (8), 50–60% (10), 60–70% (7), 70–80% (2) |
| at least 100 settled forecasts per league                       | no      | nfl: 38                                                                                      |
| calibration error at most 7 points in every full band           | no      | no band has enough data                                                                      |
| agent Brier score beats the reference price on the same records | no      | agent 0.1906 vs reference 0.1487 over 38                                                     |

## 8. Limitations (generated from this report's own counts)

- Legacy sample: 38 scoreable views. Brier and log loss on fewer than ~120 games are noisy; a difference of a few thousandths is not evidence.
- Shadow elo-shadow-k28-h35-c0.5-elo-seed-2026.1: 14 paired games. At this n the paired-difference 95% interval clears zero only for a Brier gap of at least 0.0487 (per-game SD 0.093 from the Tasks 085/086 replays), against the 0.005 the criteria ask for.
- Confidence (section 3b) is read on 38 settled views; the outcome slope's interval and the temperature grid's held-out half are the parts that say whether the direction is more than noise, and neither is settled below ~120.
- The sportsbook line is a reference nobody could trade at; a gap against it is a candidate discrepancy, never an edge. Only the executable CLV set and the simulation use pool prices.
- The closing line is the last recorded pre-kickoff reference; on a quiet pregame hour it can be hours old. 0 post-kickoff captures were replaced at read time (Task 089).
- The trade simulation is a flat-stake replay at recorded pool prices with stated fee and slippage assumptions; nothing in it was executed and realized P&L lives on the chain-derived agent ledger, not here.
- Forecast coverage: 27 of 151 resolved games have a legacy pregame view and 14 have a scheduled shadow/checkpoint pair; every score above is on the games the ledger covers, not on the season.
- Book lines come from one book through the ESPN feed; observations exist only from 2026-11-02 and only on ticks ESPN served.
