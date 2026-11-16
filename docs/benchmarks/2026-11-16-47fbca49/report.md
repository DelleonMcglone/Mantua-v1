# Market consensus benchmark

Run `2026-11-16-47fbca49` on 2026-11-16T03:43:07.681Z. Train seasons 2020, 2021, 2022, 2023, 2024; test seasons 2025. Market data: 18581 consensus rows from the-odds-api (latest snapshot 2026-02-08T23:20:37.000Z, 694 fetches). Rules: D-153 — matched decision time, intersection of games, ties excluded, bootstrap interval before any verdict.

## legacy-estimator (`legacy@16d19998e1ef9504`) vs market-consensus:closing

Decision time: **the closing line (decision time = kickoff)**. Games: **284** (intersection where both forecasters priced the game and the result was not a tie). Dropped: ties 1, no outcome 0, no model forecast 0, no market forecast 0, duplicates 0, training-season games refused 1408. Train seasons 2020, 2021, 2022, 2023, 2024; test seasons 2025.

| Forecaster               | Brier  | Log loss | Accuracy | ECE    | Calib. slope | Calib. intercept | Mean  | p − ½ |     |
| ------------------------ | ------ | -------- | -------- | ------ | ------------ | ---------------- | ----- | ----- | --- |
| legacy-estimator         | 0.2223 | 0.6349   | 63.7%    | 0.0457 | 1.601        | -0.010           | 0.095 |
| market-consensus:closing | 0.2111 | 0.6077   | 65.8%    | 0.0328 | 1.019        | -0.050           | 0.169 |

**Brier skill score** vs market: -0.0531. **Log-loss difference** (model − market): 0.0273.

| Paired difference (model − market) | mean   | bootstrap 95%     | DM statistic | p (two-sided) |
| ---------------------------------- | ------ | ----------------- | ------------ | ------------- |
| Brier                              | 0.0112 | [-0.0019, 0.0274] | 1.578        | 0.1146        |
| Log loss                           | 0.0273 | [-0.0029, 0.0630] | 1.721        | 0.0852        |

### Verdict: **indistinguishable from market**

Read from the bootstrap interval on the Brier difference (2000 resamples, seed 20261116); negative means the model is better. The Diebold–Mariano statistic is at lag 0, the paired t-test on independent games.

### Calibration

![reliability](reliability-legacy-estimator.svg) ![sharpness](sharpness-legacy-estimator.svg)

| Bin     | n model | mean p | hit rate | n market | mean p | hit rate |
| ------- | ------- | ------ | -------- | -------- | ------ | -------- |
| 0.0–0.1 | 0       | —      | —        | 0        | —      | —        |
| 0.1–0.2 | 0       | —      | —        | 8        | 0.168  | 0.125    |
| 0.2–0.3 | 8       | 0.263  | 0.125    | 27       | 0.249  | 0.222    |
| 0.3–0.4 | 33      | 0.363  | 0.273    | 38       | 0.351  | 0.368    |
| 0.4–0.5 | 61      | 0.443  | 0.426    | 44       | 0.444  | 0.455    |
| 0.5–0.6 | 105     | 0.538  | 0.581    | 45       | 0.550  | 0.533    |
| 0.6–0.7 | 53      | 0.638  | 0.642    | 51       | 0.643  | 0.588    |
| 0.7–0.8 | 22      | 0.736  | 0.864    | 42       | 0.748  | 0.714    |
| 0.8–0.9 | 2       | 0.830  | 1.000    | 29       | 0.857  | 0.931    |
| 0.9–1.0 | 0       | —      | —        | 0        | —      | —        |

### Market favourite bands (does the model under-rate favourites?)

| Segment | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| 50–60   | 89  | 0.2392      | 0.2487       | -0.0095            | 0.553            | 0.509         | 53.9%    |
| 60–70   | 89  | 0.2526      | 0.2407       | 0.0119             | 0.646            | 0.550         | 60.7%    |
| 70–80   | 69  | 0.2116      | 0.1973       | 0.0142             | 0.749            | 0.613         | 73.9%    |
| 80+     | 37  | 0.1289      | 0.0752       | 0.0537             | 0.852            | 0.680         | 91.9%    |

### Season stage

