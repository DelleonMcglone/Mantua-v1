# Task 083 — NFL forecast calibration: Phases 3 and 4

Owner: "continue with phase 3 and 4" (2026-11-03). Phase 3 is closing-line
value and a trade simulation on executable quotes only; Phase 4 is the
attribution experiments, one change at a time, promoted only on
out-of-sample improvement. **No weight, trading rule or displayed
probability changed.** The one estimator edit is evaluation plumbing:
`analyzeSide` overrides now reach the home-advantage, record-prior and
form-prior constants; the deployed values and the model-version hash are
unchanged.

## Phase 3 — CLV and trading signal

- **Signed CLV** (`lib/forecast/clv.ts`, `clv` in `/api/calibration`): the
  selected side is the one the model favours against the forecast-time
  reference (agent above the reference → the record's side; below → the
  other side; equal → no selection). CLV = that side's closing probability
  minus its forecast-time probability, bps; positive means the line moved
  toward the model. `executable` is true only when the forecast-time
  reference was a Mantua pool price; the sportsbook line is a reference
  nobody could trade at, and the report splits the two. Skips are counted
  by reason (no reference, no closing, no selection).

  > Task 094 (2026-11-04, D-138): the fill is now priced on the pool's constant-product curve with the fee on the gross input; see `docs/audits/2026-11-04-trade-simulator-audit.md`.

- **Trade simulation** (`lib/forecast/trade-sim.ts`, `tradeSimulation` in
  the report): executable pool quotes only, depth ≥ 500 USDC, flat 25 USDC
  stake, hook fee rate 70 bps shaped by (1 − p) as `market-fee.ts` does,
  slippage = ½ × stake/depth in probability points, edge after fee ≥ 500
  bps, voids settle at 0.50. Reports trades, decided, wins, staked, P&L,
  ROI, max drawdown, mean edge, every skip reason, the assumptions and a
  disclaimer. Nothing was ever executed; the brief's three quantities —
  predictive edge (Brier), CLV, realised return — sit in separate sections.
- **Today's numbers.** The ledger holds no forecast with an executable
  pool quote (no Mantua market has been minted for a game the ledger
  forecast), so `tradeSimulation.trades` is 0 and `clv.executable.n` is 0.
  Reference-only CLV against the feed's line starts filling as the 1-hour
  observations accumulate (Task 081). Both sections are honest zeros until
  then.

## Phase 4 — attribution experiments (replay, 2026, train weeks 1–4, test 5–8)

`npm run estimator:reconstruct -- ablate=1` — one weight at a time from
the deployed baseline, with the home gap against nflverse's closing line on
the test weeks:

| Variant                                            | Brier train | Brier test | Test mean gap bps | Share below close |
| -------------------------------------------------- | ----------- | ---------- | ----------------- | ----------------- |
| **baseline** (home 250, record prior 8, form 2000) | 0.2394      | **0.2434** | −361              | 0.64              |
| home advantage 0                                   | 0.2418      | 0.2417     | −611              | 0.69              |
| home advantage 150                                 | 0.2402      | 0.2426     | −461              | 0.64              |
| home advantage 350                                 | 0.2389      | 0.2445     | −261              | 0.60              |
| home advantage 450                                 | 0.2385      | 0.2457     | −161              | 0.56              |
| home advantage 600                                 | 0.2383      | 0.2480     | −11               | 0.55              |
| record prior 2                                     | 0.2452      | 0.2498     | −389              | 0.62              |
| record prior 4                                     | 0.2404      | 0.2458     | −371              | 0.64              |
| record prior 16                                    | 0.2401      | 0.2430     | −355              | 0.64              |
| record prior 32                                    | 0.2409      | 0.2436     | −352              | 0.60              |
| form gap 0                                         | 0.2410      | 0.2435     | −327              | 0.62              |
| form gap 1000                                      | 0.2399      | 0.2429     | −344              | 0.65              |
| form gap 3000                                      | 0.2397      | 0.2450     | −378              | 0.62              |
| home 450 + record prior 4                          | 0.2395      | 0.2480     | −171              | 0.56              |

**Attribution of the home discount.** Raising the home advantage closes
the gap to the close almost linearly (600 bps ≈ 0) **and makes the
held-out Brier worse at every step**, while improving the train Brier —
the shape of overfitting. The discount is therefore not a venue-weight
bug to be fixed by matching the market; the venue term is, if anything,
slightly too large for this season's results-only inputs (home 0 is the
best test score, by 0.0017, which is noise on 55 games). No record-prior
or form variant moves the test score by more than 0.0007 from the
baseline. **Nothing is promoted.**

`npm run estimator:reconstruct -- elo=1` — an Elo rating seeded from the
previous season and regressed ⅔, K 20, home 55 points, run on two seasons:

| Judged on             | Results-only estimator           | Elo, no seed | Elo, seeded                      | Closing line |
| --------------------- | -------------------------------- | ------------ | -------------------------------- | ------------ |
| 2026 weeks 5–8 (55)   | 0.2434 (gap −361, 64% below)     | 0.2526       | **0.2348** (gap +239, 44% below) | 0.2219       |
| 2025 weeks 5–18 (208) | **0.2168** (gap −172, 57% below) | 0.2247       | 0.2320 (gap +262, 37% below)     | 0.2173       |

The seeded Elo beats the deployed estimator on 2026's test weeks and
loses to it on 2025's — and in 2025 the deployed results-only estimator
matched the closing line on Brier. Two seasons disagree, so the
prior-season rating is **not** promoted; it is the strongest candidate on
file for a preseason prior and should be re-run after 2026 completes. The
home discount itself appears in both seasons (57% and 64% of games below
the close), which is consistent with a model that under-separates teams
rather than one that mis-weights venue.

## Decisions

- **D-131** — no Phase 4 change is promoted; the home discount is
  attributed to under-separation, not the venue weight; the seeded Elo is
  the candidate to revisit with a third season.

## Tests

`clv.test.ts`, `trade-sim.test.ts` (fills, fee, slippage, void, skips,
drawdown), `elo.test.ts` (expected score, pre-game ratings, seeding,
margin multiplier, regression). Estimator tests unchanged and passing
with the override plumbing. Typecheck and lint clean.
