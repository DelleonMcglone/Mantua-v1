# Sizing report — 2026-11-22T02:42:41.611Z

**Every figure in the backtest is a simulation.** Paper capital 10000 dollars; settings version 1 (mode no_trades); 0 settled opportunities with stored books; the vault is never read.

## Backtest of sizing rules (simulation)

| Rule         | Bets | Total return | 95% interval | Growth per slate | Max drawdown | Longest losing streak | Volatility | P(ending 20% down) | Caps binding |
| ------------ | ---- | ------------ | ------------ | ---------------- | ------------ | --------------------- | ---------- | ------------------ | ------------ |
| flat stake   | 0    | 0            | —            | 0                | 0            | 0                     | 0          | —                  | —            |
| Kelly × 0.1  | 0    | 0            | —            | 0                | 0            | 0                     | 0          | —                  | —            |
| Kelly × 0.25 | 0    | 0            | —            | 0                | 0            | 0                     | 0          | —                  | —            |
| Kelly × 0.5  | 0    | 0            | —            | 0                | 0            | 0                     | 0          | —                  | —            |

**Default supported by the backtest:** no trades. No rule placed a bet: nothing in the current signal set is sizeable (no approved signal with a positive label), so no rule makes money after costs.

## The week's slate, sized on paper capital

This database has no venue tables: the slate is not sized here.

A recommendation only: you decide. No order is placed or prepared.
