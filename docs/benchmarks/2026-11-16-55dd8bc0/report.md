# Market consensus benchmark

Run `2026-11-16-55dd8bc0` on 2026-11-16T03:43:06.720Z. Train seasons 2020, 2021, 2022, 2023, 2024; test seasons 2025. Market data: 18581 consensus rows from the-odds-api (latest snapshot 2026-02-08T23:20:37.000Z, 694 fetches). Rules: D-153 — matched decision time, intersection of games, ties excluded, bootstrap interval before any verdict.

## legacy-estimator (`legacy@16d19998e1ef9504`) vs market-consensus:offset-1h

Decision time: **kickoff − 1 h**. Games: **284** (intersection where both forecasters priced the game and the result was not a tie). Dropped: ties 1, no outcome 0, no model forecast 0, no market forecast 0, duplicates 0, training-season games refused 1408. Train seasons 2020, 2021, 2022, 2023, 2024; test seasons 2025.

| Forecaster                 | Brier  | Log loss | Accuracy | ECE    | Calib. slope | Calib. intercept | Mean  | p − ½ |     |
| -------------------------- | ------ | -------- | -------- | ------ | ------------ | ---------------- | ----- | ----- | --- |
| legacy-estimator           | 0.2223 | 0.6349   | 63.7%    | 0.0457 | 1.601        | -0.010           | 0.095 |
| market-consensus:offset-1h | 0.2116 | 0.6089   | 66.9%    | 0.0484 | 1.008        | -0.043           | 0.168 |

**Brier skill score** vs market: -0.0505. **Log-loss difference** (model − market): 0.0260.

| Paired difference (model − market) | mean   | bootstrap 95%     | DM statistic | p (two-sided) |
| ---------------------------------- | ------ | ----------------- | ------------ | ------------- |
| Brier                              | 0.0107 | [-0.0025, 0.0267] | 1.512        | 0.1305        |
| Log loss                           | 0.0260 | [-0.0044, 0.0616] | 1.649        | 0.0992        |

### Verdict: **indistinguishable from market**

Read from the bootstrap interval on the Brier difference (2000 resamples, seed 20261116); negative means the model is better. The Diebold–Mariano statistic is at lag 0, the paired t-test on independent games.

### Calibration

![reliability](reliability-legacy-estimator.svg) ![sharpness](sharpness-legacy-estimator.svg)

| Bin     | n model | mean p | hit rate | n market | mean p | hit rate |
| ------- | ------- | ------ | -------- | -------- | ------ | -------- |
| 0.0–0.1 | 0       | —      | —        | 0        | —      | —        |
| 0.1–0.2 | 0       | —      | —        | 8        | 0.166  | 0.125    |
| 0.2–0.3 | 8       | 0.263  | 0.125    | 27       | 0.248  | 0.222    |
| 0.3–0.4 | 33      | 0.363  | 0.273    | 38       | 0.351  | 0.395    |
| 0.4–0.5 | 61      | 0.443  | 0.426    | 47       | 0.447  | 0.404    |
| 0.5–0.6 | 105     | 0.538  | 0.581    | 42       | 0.552  | 0.595    |
| 0.6–0.7 | 53      | 0.638  | 0.642    | 50       | 0.640  | 0.580    |
| 0.7–0.8 | 22      | 0.736  | 0.864    | 43       | 0.747  | 0.698    |
| 0.8–0.9 | 2       | 0.830  | 1.000    | 29       | 0.857  | 0.931    |
| 0.9–1.0 | 0       | —      | —        | 0        | —      | —        |

### Market favourite bands (does the model under-rate favourites?)

| Segment | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| 50–60   | 89  | 0.2402      | 0.2439       | -0.0037            | 0.553            | 0.512         | 59.6%    |
| 60–70   | 88  | 0.2497      | 0.2443       | 0.0055             | 0.644            | 0.550         | 59.1%    |
| 70–80   | 70  | 0.2146      | 0.2017       | 0.0129             | 0.749            | 0.613         | 72.9%    |
| 80+     | 37  | 0.1289      | 0.0753       | 0.0536             | 0.852            | 0.680         | 91.9%    |

### Season stage

| Segment          | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ---------------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| early (wk 1–6)   | 92  | 0.2459      | 0.2170       | 0.0289             | 0.649            | 0.547         | 67.4%    |
| mid (wk 7–12)    | 85  | 0.2104      | 0.1935       | 0.0169             | 0.672            | 0.580         | 74.1%    |
| late (wk 13+)    | 94  | 0.2111      | 0.2266       | -0.0156            | 0.689            | 0.591         | 58.5%    |
| playoffs ⚠ small | 13  | 0.2146      | 0.1833       | 0.0313             | 0.629            | 0.535         | 76.9%    |

### Favourite side

| Segment        | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| -------------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| home favourite | 163 | 0.2200      | 0.2066       | 0.0135             | 0.685            | 0.584         | 68.1%    |
| away favourite | 120 | 0.2250      | 0.2182       | 0.0068             | 0.647            | 0.554         | 65.8%    |
| pick ⚠ small   | 1   | 0.2756      | 0.2500       | 0.0256             | 0.500            | 0.525         | 0.0%     |

### Season

| Segment | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| 2025    | 284 | 0.2223      | 0.2116       | 0.0107             | 0.668            | 0.571         | 66.9%    |

### Where model and market disagree most (top decile of |model − market|)

28 games with a gap ≥ 0.224: model Brier 0.2407, market Brier 0.1962; the model's side won 16, the market's side won 20.

| Game            | Model p(home) | Market p(home) | Home won |
| --------------- | ------------- | -------------- | -------- |
| 2025_04_CIN_DEN | 0.446         | 0.787          | yes      |
| 2025_02_CLE_BAL | 0.525         | 0.859          | yes      |
| 2025_15_LAC_KC  | 0.379         | 0.704          | no       |
| 2025_18_LAC_DEN | 0.567         | 0.887          | yes      |
| 2025_09_BAL_MIA | 0.537         | 0.218          | no       |
| 2025_11_KC_DEN  | 0.644         | 0.343          | yes      |
| 2025_08_BUF_CAR | 0.531         | 0.233          | no       |
| 2025_06_CIN_GB  | 0.592         | 0.882          | yes      |
| 2025_18_GB_MIN  | 0.544         | 0.831          | yes      |
| 2025_16_CIN_MIA | 0.645         | 0.359          | no       |
| 2025_17_DET_MIN | 0.528         | 0.250          | yes      |
| 2025_05_DET_CIN | 0.455         | 0.183          | no       |
| 2025_16_PIT_DET | 0.500         | 0.768          | no       |
| 2025_01_TEN_DEN | 0.525         | 0.792          | yes      |
| 2025_14_CHI_GB  | 0.463         | 0.727          | yes      |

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
