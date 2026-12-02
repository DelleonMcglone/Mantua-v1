# Mantua forecast scorecard — 2026-11-05

| Provenance                 | Value                                                            |
| -------------------------- | ---------------------------------------------------------------- |
| Scorecard renderer         | 2026-11-04.1                                                     |
| Report generated at        | 2026-11-05T02:12:39.172Z                                         |
| Rendered at                | 2026-11-05T02:12:39.798Z                                         |
| Source                     | https://www.mantua.ai/api/calibration                            |
| Input SHA-256              | f8de711fac8d0b8bfb5691efe9465ffb35c0869c404c41834f6d5fea9a71569c |
| Legacy model versions      | 5a82ce5072185ae1, 6c00e4e7546e1923, f967c5d9cb60fa92             |
| Shadow model versions      | elo-shadow-k28-h35-c0.5-elo-seed-2026.1                          |
| Promotion criteria version | 2026-11-03.1                                                     |
| Alignment windows version  | 2026-11-04.1                                                     |
| Autonomy rules version     | 2026-10-24.1                                                     |

Forecast accuracy, market-price disagreement, hypothetical simulated returns and realized execution are reported in separate sections and must not be read as one number.

## 1. Sample

| Count                                                              | Value |
| ------------------------------------------------------------------ | ----- |
| Ledger records                                                     | 18    |
| Unique views (one per side per session)                            | 18    |
| Scoreable (settled, pregame, not voided)                           | 17    |
| Pending (not yet settled)                                          | 1     |
| Voided                                                             | 0     |
| Logged at or after kickoff (excluded from every score)             | 0     |
| Shadow-model rows (scored only in section 4)                       | 1     |
| Closing references captured post-kickoff and replaced at read time | 0     |

## 2. Forecast quality — legacy independent model

The reference is the de-vigged sportsbook line at forecast time when the feed carried one, else the Mantua pool price. Lower Brier and log loss are better.

| Slice                  | n   | Brier (model) | Log loss (model) | n with reference | Brier (reference) | Log loss (reference) | Calibration error |
| ---------------------- | --- | ------------- | ---------------- | ---------------- | ----------------- | -------------------- | ----------------- |
| All views              | 17  | 0.1953        | 0.5802           | 17               | 0.1906            | 0.5657               | 23.2 pts          |
| Proposed to a user     | 0   | —             | —                | 0                | —                 | —                    | —                 |
| Not proposed           | 17  | 0.1953        | 0.5802           | 17               | 0.1906            | 0.5657               | 23.2 pts          |
| Fills only             | 0   | —             | —                | 0                | —                 | —                    | —                 |
| Horizon 2-24h          | 4   | 0.1702        | 0.5293           | 4                | 0.1253            | 0.4286               | 20.6 pts          |
| Horizon 24-72h         | 1   | 0.1408        | 0.4703           | 1                | 0.1570            | 0.5045               | 37.5 pts          |
| Horizon 72h+           | 0   | —             | —                | 0                | —                 | —                    | —                 |
| Horizon <2h            | 12  | 0.2082        | 0.6063           | 12               | 0.2151            | 0.6164               | 24.5 pts          |
| Confidence high        | 17  | 0.1953        | 0.5802           | 17               | 0.1906            | 0.5657               | 23.2 pts          |
| League nfl             | 17  | 0.1953        | 0.5802           | 17               | 0.1906            | 0.5657               | 23.2 pts          |
| Model 5a82ce5072185ae1 | 1   | 0.2384        | 0.6700           | 1                | 0.1425            | 0.4740               | 48.8 pts          |
| Model 6c00e4e7546e1923 | 2   | 0.1896        | 0.5702           | 2                | 0.1497            | 0.4893               | 43.2 pts          |
| Model f967c5d9cb60fa92 | 14  | 0.1931        | 0.5752           | 14               | 0.1998            | 0.5831               | 18.5 pts          |

**Calibration by predicted band (all views)**

| Band   | n   | Mean predicted    | Hit rate            | Predicted − observed |
| ------ | --- | ----------------- | ------------------- | -------------------- |
| 30–40% | 4   | 3,743 bps (37.4%) | 2,500 bps (25.0%)   | +1,243 bps           |
| 40–50% | 3   | 4,474 bps (44.7%) | 3,333 bps (33.3%)   | +1,141 bps           |
| 50–60% | 7   | 5,460 bps (54.6%) | 8,571 bps (85.7%)   | -3,111 bps           |
| 60–70% | 2   | 6,706 bps (67.1%) | 10,000 bps (100.0%) | -3,294 bps           |
| 70–80% | 1   | 7,340 bps (73.4%) | 10,000 bps (100.0%) | -2,660 bps           |

## 3. Matched games — independent model vs sportsbook line (home perspective)

| Measure                                        | Value                     |
| ---------------------------------------------- | ------------------------- |
| Games (latest pregame view each)               | 14                        |
| Games with a book line                         | 14                        |
| Mean gap, independent − book                   | -870 bps                  |
| Median gap                                     | -1,110 bps                |
| Share of games below the book                  | 78.6%                     |
| Brier — independent                            | 0.2005                    |
| Brier — book                                   | 0.1840                    |
| Paired Brier difference (independent − book)   | 0.0165                    |
| 95% interval                                   | [-0.0472, 0.0802]         |
| Picks — independent (correct / picks / passes) | 10 / 13 / 1               |
| Picks — book                                   | 10 / 14 / 0               |
| Home favourites: hit rate independent vs book  | 12 games — 75.0% vs 75.0% |

## 4. Shadow models vs legacy (matched games, home perspective)

