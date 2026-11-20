# Task 009 — hand check of the disagreement classifier

**Who checked.** Claude (the implementing agent), case by case, from each
case's evidence: the factor differences, the residual, QB values at both
decision times, the injury and rest flags, unconfirmed inputs and the
market's move. Where a verdict uses outside knowledge of 2025 events (a
starter out, a backup starting), that knowledge is the reviewer's own and
was not checked against a source.

**Owner review (2026-11-20).** The owner reviewed round 3's two misses
(PIT@CHI and KC@TEN) and agreed both are misses. The round-3 result stands
at 18 of 20.

**How cases were chosen.** Up to four material disagreements per first
label, from 2025, QB-change games first, one case per game. Round 2 and
round 3 exclude every game of the earlier rounds.

## Results

| Rules          | Cases                   | Right  | Accuracy | Note                                          |
| -------------- | ----------------------- | ------ | -------- | --------------------------------------------- |
| Pre-registered | round 1 (20)            | 12     | 60%      | the headline before any change                |
| Revision 1     | round 1 (20)            | 18     | 90%      | in-sample: revision 1 was designed on these   |
| Revision 1     | round 2, fresh (24)     | 17     | 71%      | four material gaps got no label               |
| Revision 2     | rounds 1–2 (44)         | 41     | 93%      | in-sample: revision 2 was designed on these   |
| **Revision 2** | **round 3, fresh (20)** | **18** | **90%**  | **the honest estimate for the shipped rules** |

The fresh-sample figures are the ones to quote; the in-sample figures only
show that each revision fixed what it targeted. Twenty cases give a wide
interval: 18 of 20 is consistent with a true accuracy from about 70% to 97%
(Wilson 95%).

## What changed and why

- **Revision 1 (after round 1).** Team strength, efficiency and recent form
  are grouped as one "team rating" source for classification, together with
  the market's price that no shared input explains. Each model measures how
  good the teams are in its own way, and the market's unexplained price is
  mostly its own rating beyond Elo; comparing them term by term produced
  offsetting strength and efficiency gaps and false "valuation", "missing
  input" and "unexplained" labels. A model with rating inputs but no rating
  terms on a game (the estimator in week 1) is a missing input.
- **Revision 2 (after round 2).** The market model's intercept is its home
  edge (with a neutral-site column), and the independent models' intercept
  is home field too, removing a spurious −0.10 "other" gap in every game. A
  factor the model has no input for that the market prices at ≥ 0.15 is a
  missing input even when it is not dominant. A material gap where no rule
  fires is labelled "unexplained", never left bare.
- **Remaining misses (round 3).** A starter listed Questionable at −24 h
  whose QB gap stays under 0.10, and a starter's absence the −24 h inputs
  did not carry: in both the market knew something the model's inputs did
  not, and only the market's unexplained price shows it.

## Round 1 — pre-registered rules

