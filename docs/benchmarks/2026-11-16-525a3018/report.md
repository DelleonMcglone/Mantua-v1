# Market consensus benchmark

Run `2026-11-16-525a3018` on 2026-11-16T03:47:37.756Z. Train seasons 2020, 2021, 2022, 2023, 2024; test seasons 2025. Market data: 18581 consensus rows from the-odds-api (latest snapshot 2026-02-08T23:20:37.000Z, 694 fetches). Rules: D-153 — matched decision time, intersection of games, ties excluded, bootstrap interval before any verdict.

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

## legacy-estimator+logit-calibration (`legacy@16d19998e1ef9504+cal(slope=1.253,intercept=0.037;train=2020,2021,2022,2023,2024)`) vs market-consensus:offset-1h

Decision time: **kickoff − 1 h**. Games: **284** (intersection where both forecasters priced the game and the result was not a tie). Dropped: ties 1, no outcome 0, no model forecast 0, no market forecast 0, duplicates 0, training-season games refused 1408. Train seasons 2020, 2021, 2022, 2023, 2024; test seasons 2025.

| Forecaster                         | Brier  | Log loss | Accuracy | ECE    | Calib. slope | Calib. intercept | Mean  | p − ½ |     |
| ---------------------------------- | ------ | -------- | -------- | ------ | ------------ | ---------------- | ----- | ----- | --- |
| legacy-estimator+logit-calibration | 0.2202 | 0.6293   | 64.8%    | 0.0359 | 1.278        | -0.057           | 0.119 |
| market-consensus:offset-1h         | 0.2116 | 0.6089   | 66.9%    | 0.0484 | 1.008        | -0.043           | 0.168 |

**Brier skill score** vs market: -0.0406. **Log-loss difference** (model − market): 0.0204.

| Paired difference (model − market) | mean   | bootstrap 95%     | DM statistic | p (two-sided) |
| ---------------------------------- | ------ | ----------------- | ------------ | ------------- |
| Brier                              | 0.0086 | [-0.0041, 0.0255] | 1.223        | 0.2214        |
| Log loss                           | 0.0204 | [-0.0087, 0.0581] | 1.318        | 0.1876        |

### Verdict: **indistinguishable from market**

Read from the bootstrap interval on the Brier difference (2000 resamples, seed 20261116); negative means the model is better. The Diebold–Mariano statistic is at lag 0, the paired t-test on independent games.

### Calibration

![reliability](reliability-legacy-estimator+logit-calibration.svg) ![sharpness](sharpness-legacy-estimator+logit-calibration.svg)

| Bin     | n model | mean p | hit rate | n market | mean p | hit rate |
| ------- | ------- | ------ | -------- | -------- | ------ | -------- |
| 0.0–0.1 | 0       | —      | —        | 0        | —      | —        |
| 0.1–0.2 | 2       | 0.177  | 0.000    | 8        | 0.166  | 0.125    |
| 0.2–0.3 | 9       | 0.252  | 0.111    | 27       | 0.248  | 0.222    |
| 0.3–0.4 | 36      | 0.353  | 0.306    | 38       | 0.351  | 0.395    |
| 0.4–0.5 | 49      | 0.436  | 0.408    | 47       | 0.447  | 0.404    |
| 0.5–0.6 | 96      | 0.543  | 0.573    | 42       | 0.552  | 0.595    |
| 0.6–0.7 | 52      | 0.648  | 0.635    | 50       | 0.640  | 0.580    |
| 0.7–0.8 | 30      | 0.743  | 0.733    | 43       | 0.747  | 0.698    |
| 0.8–0.9 | 9       | 0.827  | 1.000    | 29       | 0.857  | 0.931    |
| 0.9–1.0 | 1       | 0.901  | 1.000    | 0        | —      | —        |

### Market favourite bands (does the model under-rate favourites?)

