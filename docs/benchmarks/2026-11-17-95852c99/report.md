# Market consensus benchmark

Run `2026-11-17-95852c99` on 2026-11-17T01:01:33.769Z. Train seasons 2020, 2021, 2022, 2023, 2024; test seasons 2025. Market data: 18581 consensus rows from the-odds-api (latest snapshot 2026-02-08T23:20:37.000Z, 694 fetches). Rules: D-153 — matched decision time, intersection of games, ties excluded, bootstrap interval before any verdict.

## legacy-estimator (`legacy@626fee4aa352a130`) vs market-consensus:offset-1h

Decision time: **kickoff − 1 h**. Games: **284** (intersection where both forecasters priced the game and the result was not a tie). Dropped: ties 1, no outcome 0, no model forecast 0, no market forecast 0, duplicates 0, training-season games refused 1408. Train seasons 2020, 2021, 2022, 2023, 2024; test seasons 2025.

| Forecaster                 | Brier  | Log loss | Accuracy | ECE    | Calib. slope | Calib. intercept | Mean  | p − ½ |     |
| -------------------------- | ------ | -------- | -------- | ------ | ------------ | ---------------- | ----- | ----- | --- |
| legacy-estimator           | 0.2191 | 0.6254   | 65.1%    | 0.0816 | 1.085        | 0.058            | 0.129 |
| market-consensus:offset-1h | 0.2116 | 0.6089   | 66.9%    | 0.0484 | 1.008        | -0.043           | 0.168 |

**Brier skill score** vs market: -0.0352. **Log-loss difference** (model − market): 0.0165.

| Paired difference (model − market) | mean   | bootstrap 95%     | DM statistic | p (two-sided) |
| ---------------------------------- | ------ | ----------------- | ------------ | ------------- |
| Brier                              | 0.0075 | [-0.0049, 0.0203] | 1.172        | 0.2411        |
| Log loss                           | 0.0165 | [-0.0106, 0.0441] | 1.167        | 0.2432        |

### Verdict: **indistinguishable from market**

Read from the bootstrap interval on the Brier difference (2000 resamples, seed 20261116); negative means the model is better. The Diebold–Mariano statistic is at lag 0, the paired t-test on independent games.

### Calibration

![reliability](reliability-legacy-estimator.svg) ![sharpness](sharpness-legacy-estimator.svg)

| Bin     | n model | mean p | hit rate | n market | mean p | hit rate |
| ------- | ------- | ------ | -------- | -------- | ------ | -------- |
| 0.0–0.1 | 0       | —      | —        | 0        | —      | —        |
| 0.1–0.2 | 8       | 0.164  | 0.000    | 8        | 0.166  | 0.125    |
| 0.2–0.3 | 22      | 0.264  | 0.500    | 27       | 0.248  | 0.222    |
| 0.3–0.4 | 37      | 0.362  | 0.297    | 38       | 0.351  | 0.395    |
| 0.4–0.5 | 49      | 0.453  | 0.388    | 47       | 0.447  | 0.404    |
| 0.5–0.6 | 90      | 0.542  | 0.611    | 42       | 0.552  | 0.595    |
| 0.6–0.7 | 36      | 0.646  | 0.611    | 50       | 0.640  | 0.580    |
| 0.7–0.8 | 21      | 0.739  | 0.667    | 43       | 0.747  | 0.698    |
| 0.8–0.9 | 19      | 0.843  | 0.947    | 29       | 0.857  | 0.931    |
| 0.9–1.0 | 2       | 0.919  | 1.000    | 0        | —      | —        |

### Market favourite bands (does the model under-rate favourites?)

| Segment | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| 50–60   | 89  | 0.2394      | 0.2439       | -0.0045            | 0.553            | 0.519         | 59.6%    |
| 60–70   | 88  | 0.2573      | 0.2443       | 0.0130             | 0.644            | 0.578         | 59.1%    |
| 70–80   | 70  | 0.2072      | 0.2017       | 0.0056             | 0.749            | 0.669         | 72.9%    |
| 80+     | 37  | 0.1019      | 0.0753       | 0.0266             | 0.852            | 0.765         | 91.9%    |

### Season stage

