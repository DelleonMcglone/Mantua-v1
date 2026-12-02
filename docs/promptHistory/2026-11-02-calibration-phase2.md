# 2026-11-02 — NFL forecast calibration, Phase 2

Owner: "start phase 2" after the Phase 1 report (Task 081).

Delivered as Task 082 (`docs/tasks/082-calibration-phase2.md`): the
log-odds shrinkage candidate as a pure, tested module; a weight grid
scored chronologically out of sample against market-only (w = 0) and
independent-only (w = 1); the `CALIBRATED_FORECAST_WEIGHT` flag, unset in
production, that fills `calibratedHomeBps` for display only; the grid on
the ledger's own pairs in `/api/calibration` and on the replay with the
nflverse closing line. Result: no weight beat the market out of sample
(test Brier 0.2219 at w = 0 vs 0.2434 at w = 1; monotonic). Decision
D-130: no weight recommended; calibrated display would be the market
itself if ever enabled; independent and trade-fair unchanged.