### elo-shadow-k28-h35-c0.5-elo-seed-2026.1

| Measure                                   | Value                    |
| ----------------------------------------- | ------------------------ |
| Rows / settled / paired                   | 1 / 0 / 0                |
| Rows by checkpoint                        | t24: 1                   |
| Brier — shadow / legacy / book            | — / — / —                |
| Log loss — shadow / legacy / book         | — / — / —                |
| Paired Brier difference (shadow − legacy) | —                        |
| 95% bootstrap interval                    | —                        |
| Pairs inside the alignment window         | 0 (windows 2026-11-04.1) |

**Favourite bands (by the book's line)**

_none_

**Subgroups**

| Subgroup                    | n   | Brier shadow | Brier legacy |
| --------------------------- | --- | ------------ | ------------ |
| home favourite (book > 50%) | 0   | —            | —            |
| home underdog (book < 50%)  | 0   | —            | —            |

**Disagreement with the closing line** (forecast disagreement, not a trading claim)

_none_

**Time alignment of the pairs**

_none_

**Promotion criteria 2026-11-03.1 — every pair (best available)**: all met: no

| Criterion                                       | Required                       | Observed                 | Met |
| ----------------------------------------------- | ------------------------------ | ------------------------ | --- |
| paired settled games                            | ≥ 120                          | 0                        | no  |
| Brier improvement (legacy − shadow)             | ≥ 0.005                        | —                        | —   |
| 95% interval of paired difference excludes zero | yes                            | —                        | —   |
| log loss no worse                               | shadow − legacy ≤ 0            | —                        | —   |
| no subgroup worse than legacy                   | max regression ≤ 0.01 (n ≥ 20) | no subgroup large enough | —   |
| calibration error no worse                      | shadow ≤ legacy                | —                        | —   |

**Promotion criteria — aligned pairs only (equal information)**: all met: no

| Criterion                                       | Required                       | Observed                 | Met |
| ----------------------------------------------- | ------------------------------ | ------------------------ | --- |
| paired settled games                            | ≥ 120                          | 0                        | no  |
| Brier improvement (legacy − shadow)             | ≥ 0.005                        | —                        | —   |
| 95% interval of paired difference excludes zero | yes                            | —                        | —   |
| log loss no worse                               | shadow − legacy ≤ 0            | —                        | —   |
| no subgroup worse than legacy                   | max regression ≤ 0.01 (n ≥ 20) | no subgroup large enough | —   |
| calibration error no worse                      | shadow ≤ legacy                | —                        | —   |

## 5. Market movement and closing-line value — evidence, not profit

Closing line = the last pre-kickoff reference. Moves toward the model: 2 of 2 (mean +42 bps in the model's direction).

| Selection set                              | n   | Mean CLV | Median CLV | Share positive | Selected side win rate |
| ------------------------------------------ | --- | -------- | ---------- | -------------- | ---------------------- |
| All                                        | 2   | +42 bps  | +42 bps    | 100.0%         | 100.0%                 |
| Executable (pool reference)                | 0   | —        | —          | —              | —                      |
| Reference only (book line — not tradeable) | 2   | +42 bps  | +42 bps    | 100.0%         | 100.0%                 |

Skipped: no reference 0, no closing 15, no selection 0.

## 6. Hypothetical trade simulation — never executed

> Historical simulation at the pool prices the ledger recorded; flat stake; the hook's ceiling fee on the gross input and a full-range constant-product fill at the recorded depth; the other side priced as the complement of this market's pool; no trade here was executed and nothing implies a future return.

| Measure                                                    | Value                                                                                                                                              |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Assumptions                                                | stake $25.00, fee 70 bps × (1 − p) on the gross input, edge ≥ 500 bps over the all-in cost, fill constant-product-full-range-v1, min depth $500.00 |
| Candidates                                                 | 18                                                                                                                                                 |
| Skipped (no pool quote / thin depth / no edge / unsettled) | 18 / 0 / 0 / 0                                                                                                                                     |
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
| at least 30 settled forecasts in every probability band used    | no      | 5 of 5 bands short: 30–40% (4), 40–50% (3), 50–60% (7), 60–70% (2), 70–80% (1) |
| at least 100 settled forecasts per league                       | no      | nfl: 17                                                                        |
| calibration error at most 7 points in every full band           | no      | no band has enough data                                                        |
| agent Brier score beats the reference price on the same records | no      | agent 0.1953 vs reference 0.1906 over 17                                       |

## 8. Limitations (generated from this report's own counts)

- Legacy sample: 17 scoreable views. Brier and log loss on fewer than ~120 games are noisy; a difference of a few thousandths is not evidence.
- Shadow elo-shadow-k28-h35-c0.5-elo-seed-2026.1: 0 paired games. At this n the paired-difference 95% interval clears zero only for a Brier gap of at least — (n < 2) (per-game SD 0.093 from the Tasks 085/086 replays), against the 0.005 the criteria ask for.
- The sportsbook line is a reference nobody could trade at; a gap against it is a candidate discrepancy, never an edge. Only the executable CLV set and the simulation use pool prices.
- The closing line is the last recorded pre-kickoff reference; on a quiet pregame hour it can be hours old. 0 post-kickoff captures were replaced at read time (Task 089).
- The trade simulation is a flat-stake replay at recorded pool prices with stated fee and slippage assumptions; nothing in it was executed and realized P&L lives on the chain-derived agent ledger, not here.
- Forecast coverage (share of resolved games with a timestamp-aligned forecast and benchmark) is not in this report; it needs the events table and is a separate read.
- Book lines come from one book through the ESPN feed; observations exist only from 2026-11-02 and only on ticks ESPN served.