| Segment          | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ---------------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| early (wk 1–6)   | 92  | 0.2459      | 0.2171       | 0.0289             | 0.650            | 0.545         | 66.3%    |
| mid (wk 7–12)    | 85  | 0.2104      | 0.1924       | 0.0180             | 0.672            | 0.576         | 70.6%    |
| late (wk 13+)    | 94  | 0.2111      | 0.2261       | -0.0150            | 0.690            | 0.593         | 59.6%    |
| playoffs ⚠ small | 13  | 0.2146      | 0.1827       | 0.0318             | 0.630            | 0.535         | 76.9%    |

### Favourite side

| Segment        | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| -------------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| home favourite | 165 | 0.2190      | 0.2063       | 0.0126             | 0.684            | 0.581         | 67.3%    |
| away favourite | 117 | 0.2262      | 0.2172       | 0.0090             | 0.650            | 0.554         | 65.0%    |
| pick ⚠ small   | 2   | 0.2740      | 0.2500       | 0.0240             | 0.500            | 0.523         | 0.0%     |

### Season

| Segment | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| 2025    | 284 | 0.2223      | 0.2111       | 0.0112             | 0.669            | 0.570         | 65.8%    |

### Where model and market disagree most (top decile of |model − market|)

28 games with a gap ≥ 0.231: model Brier 0.2372, market Brier 0.2060; the model's side won 17, the market's side won 19.

| Game            | Model p(home) | Market p(home) | Home won |
| --------------- | ------------- | -------------- | -------- |
| 2025_04_CIN_DEN | 0.446         | 0.789          | yes      |
| 2025_02_CLE_BAL | 0.525         | 0.863          | yes      |
| 2025_15_LAC_KC  | 0.379         | 0.705          | no       |
| 2025_18_LAC_DEN | 0.567         | 0.888          | yes      |
| 2025_09_BAL_MIA | 0.537         | 0.221          | no       |
| 2025_11_KC_DEN  | 0.644         | 0.342          | yes      |
| 2025_08_BUF_CAR | 0.531         | 0.235          | no       |
| 2025_06_CIN_GB  | 0.592         | 0.881          | yes      |
| 2025_18_GB_MIN  | 0.544         | 0.828          | yes      |
| 2025_16_CIN_MIA | 0.645         | 0.365          | no       |
| 2025_17_DET_MIN | 0.528         | 0.250          | yes      |
| 2025_16_PIT_DET | 0.500         | 0.771          | no       |
| 2025_05_DET_CIN | 0.455         | 0.185          | no       |
| 2025_14_CHI_GB  | 0.463         | 0.730          | yes      |
| 2025_01_TEN_DEN | 0.525         | 0.792          | yes      |

## elo-walk-forward (`elo@k20-h55-c0.667`) vs market-consensus:closing

Decision time: **the closing line (decision time = kickoff)**. Games: **284** (intersection where both forecasters priced the game and the result was not a tie). Dropped: ties 1, no outcome 0, no model forecast 0, no market forecast 0, duplicates 0, training-season games refused 1408. Train seasons 2020, 2021, 2022, 2023, 2024; test seasons 2025.

| Forecaster               | Brier  | Log loss | Accuracy | ECE    | Calib. slope | Calib. intercept | Mean  | p − ½ |     |
| ------------------------ | ------ | -------- | -------- | ------ | ------------ | ---------------- | ----- | ----- | --- |
| elo-walk-forward         | 0.2254 | 0.6423   | 65.1%    | 0.0550 | 0.825        | -0.094           | 0.160 |
| market-consensus:closing | 0.2111 | 0.6077   | 65.8%    | 0.0328 | 1.019        | -0.050           | 0.169 |

**Brier skill score** vs market: -0.0676. **Log-loss difference** (model − market): 0.0346.

| Paired difference (model − market) | mean   | bootstrap 95%    | DM statistic | p (two-sided) |
| ---------------------------------- | ------ | ---------------- | ------------ | ------------- |
| Brier                              | 0.0143 | [0.0037, 0.0255] | 2.715        | 0.0066        |
| Log loss                           | 0.0346 | [0.0105, 0.0593] | 2.882        | 0.0039        |

### Verdict: **worse than market**

Read from the bootstrap interval on the Brier difference (2000 resamples, seed 20261116); negative means the model is better. The Diebold–Mariano statistic is at lag 0, the paired t-test on independent games.

### Calibration

![reliability](reliability-elo-walk-forward.svg) ![sharpness](sharpness-elo-walk-forward.svg)