| Segment | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| 50–60   | 89  | 0.2392      | 0.2439       | -0.0046            | 0.553            | 0.515         | 59.6%    |
| 60–70   | 88  | 0.2524      | 0.2443       | 0.0082             | 0.644            | 0.563         | 59.1%    |
| 70–80   | 70  | 0.2129      | 0.2017       | 0.0112             | 0.749            | 0.640         | 72.9%    |
| 80+     | 37  | 0.1118      | 0.0753       | 0.0365             | 0.852            | 0.722         | 91.9%    |

### Season stage

| Segment          | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ---------------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| early (wk 1–6)   | 92  | 0.2467      | 0.2170       | 0.0297             | 0.649            | 0.559         | 67.4%    |
| mid (wk 7–12)    | 85  | 0.2056      | 0.1935       | 0.0121             | 0.672            | 0.599         | 74.1%    |
| late (wk 13+)    | 94  | 0.2090      | 0.2266       | -0.0176            | 0.689            | 0.611         | 58.5%    |
| playoffs ⚠ small | 13  | 0.2089      | 0.1833       | 0.0256             | 0.629            | 0.544         | 76.9%    |

### Favourite side

| Segment        | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| -------------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| home favourite | 163 | 0.2169      | 0.2066       | 0.0103             | 0.685            | 0.610         | 68.1%    |
| away favourite | 120 | 0.2242      | 0.2182       | 0.0060             | 0.647            | 0.557         | 65.8%    |
| pick ⚠ small   | 1   | 0.2922      | 0.2500       | 0.0422             | 0.500            | 0.541         | 0.0%     |

### Season

| Segment | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| 2025    | 284 | 0.2202      | 0.2116       | 0.0086             | 0.668            | 0.588         | 66.9%    |

### Where model and market disagree most (top decile of |model − market|)

28 games with a gap ≥ 0.228: model Brier 0.2414, market Brier 0.2133; the model's side won 16, the market's side won 18.

| Game            | Model p(home) | Market p(home) | Home won |
| --------------- | ------------- | -------------- | -------- |
| 2025_15_LAC_KC  | 0.358         | 0.704          | no       |
| 2025_04_CIN_DEN | 0.442         | 0.787          | yes      |
| 2025_11_KC_DEN  | 0.685         | 0.343          | yes      |
| 2025_09_BAL_MIA | 0.556         | 0.218          | no       |
| 2025_16_CIN_MIA | 0.687         | 0.359          | no       |
| 2025_02_CLE_BAL | 0.541         | 0.859          | yes      |
| 2025_08_BUF_CAR | 0.548         | 0.233          | no       |
| 2025_18_LAC_DEN | 0.592         | 0.887          | yes      |
| 2025_17_DET_MIN | 0.545         | 0.250          | yes      |
| 2025_05_DET_CIN | 0.453         | 0.183          | no       |
| 2025_03_KC_NYG  | 0.541         | 0.272          | no       |
| 2025_18_GB_MIN  | 0.564         | 0.831          | yes      |
| 2025_14_CHI_GB  | 0.462         | 0.727          | yes      |
| 2025_05_KC_JAX  | 0.627         | 0.363          | yes      |
| 2025_06_CIN_GB  | 0.623         | 0.882          | yes      |

## legacy-estimator-tuned (`legacy-tuned@2562ea07757e241d`) vs market-consensus:offset-1h

Decision time: **kickoff − 1 h**. Games: **284** (intersection where both forecasters priced the game and the result was not a tie). Dropped: ties 1, no outcome 0, no model forecast 0, no market forecast 0, duplicates 0, training-season games refused 1408. Train seasons 2020, 2021, 2022, 2023, 2024; test seasons 2025.

| Forecaster                 | Brier  | Log loss | Accuracy | ECE    | Calib. slope | Calib. intercept | Mean  | p − ½ |     |
| -------------------------- | ------ | -------- | -------- | ------ | ------------ | ---------------- | ----- | ----- | --- |
| legacy-estimator-tuned     | 0.2211 | 0.6308   | 63.7%    | 0.0427 | 1.227        | 0.051            | 0.114 |
| market-consensus:offset-1h | 0.2116 | 0.6089   | 66.9%    | 0.0484 | 1.008        | -0.043           | 0.168 |

