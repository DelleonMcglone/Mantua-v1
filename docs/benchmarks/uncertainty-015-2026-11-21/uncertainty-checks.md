# Uncertainty checks — 2026-11-21T23:32:13.584Z

Training season(s) 2025; test season(s) 2026. The vault is never read. Intervals are the consensus's own (book disagreement and staleness).

**Width scale factor** (one factor, maximum likelihood of the move to the close on training only; reported, not applied until the test season confirms it): 1.58.

## Closing-line coverage

Expected coverage allows for the closing line's own noise (its book bootstrap) and for the measured drift of the consensus from the decision to the close (0.0184 log-odds per √hour, measured on 2025).

| Split | Decision         | Level | n   | Observed | 95% CI           | Expected | Observed, scaled | Expected, scaled |
| ----- | ---------------- | ----- | --- | -------- | ---------------- | -------- | ---------------- | ---------------- |
| train | kickoff − 24 h   | 50%   | 285 | 0.1228   | [0.0896, 0.166]  | 0.0581   | 0.1614           | 0.0903           |
| train | kickoff − 24 h   | 80%   | 285 | 0.1965   | [0.1545, 0.2465] | 0.1099   | 0.2982           | 0.1701           |
| train | kickoff − 24 h   | 95%   | 285 | 0.2947   | [0.2448, 0.3501] | 0.167    | 0.386            | 0.2562           |
| train | kickoff − 90 min | 50%   | 285 | 0.4      | [0.3448, 0.4578] | 0.2929   | 0.5368           | 0.3743           |
| train | kickoff − 90 min | 80%   | 285 | 0.6035   | [0.5457, 0.6586] | 0.5233   | 0.7474           | 0.6446           |
| train | kickoff − 90 min | 95%   | 285 | 0.7368   | [0.6828, 0.7846] | 0.7208   | 0.8702           | 0.8403           |
| test  | kickoff − 24 h   | 50%   | 0   | —        | —                | —        | —                | —                |
| test  | kickoff − 24 h   | 80%   | 0   | —        | —                | —        | —                | —                |
| test  | kickoff − 24 h   | 95%   | 0   | —        | —                | —        | —                | —                |
| test  | kickoff − 90 min | 50%   | 0   | —        | —                | —        | —                | —                |
| test  | kickoff − 90 min | 80%   | 0   | —        | —                | —        | —                | —                |
| test  | kickoff − 90 min | 95%   | 0   | —        | —                | —        | —                | —                |

Median |move| ÷ RMS move from the decision to the close (0.674 for a normal move; lower means heavy tails, where Gaussian expectations understate coverage in the middle):

- train, kickoff − 24 h: 0.4415
- train, kickoff − 90 min: 0.4259
- test, kickoff − 24 h: —
- test, kickoff − 90 min: —

## Width vs error

Width in log-odds; error (y − p)² ÷ p(1 − p), whose expectation is 1 for a calibrated probability at any p. A useful interval is wider where the error is larger.

| Split | Decision         | n   | Widest − narrowest third | 95% CI            | Mean standardized error: narrowest third | middle                  | widest                  |
| ----- | ---------------- | --- | ------------------------ | ----------------- | ---------------------------------------- | ----------------------- | ----------------------- |
| train | kickoff − 24 h   | 284 | -0.2058                  | [-0.4241, 0.0291] | 0.9946 [0.8739, 1.132]                   | 1.162 [0.961, 1.3872]   | 0.7888 [0.627, 0.9905]  |
| train | kickoff − 90 min | 284 | 0.0098                   | [-0.2311, 0.2553] | 0.9776 [0.8537, 1.1129]                  | 0.9919 [0.8079, 1.2176] | 0.9875 [0.7921, 1.1914] |
| test  | kickoff − 24 h   | 0   | —                        | —                 | —                                        | —                       | —                       |
| test  | kickoff − 90 min | 0   | —                        | —                 | —                                        | —                       | —                       |

## EV coverage

This database has no contract settlement or venue tables: not measured, and not evidence either way.

## Labels with all sources on

0 slate contracts evaluated at 2026-11-21T23:32:13.576Z; 0 labels changed (the consensus is labelled "no approved signal" either way).

| Interval verdict: estimation only → all sources | Contracts |
| ----------------------------------------------- | --------- |