| Bin     | n model | mean p | hit rate | n market | mean p | hit rate |
| ------- | ------- | ------ | -------- | -------- | ------ | -------- |
| 0.0–0.1 | 0       | —      | —        | 0        | —      | —        |
| 0.1–0.2 | 5       | 0.160  | 0.400    | 8        | 0.168  | 0.125    |
| 0.2–0.3 | 27      | 0.256  | 0.333    | 27       | 0.249  | 0.222    |
| 0.3–0.4 | 19      | 0.361  | 0.316    | 38       | 0.351  | 0.368    |
| 0.4–0.5 | 54      | 0.453  | 0.352    | 44       | 0.444  | 0.455    |
| 0.5–0.6 | 48      | 0.546  | 0.542    | 45       | 0.550  | 0.533    |
| 0.6–0.7 | 55      | 0.643  | 0.600    | 51       | 0.643  | 0.588    |
| 0.7–0.8 | 44      | 0.743  | 0.705    | 42       | 0.748  | 0.714    |
| 0.8–0.9 | 29      | 0.845  | 0.793    | 29       | 0.857  | 0.931    |
| 0.9–1.0 | 3       | 0.912  | 1.000    | 0        | —      | —        |

### Market favourite bands (does the model under-rate favourites?)

| Segment | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| 50–60   | 89  | 0.2523      | 0.2487       | 0.0036             | 0.553            | 0.539         | 53.9%    |
| 60–70   | 89  | 0.2636      | 0.2407       | 0.0229             | 0.646            | 0.628         | 60.7%    |
| 70–80   | 69  | 0.2107      | 0.1973       | 0.0133             | 0.749            | 0.720         | 73.9%    |
| 80+     | 37  | 0.0962      | 0.0752       | 0.0210             | 0.852            | 0.803         | 91.9%    |

### Season stage

| Segment          | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ---------------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| early (wk 1–6)   | 92  | 0.2355      | 0.2171       | 0.0185             | 0.650            | 0.636         | 66.3%    |
| mid (wk 7–12)    | 85  | 0.2016      | 0.1924       | 0.0091             | 0.672            | 0.642         | 70.6%    |
| late (wk 13+)    | 94  | 0.2400      | 0.2261       | 0.0139             | 0.690            | 0.666         | 59.6%    |
| playoffs ⚠ small | 13  | 0.2040      | 0.1827       | 0.0212             | 0.630            | 0.580         | 76.9%    |

### Favourite side

| Segment        | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| -------------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| home favourite | 165 | 0.2152      | 0.2063       | 0.0089             | 0.684            | 0.682         | 67.3%    |
| away favourite | 117 | 0.2399      | 0.2172       | 0.0227             | 0.650            | 0.597         | 65.0%    |
| pick ⚠ small   | 2   | 0.2191      | 0.2500       | -0.0309            | 0.500            | 0.467         | 0.0%     |

### Season

| Segment | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| 2025    | 284 | 0.2254      | 0.2111       | 0.0143             | 0.669            | 0.645         | 65.8%    |

### Where model and market disagree most (top decile of |model − market|)

28 games with a gap ≥ 0.152: model Brier 0.3144, market Brier 0.2059; the model's side won 12, the market's side won 19.

| Game            | Model p(home) | Market p(home) | Home won |
| --------------- | ------------- | -------------- | -------- |
| 2025_17_DAL_WAS | 0.545         | 0.213          | no       |
| 2025_17_DEN_KC  | 0.448         | 0.128          | no       |
| 2025_18_GB_MIN  | 0.527         | 0.828          | yes      |
| 2025_06_LA_BAL  | 0.560         | 0.260          | no       |
| 2025_21_NE_DEN  | 0.636         | 0.350          | no       |
| 2025_16_CIN_MIA | 0.652         | 0.365          | no       |
| 2025_05_HOU_BAL | 0.704         | 0.436          | no       |
| 2025_18_WAS_PHI | 0.865         | 0.612          | no       |
| 2025_01_ARI_NO  | 0.527         | 0.297          | no       |
| 2025_16_KC_TEN  | 0.169         | 0.390          | yes      |
| 2025_17_DET_MIN | 0.466         | 0.250          | yes      |
| 2025_18_LAC_DEN | 0.674         | 0.888          | yes      |
| 2025_09_BAL_MIA | 0.430         | 0.221          | no       |
| 2025_10_BAL_MIN | 0.532         | 0.326          | no       |
| 2025_09_CHI_CIN | 0.620         | 0.413          | no       |