| Segment          | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ---------------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| early (wk 1–6)   | 92  | 0.2450      | 0.2170       | 0.0280             | 0.649            | 0.564         | 67.4%    |
| mid (wk 7–12)    | 85  | 0.2001      | 0.1935       | 0.0065             | 0.672            | 0.617         | 74.1%    |
| late (wk 13+)    | 94  | 0.2167      | 0.2266       | -0.0099            | 0.689            | 0.640         | 58.5%    |
| playoffs ⚠ small | 13  | 0.1769      | 0.1833       | -0.0064            | 0.629            | 0.586         | 76.9%    |

### Favourite side

| Segment        | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| -------------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| home favourite | 163 | 0.2144      | 0.2066       | 0.0079             | 0.685            | 0.611         | 68.1%    |
| away favourite | 120 | 0.2250      | 0.2182       | 0.0068             | 0.647            | 0.600         | 65.8%    |
| pick ⚠ small   | 1   | 0.2756      | 0.2500       | 0.0256             | 0.500            | 0.525         | 0.0%     |

### Season

| Segment | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| 2025    | 284 | 0.2191      | 0.2116       | 0.0075             | 0.668            | 0.606         | 66.9%    |

### Where model and market disagree most (top decile of |model − market|)

28 games with a gap ≥ 0.192: model Brier 0.2796, market Brier 0.2045; the model's side won 14, the market's side won 19.

| Game            | Model p(home) | Market p(home) | Home won |
| --------------- | ------------- | -------------- | -------- |
| 2025_18_GB_MIN  | 0.480         | 0.831          | yes      |
| 2025_16_CIN_MIA | 0.694         | 0.359          | no       |
| 2025_02_CLE_BAL | 0.525         | 0.859          | yes      |
| 2025_09_BAL_MIA | 0.522         | 0.218          | no       |
| 2025_18_LAC_DEN | 0.592         | 0.887          | yes      |
| 2025_16_NE_BAL  | 0.339         | 0.631          | no       |
| 2025_01_TEN_DEN | 0.525         | 0.792          | yes      |
| 2025_01_DAL_PHI | 0.525         | 0.785          | yes      |
| 2025_08_CHI_BAL | 0.313         | 0.573          | yes      |
| 2025_04_CIN_DEN | 0.530         | 0.787          | yes      |
| 2025_11_KC_DEN  | 0.598         | 0.343          | yes      |
| 2025_15_LAC_KC  | 0.449         | 0.704          | no       |
| 2025_12_IND_KC  | 0.383         | 0.634          | yes      |
| 2025_05_SF_LA   | 0.548         | 0.788          | no       |
| 2025_10_BAL_MIN | 0.569         | 0.332          | no       |

## elo-walk-forward (`elo@k20-h55-c0.667`) vs market-consensus:offset-1h

Decision time: **kickoff − 1 h**. Games: **284** (intersection where both forecasters priced the game and the result was not a tie). Dropped: ties 1, no outcome 0, no model forecast 0, no market forecast 0, duplicates 0, training-season games refused 1408. Train seasons 2020, 2021, 2022, 2023, 2024; test seasons 2025.

| Forecaster                 | Brier  | Log loss | Accuracy | ECE    | Calib. slope | Calib. intercept | Mean  | p − ½ |     |
| -------------------------- | ------ | -------- | -------- | ------ | ------------ | ---------------- | ----- | ----- | --- |
| elo-walk-forward           | 0.2254 | 0.6423   | 65.1%    | 0.0550 | 0.825        | -0.094           | 0.160 |
| market-consensus:offset-1h | 0.2116 | 0.6089   | 66.9%    | 0.0484 | 1.008        | -0.043           | 0.168 |

**Brier skill score** vs market: -0.0650. **Log-loss difference** (model − market): 0.0334.

| Paired difference (model − market) | mean   | bootstrap 95%    | DM statistic | p (two-sided) |
| ---------------------------------- | ------ | ---------------- | ------------ | ------------- |
| Brier                              | 0.0138 | [0.0038, 0.0242] | 2.619        | 0.0088        |
| Log loss                           | 0.0334 | [0.0101, 0.0579] | 2.782        | 0.0054        |

### Verdict: **worse than market**

Read from the bootstrap interval on the Brier difference (2000 resamples, seed 20261116); negative means the model is better. The Diebold–Mariano statistic is at lag 0, the paired t-test on independent games.

### Calibration

![reliability](reliability-elo-walk-forward.svg) ![sharpness](sharpness-elo-walk-forward.svg)