| #   | Game            | Decision | Model                 | Gap (log-odds) | Labels                          | Dominant              | Verdict | Reason                                                                                                                                |
| --- | --------------- | -------- | --------------------- | -------------- | ------------------------------- | --------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 2025_01_CAR_JAX | B        | efficiency            | -0.22          | unexplained                     | —                     | ✓       | small gap with offsetting parts; no single source                                                                                     |
| 2   | 2025_01_CIN_CLE | B        | efficiency            | +0.50          | unexplained                     | —                     | ✗       | a team-rating gap (the market rates CIN well above the efficiency model's rating) split into offsetting strength and efficiency terms |
| 3   | 2025_01_DAL_PHI | B        | efficiency            | -0.26          | unexplained                     | —                     | ✗       | same: rating difference shown as offsetting strength and efficiency                                                                   |
| 4   | 2025_01_LV_NE   | B        | injury                | -0.22          | unexplained                     | —                     | ✗       | the market's unexplained price is its view of NE beyond Elo: a rating difference                                                      |
| 5   | 2025_01_MIN_CHI | B        | team-stats-logistic   | -0.72          | valuation difference            | efficiency (58%)      | ✗       | the box-score rating (last season's MIN rates) differs from the market's: structural, not valuation                                   |
| 6   | 2025_01_NYG_WAS | B        | margin-rating         | +0.39          | structural                      | team strength (59%)   | ✓       | margin rating vs market rating                                                                                                        |
| 7   | 2025_01_TEN_DEN | B        | v_current             | -1.18          | structural                      | team strength (41%)   | ✗       | week 1: the estimator has no same-season results, so it has no rating input yet (missing input)                                       |
| 8   | 2025_03_CIN_MIN | B        | elo                   | -0.32          | input difference                | QB availability (53%) | ✓       | Elo has no QB input; the market priced CIN's backup QB                                                                                |
| 9   | 2025_03_LV_WAS  | B        | efficiency            | +0.68          | valuation difference            | efficiency (40%)      | ✗       | the efficiency model has no QB input and WAS started its backup QB; the label missed the QB part                                      |
| 10  | 2025_03_NYJ_TB  | B        | margin-rating         | +0.23          | structural                      | team strength (49%)   | ✓       | rating difference                                                                                                                     |
| 11  | 2025_04_JAX_SF  | B        | efficiency            | +0.22          | valuation difference            | efficiency (42%)      | ✗       | SF's starter was on the injury report; the market discounted SF and the efficiency model has no QB input                              |
| 12  | 2025_04_LAC_NYG | B        | v_fix_structural_beta | -0.46          | valuation difference            | other (43%)           | ✓       | the beta calibration map and form weigh the same evidence differently                                                                 |
| 13  | 2025_04_WAS_ATL | C        | efficiency            | -0.69          | information timing, unexplained | —                     | ✓       | the market moved after the −24 h forecast as the QB news came in                                                                      |
| 14  | 2025_05_HOU_BAL | B        | elo                   | +0.70          | input difference                | QB availability (46%) | ✓       | Elo has no QB input; BAL's starter was out                                                                                            |
| 15  | 2025_05_MIN_CLE | B        | margin-rating         | -0.62          | structural                      | team strength (53%)   | ✓       | rating difference at a neutral site                                                                                                   |
| 16  | 2025_05_SF_LA   | C        | efficiency            | -0.94          | information timing, unexplained | residual (44%)        | ✓       | market moved after the −24 h forecast (SF backup QB)                                                                                  |
| 17  | 2025_06_ARI_IND | C        | efficiency            | -0.73          | information timing, unexplained | —                     | ✓       | market moved after the −24 h forecast (ARI starter questionable, then out)                                                            |
| 18  | 2025_09_BAL_MIA | B        | elo                   | +1.02          | input difference                | QB availability (44%) | ✓       | Elo has no QB input; the QB values changed sharply by kickoff                                                                         |
| 19  | 2025_09_NO_LA   | B        | efficiency            | -0.60          | input difference, structural    | team strength (43%)   | ✗       | 'missing team-strength input' is wrong for an efficiency model, whose rating is its efficiency                                        |
| 20  | 2025_11_SF_ARI  | C        | efficiency            | +0.37          | information timing, unexplained | —                     | ✓       | market moved after the −24 h forecast (ARI QB change)                                                                                 |

## Round 2 — revision 1, fresh sample

| #   | Game            | Decision                                 | Model                     | Gap (log-odds) | Labels                                           | Dominant              | Verdict | Reason                                                                                                            |
| --- | --------------- | ---------------------------------------- | ------------------------- | -------------- | ------------------------------------------------ | --------------------- | ------- | ----------------------------------------------------------------------------------------------------------------- |
| 1   | 2025_01_MIA_IND | kickoff − 1 h                            | qb                        | -0.21          | structural                                       | team rating (45%)     | ✓       | rating difference                                                                                                 |
| 2   | 2025_01_PIT_NYJ | kickoff − 24 h                           | efficiency                | +0.50          | structural                                       | team rating (57%)     | ✓       | rating difference                                                                                                 |
| 3   | 2025_01_SF_SEA  | kickoff − 24 h                           | efficiency                | +0.24          | structural                                       | team rating (41%)     | ✓       | rating difference                                                                                                 |
| 4   | 2025_02_SF_NO   | kickoff − 24 h                           | margin-rating             | +0.36          | unexplained                                      | —                     | ✗       | the margin model has no QB input and SF started its backup; the QB part was missed                                |
| 5   | 2025_04_NYJ_MIA | kickoff − 24 h                           | team-stats-logistic       | -0.31          | unexplained                                      | —                     | ✓       | small gap, mixed parts                                                                                            |
| 6   | 2025_06_CIN_GB  | kickoff − 24 h                           | efficiency                | -0.55          | unexplained                                      | —                     | ✓       | mixed parts, no clear source                                                                                      |
| 7   | 2025_08_CHI_BAL | kickoff − 24 h                           | efficiency                | +0.42          | unexplained                                      | —                     | ✗       | the efficiency model has no QB input and BAL's QB situation drove part of the gap                                 |
| 8   | 2025_08_MIA_ATL | kickoff − 24 h                           | efficiency                | -0.77          | structural                                       | team rating (71%)     | ✓       | rating difference                                                                                                 |
| 9   | 2025_09_MIN_DET | kickoff − 1 h                            | v_fix_structural          | -0.49          | input difference                                 | QB availability (43%) | ✓       | the estimator has no QB input; MIN's QB changed                                                                   |
| 10  | 2025_10_DET_WAS | kickoff − 1 h                            | margin-rating             | +0.52          | input difference                                 | QB availability (41%) | ✓       | margin model has no QB input; WAS started its backup                                                              |
| 11  | 2025_10_JAX_HOU | kickoff − 24 h                           | v_fix_structural_isotonic | +0.37          | input difference                                 | QB availability (42%) | ✓       | estimator has no QB input; HOU's starter was out                                                                  |
| 12  | 2025_12_ATL_NO  | kickoff − 24 h                           | v_fix_structural          | -0.38          | input difference                                 | rest and travel (42%) | ✓       | the estimator has no rest or travel input                                                                         |
| 13  | 2025_12_CLE_LV  | kickoff − 1 h                            | v_fix_structural_isotonic | -0.66          | valuation difference                             | other (44%)           | ✓       | the isotonic calibration map dominates                                                                            |
| 14  | 2025_13_CIN_BAL | kickoff − 24 h                           | margin-rating             | +0.30          | valuation difference                             | home field (40%)      | ✗       | the gap came from CIN's starting QB returning (priced by the market, unknown to the margin model), not home field |
| 15  | 2025_13_HOU_IND | kickoff − 24 h forecast at kickoff − 1 h | v_current                 | -0.21          | (none)                                           | other (41%)           | ✗       | no label at all: a gap left unclassified                                                                          |
| 16  | 2025_15_LV_PHI  | kickoff − 24 h                           | v_fix_structural_beta     | -0.61          | valuation difference                             | other (69%)           | ✓       | beta calibration map                                                                                              |
| 17  | 2025_15_NYJ_JAX | kickoff − 24 h                           | v_fix_structural_beta     | -0.71          | valuation difference                             | other (65%)           | ✓       | beta calibration map                                                                                              |
| 18  | 2025_17_BAL_GB  | kickoff − 24 h forecast at kickoff − 1 h | efficiency                | +0.31          | information timing, input difference, structural | team rating (45%)     | ✓       | timing, the starter's doubtful status, and rating                                                                 |
| 19  | 2025_18_GB_MIN  | kickoff − 24 h forecast at kickoff − 1 h | efficiency                | -2.42          | information timing, structural                   | team rating (86%)     | ✓       | week 18 rest of starters, priced late                                                                             |
| 20  | 2025_18_KC_LV   | kickoff − 24 h forecast at kickoff − 1 h | efficiency                | -0.73          | information timing, structural                   | team rating (62%)     | ✓       | week 18 rest of starters, priced late                                                                             |
| 21  | 2025_18_LAC_DEN | kickoff − 24 h forecast at kickoff − 1 h | efficiency                | -1.55          | information timing, structural                   | team rating (79%)     | ✓       | week 18 rest of starters, priced late                                                                             |
| 22  | 2025_02_PHI_KC  | kickoff − 24 h forecast at kickoff − 1 h | v_fix_structural          | -0.22          | (none)                                           | other (40%)           | ✗       | no label at all                                                                                                   |
| 23  | 2025_13_GB_DET  | kickoff − 24 h forecast at kickoff − 1 h | v_fix_structural          | -0.22          | (none)                                           | other (41%)           | ✗       | no label at all                                                                                                   |
| 24  | 2025_16_JAX_DEN | kickoff − 1 h                            | v_current                 | -0.21          | (none)                                           | other (42%)           | ✗       | no label at all                                                                                                   |

## Round 3 — revision 2, fresh sample

| #   | Game            | Decision                                 | Model                     | Gap (log-odds) | Labels                                           | Dominant              | Verdict | Reason                                                                                                                               |
| --- | --------------- | ---------------------------------------- | ------------------------- | -------------- | ------------------------------------------------ | --------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | 2025_09_ATL_NE  | kickoff − 24 h                           | team-stats-logistic       | -1.09          | structural                                       | team rating (78%)     | ✓       | rating difference                                                                                                                    |
| 2   | 2025_10_CLE_NYJ | kickoff − 24 h                           | efficiency                | +0.98          | structural                                       | team rating (90%)     | ✓       | rating difference                                                                                                                    |
| 3   | 2025_11_GB_NYG  | kickoff − 1 h                            | efficiency                | +0.22          | input difference, unexplained                    | —                     | ✓       | efficiency model has no QB input; NYG's QB situation                                                                                 |
| 4   | 2025_12_PIT_CHI | kickoff − 24 h                           | elo                       | -0.23          | structural                                       | team rating (61%)     | ✗       | PIT's starter was listed Questionable at −24 h and the market priced it; the unconfirmed-input rule did not fire (QB gap under 0.10) |
| 5   | 2025_13_BUF_PIT | kickoff − 1 h                            | efficiency                | -0.22          | structural                                       | team rating (58%)     | ✓       | rating difference                                                                                                                    |
| 6   | 2025_13_MIN_SEA | kickoff − 24 h                           | efficiency                | -0.83          | input difference, structural                     | team rating (69%)     | ✓       | no QB input; MIN started a backup                                                                                                    |
| 7   | 2025_15_IND_SEA | kickoff − 1 h                            | efficiency                | -1.65          | input difference, structural                     | team rating (67%)     | ✓       | no QB input; IND's QB situation changed by kickoff                                                                                   |
| 8   | 2025_16_CIN_MIA | kickoff − 1 h                            | efficiency                | +0.94          | input difference                                 | QB availability (54%) | ✓       | no QB input; MIA changed starters                                                                                                    |
| 9   | 2025_16_KC_TEN  | kickoff − 24 h                           | team-stats-logistic       | -0.53          | valuation difference                             | other (47%)           | ✗       | KC's starter was out; the market priced it but the −24 h inputs did not have it, and the label went to the model's turnover terms    |
| 10  | 2025_16_LV_HOU  | kickoff − 24 h                           | efficiency                | -0.37          | unexplained                                      | —                     | ✓       | offsetting parts, no clear source                                                                                                    |
| 11  | 2025_18_BAL_PIT | kickoff − 1 h                            | team-stats-logistic       | +0.38          | valuation difference                             | other (51%)           | ✓       | the box-score model weighs turnover rates the market does not                                                                        |
| 12  | 2025_18_IND_HOU | kickoff − 1 h                            | elo                       | -0.22          | unexplained                                      | —                     | ✓       | small gap, no clear source                                                                                                           |
| 13  | 2025_18_NYJ_BUF | kickoff − 24 h                           | team-stats-logistic       | +0.47          | valuation difference                             | other (80%)           | ✓       | turnover-rate terms                                                                                                                  |
| 14  | 2025_18_WAS_PHI | kickoff − 24 h forecast at kickoff − 1 h | efficiency                | +0.40          | information timing, input difference, structural | team rating (41%)     | ✓       | late moves for week 18 rest, plus missing injury input                                                                               |
| 15  | 2025_19_BUF_JAX | kickoff − 1 h                            | v_fix_structural_isotonic | +0.24          | unexplained                                      | —                     | ✓       | mixed parts                                                                                                                          |
| 16  | 2025_19_SF_PHI  | kickoff − 1 h                            | margin-rating             | -0.27          | unexplained                                      | —                     | ✓       | mixed parts                                                                                                                          |
| 17  | 2025_01_DET_GB  | kickoff − 24 h forecast at kickoff − 1 h | team-stats-logistic       | +0.42          | information timing, structural                   | team rating (61%)     | ✓       | the market moved after the forecast                                                                                                  |
| 18  | 2025_01_HOU_LA  | kickoff − 24 h                           | rest                      | -0.21          | valuation difference                             | rest and travel (52%) | ✓       | the rest specialist weighs travel more than the market                                                                               |
| 19  | 2025_03_IND_TEN | kickoff − 24 h forecast at kickoff − 1 h | margin-rating             | +0.21          | information timing, unexplained                  | —                     | ✓       | the market moved after the forecast                                                                                                  |
| 20  | 2025_05_LV_IND  | kickoff − 24 h forecast at kickoff − 1 h | elo                       | -0.28          | information timing, structural                   | team rating (79%)     | ✓       | the market moved after the forecast                                                                                                  |

The same 44 earlier cases under revision 2 are in `hand-check-recheck.json`
(41 right; still wrong: round 1 #11, round 2 #13 and #14).