**Brier skill score** vs market: -0.0445. **Log-loss difference** (model − market): 0.0219.

| Paired difference (model − market) | mean   | bootstrap 95%     | DM statistic | p (two-sided) |
| ---------------------------------- | ------ | ----------------- | ------------ | ------------- |
| Brier                              | 0.0094 | [-0.0029, 0.0241] | 1.511        | 0.1307        |
| Log loss                           | 0.0219 | [-0.0063, 0.0542] | 1.576        | 0.1151        |

### Verdict: **indistinguishable from market**

Read from the bootstrap interval on the Brier difference (2000 resamples, seed 20261116); negative means the model is better. The Diebold–Mariano statistic is at lag 0, the paired t-test on independent games.

### Calibration

![reliability](reliability-legacy-estimator-tuned.svg) ![sharpness](sharpness-legacy-estimator-tuned.svg)

| Bin     | n model | mean p | hit rate | n market | mean p | hit rate |
| ------- | ------- | ------ | -------- | -------- | ------ | -------- |
| 0.0–0.1 | 0       | —      | —        | 0        | —      | —        |
| 0.1–0.2 | 2       | 0.177  | 0.000    | 8        | 0.166  | 0.125    |
| 0.2–0.3 | 22      | 0.263  | 0.364    | 27       | 0.248  | 0.222    |
| 0.3–0.4 | 32      | 0.361  | 0.313    | 38       | 0.351  | 0.395    |
| 0.4–0.5 | 58      | 0.450  | 0.414    | 47       | 0.447  | 0.404    |
| 0.5–0.6 | 100     | 0.543  | 0.550    | 42       | 0.552  | 0.595    |
| 0.6–0.7 | 37      | 0.649  | 0.730    | 50       | 0.640  | 0.580    |
| 0.7–0.8 | 19      | 0.747  | 0.789    | 43       | 0.747  | 0.698    |
| 0.8–0.9 | 14      | 0.830  | 0.929    | 29       | 0.857  | 0.931    |
| 0.9–1.0 | 0       | —      | —        | 0        | —      | —        |

### Market favourite bands (does the model under-rate favourites?)

| Segment | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| 50–60   | 89  | 0.2412      | 0.2439       | -0.0027            | 0.553            | 0.516         | 59.6%    |
| 60–70   | 88  | 0.2565      | 0.2443       | 0.0122             | 0.644            | 0.570         | 59.1%    |
| 70–80   | 70  | 0.2086      | 0.2017       | 0.0069             | 0.749            | 0.650         | 72.9%    |
| 80+     | 37  | 0.1119      | 0.0753       | 0.0366             | 0.852            | 0.735         | 91.9%    |

### Season stage

| Segment          | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ---------------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| early (wk 1–6)   | 92  | 0.2432      | 0.2170       | 0.0262             | 0.649            | 0.555         | 67.4%    |
| mid (wk 7–12)    | 85  | 0.2035      | 0.1935       | 0.0099             | 0.672            | 0.603         | 74.1%    |
| late (wk 13+)    | 94  | 0.2207      | 0.2266       | -0.0059            | 0.689            | 0.627         | 58.5%    |
| playoffs ⚠ small | 13  | 0.1817      | 0.1833       | -0.0016            | 0.629            | 0.581         | 76.9%    |

### Favourite side

| Segment        | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| -------------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| home favourite | 163 | 0.2153      | 0.2066       | 0.0087             | 0.685            | 0.600         | 68.1%    |
| away favourite | 120 | 0.2284      | 0.2182       | 0.0102             | 0.647            | 0.587         | 65.8%    |
| pick ⚠ small   | 1   | 0.2756      | 0.2500       | 0.0256             | 0.500            | 0.525         | 0.0%     |

### Season

| Segment | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| 2025    | 284 | 0.2211      | 0.2116       | 0.0094             | 0.668            | 0.594         | 66.9%    |

### Where model and market disagree most (top decile of |model − market|)

