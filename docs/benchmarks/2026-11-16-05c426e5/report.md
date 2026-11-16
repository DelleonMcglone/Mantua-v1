# Market consensus benchmark

Run `2026-11-16-05c426e5` on 2026-11-16T03:31:39.558Z. Train seasons 2020, 2021, 2022, 2023, 2024; test seasons 2025. Market data: 18581 consensus rows from the-odds-api (latest snapshot 2026-02-08T23:20:37.000Z, 694 fetches). Rules: D-153 — matched decision time, intersection of games, ties excluded, bootstrap interval before any verdict.

## legacy-estimator (`legacy@b4f3f3140569d094`) vs market-consensus:offset-1h

Decision time: **kickoff − 1 h**. Games: **284** (intersection where both forecasters priced the game and the result was not a tie). Dropped: ties 1, no outcome 0, no model forecast 0, no market forecast 0, duplicates 0, training-season games refused 1408. Train seasons 2020, 2021, 2022, 2023, 2024; test seasons 2025.

| Forecaster                 | Brier  | Log loss | Accuracy | ECE    | Calib. slope | Calib. intercept | Mean  | p − ½ |     |
| -------------------------- | ------ | -------- | -------- | ------ | ------------ | ---------------- | ----- | ----- | --- |
| legacy-estimator           | 0.2340 | 0.6604   | 59.9%    | 0.0314 | 1.144        | 0.031            | 0.093 |
| market-consensus:offset-1h | 0.2116 | 0.6089   | 66.9%    | 0.0484 | 1.008        | -0.043           | 0.168 |

**Brier skill score** vs market: -0.1058. **Log-loss difference** (model − market): 0.0515.

| Paired difference (model − market) | mean   | bootstrap 95%    | DM statistic | p (two-sided) |
| ---------------------------------- | ------ | ---------------- | ------------ | ------------- |
| Brier                              | 0.0224 | [0.0109, 0.0355] | 3.240        | 0.0012        |
| Log loss                           | 0.0515 | [0.0245, 0.0816] | 3.309        | 0.0009        |

### Verdict: **worse than market**

Read from the bootstrap interval on the Brier difference (2000 resamples, seed 20261116); negative means the model is better. The Diebold–Mariano statistic is at lag 0, the paired t-test on independent games.

### Calibration

![reliability](reliability-legacy-estimator.svg) ![sharpness](sharpness-legacy-estimator.svg)

| Bin     | n model | mean p | hit rate | n market | mean p | hit rate |
| ------- | ------- | ------ | -------- | -------- | ------ | -------- |
| 0.0–0.1 | 0       | —      | —        | 0        | —      | —        |
| 0.1–0.2 | 0       | —      | —        | 8        | 0.166  | 0.125    |
| 0.2–0.3 | 3       | 0.290  | 0.333    | 27       | 0.248  | 0.222    |
| 0.3–0.4 | 43      | 0.366  | 0.395    | 38       | 0.351  | 0.395    |
| 0.4–0.5 | 68      | 0.451  | 0.441    | 47       | 0.447  | 0.404    |
| 0.5–0.6 | 90      | 0.548  | 0.522    | 42       | 0.552  | 0.595    |
| 0.6–0.7 | 68      | 0.641  | 0.706    | 50       | 0.640  | 0.580    |
| 0.7–0.8 | 11      | 0.728  | 0.727    | 43       | 0.747  | 0.698    |
| 0.8–0.9 | 1       | 0.826  | 1.000    | 29       | 0.857  | 0.931    |
| 0.9–1.0 | 0       | —      | —        | 0        | —      | —        |

### Market favourite bands (does the model under-rate favourites?)

| Segment | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| 50–60   | 89  | 0.2467      | 0.2439       | 0.0028             | 0.553            | 0.526         | 59.6%    |
| 60–70   | 88  | 0.2631      | 0.2443       | 0.0188             | 0.644            | 0.569         | 59.1%    |
| 70–80   | 70  | 0.2184      | 0.2017       | 0.0167             | 0.749            | 0.604         | 72.9%    |
| 80+     | 37  | 0.1640      | 0.0753       | 0.0887             | 0.852            | 0.638         | 91.9%    |

