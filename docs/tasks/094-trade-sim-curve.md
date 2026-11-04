# Task 094 — Trade simulator: price the fill on the pool's own curve (roadmap P1.4)

Owner, 2026-11-04: "complete permission to figure this out and to complete
the task list." Roadmap P1.4: audit the simulator's assumptions, compare
its price-impact estimate against the Uniswap v4 liquidity curve, include
fees and slippage as supported by evidence, report forecast accuracy
separately from simulated returns. Audit:
`docs/audits/2026-11-04-trade-simulator-audit.md`. Decision D-138.

## Task description

`trade-sim.ts` charged slippage as a flat 0.5 × stake / depth probability
points and subtracted a fee fraction from the probability gap. The pool it
simulates is a full-range constant-product position whose value depth is
2·L·√p, so a buy of net USDC n fills at an average price p·(1 + 2·n/D) and
ends at p·(1 + 2·n/D)²; the hook takes rate × (1 − p) of the gross input
first. The old charge understated impact by half at p = 0.5 and by two
thirds at p = 0.75.

Delivered: `curveFill(netUsdc, poolBps, depthUsdc)` (pure) and a
simulation that applies the fee on the gross input at the pre-trade
price, fills the net on the curve, and measures the edge against the
all-in cost per contract (stake / contracts). `SimAssumptions` gains
`fillModel: "constant-product-full-range-v1"` and loses `slippageFactor`;
`SimTrade` gains `costBps`. The disclaimer names the ceiling fee, the
curve, and the other-side complement assumption.

## Success criteria

- [x] `curveFill`: vanishing stake fills at p and buys n/p contracts;
      10% of depth at p = 0.5 fills at 0.60 on average, ends at 0.72; the
      same share at p = 0.25 moves half as far; contracts × average fill
      = net; end price capped at 1.
- [x] Default example (p 0.50, depth 5 000, stake 25): fee 0.0875, fill
      5 050 bps, all-in cost 5 068 bps, contracts 49.333, win P&L 24.333,
      void −0.333 — all hand-checked in the audit §2.
- [x] Skip reasons, void handling, drawdown and ROI unchanged in meaning;
      `meanEdgeBps` now measures against the all-in cost.
- [x] Scorecard assumptions line prints the fill model.
- [x] Typecheck, lint (`--max-warnings 0`), Prettier, forecast and
      calibration tests green.

## Failure conditions

- Any change to what the agent, the edge qualifier or trading reads —
  none; the simulator is read by the calibration report and the
  scorecard only.
- Presenting the simulation as realized returns — no; the disclaimer and
  the scorecard's section heading say "never executed".

## Out of scope, recorded (audit §4)

Quote age on the ledger row, the opposing pool's real quote, excluding
pools with no external fill, and a fill-vs-simulation comparison on
actual agent fills.