28 games with a gap ≥ 0.195: model Brier 0.2386, market Brier 0.1557; the model's side won 17, the market's side won 22.

| Game            | Model p(home) | Market p(home) | Home won |
| --------------- | ------------- | -------------- | -------- |
| 2025_18_GB_MIN  | 0.456         | 0.831          | yes      |
| 2025_02_CLE_BAL | 0.525         | 0.859          | yes      |
| 2025_16_CIN_MIA | 0.657         | 0.359          | no       |
| 2025_18_LAC_DEN | 0.592         | 0.887          | yes      |
| 2025_09_BAL_MIA | 0.509         | 0.218          | no       |
| 2025_16_NE_BAL  | 0.351         | 0.631          | no       |
| 2025_01_TEN_DEN | 0.525         | 0.792          | yes      |
| 2025_01_DAL_PHI | 0.525         | 0.785          | yes      |
| 2025_17_DEN_KC  | 0.374         | 0.128          | no       |
| 2025_04_CIN_DEN | 0.547         | 0.787          | yes      |
| 2025_05_SF_LA   | 0.548         | 0.788          | no       |
| 2025_12_IND_KC  | 0.395         | 0.634          | yes      |
| 2025_10_BAL_MIN | 0.569         | 0.332          | no       |
| 2025_03_KC_NYG  | 0.507         | 0.272          | no       |
| 2025_11_KC_DEN  | 0.573         | 0.343          | yes      |

## legacy-estimator-tuned+logit-calibration (`legacy-tuned@2562ea07757e241d+cal(slope=0.979,intercept=0.061;train=2020,2021,2022,2023,2024)`) vs market-consensus:offset-1h

Decision time: **kickoff − 1 h**. Games: **284** (intersection where both forecasters priced the game and the result was not a tie). Dropped: ties 1, no outcome 0, no model forecast 0, no market forecast 0, duplicates 0, training-season games refused 1408. Train seasons 2020, 2021, 2022, 2023, 2024; test seasons 2025.

| Forecaster                               | Brier  | Log loss | Accuracy | ECE    | Calib. slope | Calib. intercept | Mean  | p − ½ |     |
| ---------------------------------------- | ------ | -------- | -------- | ------ | ------------ | ---------------- | ----- | ----- | --- |
| legacy-estimator-tuned+logit-calibration | 0.2210 | 0.6307   | 65.1%    | 0.0436 | 1.253        | -0.025           | 0.115 |
| market-consensus:offset-1h               | 0.2116 | 0.6089   | 66.9%    | 0.0484 | 1.008        | -0.043           | 0.168 |

**Brier skill score** vs market: -0.0445. **Log-loss difference** (model − market): 0.0218.

| Paired difference (model − market) | mean   | bootstrap 95%     | DM statistic | p (two-sided) |
| ---------------------------------- | ------ | ----------------- | ------------ | ------------- |
| Brier                              | 0.0094 | [-0.0024, 0.0237] | 1.533        | 0.1253        |
| Log loss                           | 0.0218 | [-0.0056, 0.0532] | 1.592        | 0.1114        |

### Verdict: **indistinguishable from market**

Read from the bootstrap interval on the Brier difference (2000 resamples, seed 20261116); negative means the model is better. The Diebold–Mariano statistic is at lag 0, the paired t-test on independent games.

### Calibration

![reliability](reliability-legacy-estimator-tuned+logit-calibration.svg) ![sharpness](sharpness-legacy-estimator-tuned+logit-calibration.svg)