### Season stage

| Segment          | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ---------------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| early (wk 1–6)   | 92  | 0.2401      | 0.2170       | 0.0231             | 0.649            | 0.571         | 67.4%    |
| mid (wk 7–12)    | 85  | 0.2206      | 0.1935       | 0.0271             | 0.672            | 0.577         | 74.1%    |
| late (wk 13+)    | 94  | 0.2397      | 0.2266       | 0.0131             | 0.689            | 0.579         | 58.5%    |
| playoffs ⚠ small | 13  | 0.2369      | 0.1833       | 0.0537             | 0.629            | 0.519         | 76.9%    |

### Favourite side

| Segment        | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| -------------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| home favourite | 163 | 0.2273      | 0.2066       | 0.0207             | 0.685            | 0.586         | 68.1%    |
| away favourite | 120 | 0.2438      | 0.2182       | 0.0256             | 0.647            | 0.557         | 65.8%    |
| pick ⚠ small   | 1   | 0.1553      | 0.2500       | -0.0947            | 0.500            | 0.394         | 0.0%     |

### Season

| Segment | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| 2025    | 284 | 0.2340      | 0.2116       | 0.0224             | 0.668            | 0.573         | 66.9%    |

### Where model and market disagree most (top decile of |model − market|)

28 games with a gap ≥ 0.222: model Brier 0.2430, market Brier 0.1436; the model's side won 17, the market's side won 23.

| Game            | Model p(home) | Market p(home) | Home won |
| --------------- | ------------- | -------------- | -------- |
| 2025_17_DEN_KC  | 0.594         | 0.128          | no       |
| 2025_04_CIN_DEN | 0.369         | 0.787          | yes      |
| 2025_18_LAC_DEN | 0.501         | 0.887          | yes      |
| 2025_18_MIA_NE  | 0.497         | 0.871          | yes      |
| 2025_05_DET_CIN | 0.530         | 0.183          | no       |
| 2025_09_BAL_MIA | 0.526         | 0.218          | no       |
| 2025_17_DET_MIN | 0.558         | 0.250          | yes      |
| 2025_06_CIN_GB  | 0.575         | 0.882          | yes      |
| 2025_16_PIT_DET | 0.482         | 0.768          | no       |
| 2025_18_GB_MIN  | 0.551         | 0.831          | yes      |
| 2025_15_NYJ_JAX | 0.596         | 0.874          | yes      |
| 2025_01_TEN_DEN | 0.516         | 0.792          | yes      |
| 2025_05_SF_LA   | 0.514         | 0.788          | no       |
| 2025_18_TEN_JAX | 0.590         | 0.858          | yes      |
| 2025_09_LAC_TEN | 0.452         | 0.191          | no       |

## elo-walk-forward (`elo@k20-h55-c0.667`) vs market-consensus:offset-1h

Decision time: **kickoff − 1 h**. Games: **284** (intersection where both forecasters priced the game and the result was not a tie). Dropped: ties 1, no outcome 0, no model forecast 0, no market forecast 0, duplicates 0, training-season games refused 1408. Train seasons 2020, 2021, 2022, 2023, 2024; test seasons 2025.

| Forecaster                 | Brier  | Log loss | Accuracy | ECE    | Calib. slope | Calib. intercept | Mean  | p − ½ |     |
| -------------------------- | ------ | -------- | -------- | ------ | ------------ | ---------------- | ----- | ----- | --- |
| elo-walk-forward           | 0.2254 | 0.6423   | 65.1%    | 0.0550 | 0.825        | -0.094           | 0.160 |
| market-consensus:offset-1h | 0.2116 | 0.6089   | 66.9%    | 0.0484 | 1.008        | -0.043           | 0.168 |

**Brier skill score** vs market: -0.0650. **Log-loss difference** (model − market): 0.0334.

| Paired difference (model − market) | mean   | bootstrap 95%    | DM statistic | p (two-sided) |
| ---------------------------------- | ------ | ---------------- | ------------ | ------------- |
| Brier                              | 0.0138 | [0.0033, 0.0247] | 2.619        | 0.0088        |
| Log loss                           | 0.0334 | [0.0094, 0.0576] | 2.782        | 0.0054        |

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
