# 2026-11-04 — Trade simulator audit and curve fill (Task 094, roadmap P1.4)

Owner: "Im giving you complete permission to figure this out and to
complete the task list", after the cloud environment could not reach the
live API for the first scorecard. Roadmap P1.4: "Audit the assumptions in
Mantua's existing historical trade simulator. Compare simplified
price-impact estimates against Uniswap v4 liquidity curves, recorded
quotes, and actual fills when available. Include fees, spreads or
effective price impact, slippage, latency, and liquidity constraints as
supported by evidence. Report forecast accuracy separately from gross
simulated returns, net simulated returns, and realized P&L."

Refined as Task 094: a written audit of ten assumptions against the hook
and pool code, with status per row, then the smallest correction with
evidence behind it — the fill priced on the constant-product curve the
pools actually use, the fee applied the way v4 applies it, the edge
measured against the all-in cost. Items that need data not on the ledger
(quote age, the opposing pool, external-fill status, actual fills) are
proposed, not built.
