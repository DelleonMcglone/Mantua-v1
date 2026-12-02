# Price-gap test: result of 2026-11-30T00:09:21.614Z

**Interim, no verdict.** fewer than 100 trades at a decision time: nothing is concluded, in either direction. Fewest trades at the primary threshold across the two decision times: 0 (a reading needs 100).

Plan `price-gap-2026-11-29` (`docs/benchmarks/price-gap-2026-11-29/pre-registration.md`, SHA-256 `18294659156240e78ff408a38470f7370b5a131d5faf68f1def6dcd6ce39f761`). 10 contracts a trade; primary threshold 0.01 net edge per contract, secondary 0.00 and 0.02; consensus at most 90 minutes old; bootstrap seed 20261129, 2000 resamples by game.

## Coverage

Games with a mapped Polymarket winner contract that have kicked off: 25; not settled yet: 3. Eligible at both decision times: 0.

| Decision time  | Settled | Any stored book | Fresh book | Consensus | Consensus in limit | Eligible | Fillable |
| -------------- | ------- | --------------- | ---------- | --------- | ------------------ | -------- | -------- |
| kickoff − 24 h | 22      | 16              | 6          | 22        | 6                  | 2        | 2        |
| kickoff − 1 h  | 22      | 22              | 4          | 22        | 13                 | 3        | 3        |

Each column counts games and narrows the one before it only where its name says so: a game is eligible when at least one side has a fresh two-sided book, a complete spec, a cost estimate and a consensus within the limit.

**kickoff − 24 h.** Larger net edge per contract of each eligible game (descriptive): lowest -0.0135, median -0.0088, highest -0.0040 over 2 games. Sides that could not be evaluated: stale order book: feed_not_confirmed (20); no order book at as_of (12); no contract spec in force at as_of (8).

**kickoff − 1 h.** Larger net edge per contract of each eligible game (descriptive): lowest -0.0118, median -0.0007, highest 0.0014 over 3 games. Sides that could not be evaluated: stale order book: feed_not_confirmed (36).

## Measures

Net profit per dollar staked is the primary measure. Closing-line value and venue close are per contract, with the number of trades they could be computed for in brackets. Capacity is Task 017's central capacity summed over the trades, in contracts.

### kickoff − 24 h

| Threshold      | Trades | Profit per dollar | 95% interval | Mean net edge at entry | Closing-line value | 95% interval | Venue close | Pooled profit per dollar | Share paid | Capacity |
| -------------- | ------ | ----------------- | ------------ | ---------------------- | ------------------ | ------------ | ----------- | ------------------------ | ---------- | -------- |
| 0.01 (primary) | 0      | —                 | —            | —                      | — (0)              | —            | — (0)       | —                        | —          | 0        |
| 0.00           | 0      | —                 | —            | —                      | — (0)              | —            | — (0)       | —                        | —          | 0        |
| 0.02           | 0      | —                 | —            | —                      | — (0)              | —            | — (0)       | —                        | —          | 0        |

Robustness (no verdict): without the 0 primary trades whose top of book had moved since the stored book, profit per dollar is — (—) over 0 trades.

### kickoff − 1 h

| Threshold      | Trades | Profit per dollar | 95% interval     | Mean net edge at entry | Closing-line value | 95% interval     | Venue close | Pooled profit per dollar | Share paid | Capacity |
| -------------- | ------ | ----------------- | ---------------- | ---------------------- | ------------------ | ---------------- | ----------- | ------------------------ | ---------- | -------- |
| 0.01 (primary) | 0      | —                 | —                | —                      | — (0)              | —                | — (0)       | —                        | —          | 0        |
| 0.00           | 1      | 0.9512            | 0.9512 to 0.9512 | 0.0014                 | 0.0033 (1)         | 0.0033 to 0.0033 | 0.0050 (1)  | 0.9512                   | 1.00       | 132846   |
| 0.02           | 0      | —                 | —                | —                      | — (0)              | —                | — (0)       | —                        | —          | 0        |

Robustness (no verdict): without the 0 primary trades whose top of book had moved since the stored book, profit per dollar is — (—) over 0 trades.