| Bin     | n model | mean p | hit rate | n market | mean p | hit rate |
| ------- | ------- | ------ | -------- | -------- | ------ | -------- |
| 0.0–0.1 | 0       | —      | —        | 0        | —      | —        |
| 0.1–0.2 | 5       | 0.160  | 0.400    | 8        | 0.166  | 0.125    |
| 0.2–0.3 | 27      | 0.256  | 0.333    | 27       | 0.248  | 0.222    |
| 0.3–0.4 | 19      | 0.361  | 0.316    | 38       | 0.351  | 0.395    |
| 0.4–0.5 | 54      | 0.453  | 0.352    | 47       | 0.447  | 0.404    |
| 0.5–0.6 | 48      | 0.546  | 0.542    | 42       | 0.552  | 0.595    |
| 0.6–0.7 | 55      | 0.643  | 0.600    | 50       | 0.640  | 0.580    |
| 0.7–0.8 | 44      | 0.743  | 0.705    | 43       | 0.747  | 0.698    |
| 0.8–0.9 | 29      | 0.845  | 0.793    | 29       | 0.857  | 0.931    |
| 0.9–1.0 | 3       | 0.912  | 1.000    | 0        | —      | —        |

### Market favourite bands (does the model under-rate favourites?)

| Segment | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| 50–60   | 89  | 0.2519      | 0.2439       | 0.0081             | 0.553            | 0.539         | 59.6%    |
| 60–70   | 88  | 0.2605      | 0.2443       | 0.0162             | 0.644            | 0.625         | 59.1%    |
| 70–80   | 70  | 0.2158      | 0.2017       | 0.0141             | 0.749            | 0.721         | 72.9%    |
| 80+     | 37  | 0.0962      | 0.0753       | 0.0209             | 0.852            | 0.803         | 91.9%    |

### Season stage

| Segment          | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ---------------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| early (wk 1–6)   | 92  | 0.2355      | 0.2170       | 0.0185             | 0.649            | 0.636         | 67.4%    |
| mid (wk 7–12)    | 85  | 0.2016      | 0.1935       | 0.0080             | 0.672            | 0.644         | 74.1%    |
| late (wk 13+)    | 94  | 0.2400      | 0.2266       | 0.0134             | 0.689            | 0.664         | 58.5%    |
| playoffs ⚠ small | 13  | 0.2040      | 0.1833       | 0.0207             | 0.629            | 0.580         | 76.9%    |

### Favourite side

| Segment        | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| -------------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| home favourite | 163 | 0.2144      | 0.2066       | 0.0078             | 0.685            | 0.683         | 68.1%    |
| away favourite | 120 | 0.2406      | 0.2182       | 0.0224             | 0.647            | 0.594         | 65.8%    |
| pick ⚠ small   | 1   | 0.1892      | 0.2500       | -0.0608            | 0.500            | 0.435         | 0.0%     |

### Season

| Segment | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| 2025    | 284 | 0.2254      | 0.2116       | 0.0138             | 0.668            | 0.645         | 66.9%    |

### Where model and market disagree most (top decile of |model − market|)

28 games with a gap ≥ 0.153: model Brier 0.3054, market Brier 0.1988; the model's side won 11, the market's side won 20.

| Game            | Model p(home) | Market p(home) | Home won |
| --------------- | ------------- | -------------- | -------- |
| 2025_17_DAL_WAS | 0.545         | 0.213          | no       |
| 2025_17_DEN_KC  | 0.448         | 0.128          | no       |
| 2025_06_LA_BAL  | 0.560         | 0.247          | no       |
| 2025_18_GB_MIN  | 0.527         | 0.831          | yes      |
| 2025_16_CIN_MIA | 0.652         | 0.359          | no       |
| 2025_21_NE_DEN  | 0.636         | 0.350          | no       |
| 2025_05_HOU_BAL | 0.704         | 0.446          | no       |
| 2025_18_WAS_PHI | 0.865         | 0.612          | no       |
| 2025_01_ARI_NO  | 0.527         | 0.297          | no       |
| 2025_16_KC_TEN  | 0.169         | 0.394          | yes      |
| 2025_17_DET_MIN | 0.466         | 0.250          | yes      |
| 2025_18_LAC_DEN | 0.674         | 0.887          | yes      |
| 2025_09_BAL_MIA | 0.430         | 0.218          | no       |
| 2025_09_CHI_CIN | 0.620         | 0.413          | no       |
| 2025_11_KC_DEN  | 0.545         | 0.343          | yes      |