| Bin     | n model | mean p | hit rate | n market | mean p | hit rate |
| ------- | ------- | ------ | -------- | -------- | ------ | -------- |
| 0.0–0.1 | 0       | —      | —        | 0        | —      | —        |
| 0.1–0.2 | 2       | 0.191  | 0.000    | 8        | 0.166  | 0.125    |
| 0.2–0.3 | 12      | 0.256  | 0.250    | 27       | 0.248  | 0.222    |
| 0.3–0.4 | 32      | 0.347  | 0.344    | 38       | 0.351  | 0.395    |
| 0.4–0.5 | 57      | 0.448  | 0.368    | 47       | 0.447  | 0.404    |
| 0.5–0.6 | 100     | 0.546  | 0.590    | 42       | 0.552  | 0.595    |
| 0.6–0.7 | 45      | 0.644  | 0.622    | 50       | 0.640  | 0.580    |
| 0.7–0.8 | 20      | 0.743  | 0.750    | 43       | 0.747  | 0.698    |
| 0.8–0.9 | 16      | 0.830  | 0.938    | 29       | 0.857  | 0.931    |
| 0.9–1.0 | 0       | —      | —        | 0        | —      | —        |

### Market favourite bands (does the model under-rate favourites?)

| Segment | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| 50–60   | 89  | 0.2412      | 0.2439       | -0.0027            | 0.553            | 0.515         | 59.6%    |
| 60–70   | 88  | 0.2566      | 0.2443       | 0.0124             | 0.644            | 0.571         | 59.1%    |
| 70–80   | 70  | 0.2092      | 0.2017       | 0.0076             | 0.749            | 0.650         | 72.9%    |
| 80+     | 37  | 0.1103      | 0.0753       | 0.0350             | 0.852            | 0.737         | 91.9%    |

### Season stage

| Segment          | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ---------------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| early (wk 1–6)   | 92  | 0.2420      | 0.2170       | 0.0250             | 0.649            | 0.557         | 67.4%    |
| mid (wk 7–12)    | 85  | 0.2035      | 0.1935       | 0.0100             | 0.672            | 0.603         | 74.1%    |
| late (wk 13+)    | 94  | 0.2214      | 0.2266       | -0.0052            | 0.689            | 0.626         | 58.5%    |
| playoffs ⚠ small | 13  | 0.1848      | 0.1833       | 0.0016             | 0.629            | 0.581         | 76.9%    |

### Favourite side

| Segment        | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| -------------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| home favourite | 163 | 0.2134      | 0.2066       | 0.0068             | 0.685            | 0.612         | 68.1%    |
| away favourite | 120 | 0.2309      | 0.2182       | 0.0127             | 0.647            | 0.571         | 65.8%    |
| pick ⚠ small   | 1   | 0.2912      | 0.2500       | 0.0412             | 0.500            | 0.540         | 0.0%     |

### Season

| Segment | n   | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |
| ------- | --- | ----------- | ------------ | ------------------ | ---------------- | ------------- | -------- |
| 2025    | 284 | 0.2210      | 0.2116       | 0.0094             | 0.668            | 0.595         | 66.9%    |

### Where model and market disagree most (top decile of |model − market|)

28 games with a gap ≥ 0.195: model Brier 0.2549, market Brier 0.1505; the model's side won 15, the market's side won 22.

| Game            | Model p(home) | Market p(home) | Home won |
| --------------- | ------------- | -------------- | -------- |
| 2025_18_GB_MIN  | 0.472         | 0.831          | yes      |
| 2025_02_CLE_BAL | 0.540         | 0.859          | yes      |
| 2025_16_CIN_MIA | 0.667         | 0.359          | no       |
| 2025_09_BAL_MIA | 0.524         | 0.218          | no       |
| 2025_18_LAC_DEN | 0.604         | 0.887          | yes      |
| 2025_16_NE_BAL  | 0.368         | 0.631          | no       |
| 2025_17_DEN_KC  | 0.391         | 0.128          | no       |
| 2025_01_TEN_DEN | 0.540         | 0.792          | yes      |
| 2025_03_KC_NYG  | 0.522         | 0.272          | no       |
| 2025_10_BAL_MIN | 0.582         | 0.332          | no       |
| 2025_01_DAL_PHI | 0.540         | 0.785          | yes      |
| 2025_11_KC_DEN  | 0.586         | 0.343          | yes      |
| 2025_01_ARI_NO  | 0.540         | 0.297          | no       |
| 2025_08_BUF_CAR | 0.470         | 0.233          | no       |
| 2025_04_CIN_DEN | 0.561         | 0.787          | yes      |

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
