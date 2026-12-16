# Benchmark runs

Each directory is one run: `report.md` for people, `run.json` for
machines (config, split, seed, data version, every number). Runs are
never edited; a correction is a new run.

**Every run, including the ones this table omits (Tasks 014 to 021, the
Stage 2 gate, the price-gap and venue-gap tests), is registered in
[`docs/experiments/registry.json`](../experiments/registry.json)** with its
question, multiple-testing family, holdouts and evidence level; held-out
sets are in [`holdouts.json`](../experiments/holdouts.json). A new run
needs an entry before it reads any outcome; `registry.test.ts` fails on an
unregistered run directory.

**Generator erratum (2026-11-17).** Runs dated 2026-11-16 computed their
bootstrap intervals with a broken random generator (a floating-point LCG
that cycled; see `docs/tasks/004-core-model-adjustments.md`). Their point
estimates are right; their intervals are not. The 2026-11-17 runs
supersede them with the corrected generator, and no verdict changed.

| Run                                                | Task             | What                                                                                                                                                                                      | Supersedes                    |
| -------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| `2026-11-16-55dd8bc0`, `2026-11-16-47fbca49`       | 002              | pre-D-154 estimator and Elo vs market, T − 1 h and closing (intervals faulty)                                                                                                             | —                             |
| `2026-11-16-525a3018`                              | 003 (first pass) | all D-154 candidates vs market (intervals faulty)                                                                                                                                         | —                             |
| `2026-11-16-95852c99`                              | 003 (first pass) | D-154 estimator vs market (intervals faulty)                                                                                                                                              | —                             |
| `favourites-2026-11-16-18581`                      | 003              | versioned before-and-after (intervals faulty)                                                                                                                                             | —                             |
| `2026-11-17-95852c99`, `2026-11-17-ad781f4c`       | 002 / 003        | live estimator (v_fix) and Elo vs market, T − 1 h and closing                                                                                                                             | `2026-11-16-95852c99`         |
| `favourites-2026-11-17-18581`                      | 003              | versioned before-and-after, corrected intervals                                                                                                                                           | `favourites-2026-11-16-18581` |
| `adjustments-2026-11-17-18581`                     | 004              | core adjustments, both decision times                                                                                                                                                     | —                             |
| `models-2026-11-17-18581`                          | 005              | independent and specialist models, both decision times                                                                                                                                    | —                             |
| `calibration-2026-11-17-3efd2cc7`                  | 006              | calibration scorecards: closing line, 2025 consensus, Task 003 versions, Task 004–005 models; comparison and same-games views                                                             | —                             |
| `power-007-2026-11-19`, `rehearsal-007-2026-11-19` | 007              | power study (development data) and rehearsal of the vault pipeline on 2014–2015                                                                                                           | —                             |
| `vault-007-2026-11-19`                             | 007              | the historical vault 2006–2009, evaluated once under `docs/evaluation-plan-007.md`                                                                                                        | —                             |
| `synthesis-008-2026-11-20`                         | 008              | synthesis engine: gate, method comparison, nested walk-forward; gate empty, so the synthesis is the market                                                                                | —                             |
| `explain-009-2026-11-20`, `slate-009-2026-w11`     | 009              | disagreement attribution, classification, track record, hand check; the week-11 slate                                                                                                     | —                             |
| `vault-007-reproduction-2026-11-21`                | 011              | the logged reproduction opening of the vault (nothing decided from it)                                                                                                                    | —                             |
| `gate-011-2026-11-21`                              | 011              | Stage 1 gate: static, look-ahead and read-only production audits, completion audit, eligibility list, review                                                                              | —                             |
| `price-gap-2026-11-29`                             | —                | pre-registered price-gap test (Polymarket executable price vs consensus payout probability, after costs); interim result with 0 trades, then stopped by the owner with no verdict (D-180) | —                             |

Live calibration runs (`live-calibration-*`) are produced by the hourly
workflow as artifacts, never committed beside the backtests.
