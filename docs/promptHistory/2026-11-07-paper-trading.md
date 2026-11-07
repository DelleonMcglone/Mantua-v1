# Prompt history — paper trading (Task 109)

**Original (owner, 2026-11-07):** a product proposal: "I would add Paper
Trading as a core feature of Mantua.AI, not simply as a trading simulator"
— research a market → paper trade → real trade → track performance; paper
trading uses the wallet balance as a reference without spending, locking or
transferring funds; agents research and paper trade under explicit limits
and are evaluated when games settle; nine product rules (snapshot starting
capital, never debit real funds, simulate with observable prices/depth/fees,
separate portfolios, agent permissions, real-trade authorisation unchanged,
no silent conversion, settle against outcomes, report simulated P&L
separately); four milestones; "Add paper trading to the roadmap now, design
it around the existing Mantua research and execution experience, and
implement."

**Refined:** Phase 20 (P1) in the roadmap; D-145 records the design
decisions the proposal left open: the snapshot floor ($100 when the wallet
holds less), the two fill sources (the real quoter and hook fee when a
market exists, the reference line with the ceiling fee and no impact when
none does — recorded on every fill), the market's own open/close window for
paper trades, settlement from the canonical final with tie → void, a
`paper` block in the agent policy, and the rule that the paper record
scores its own Brier rather than writing to the forecast ledger. Milestones
1–3 and the chat half of milestone 4 shipped in one change; the scheduled,
unprompted agent paper loop is the named follow-up.

**Why the refinement is better:** the proposal's "account for real pool
depth, slippage, fees" is true only where a pool exists, and no Mantua
market exists onchain yet — so the first version has to be honest about
pricing from the reference line and must switch to the real quoter without
a code change when pools appear. Keeping the paper tables, routes and cards
entirely apart from the real ones (rather than a flag on shared rows) is
what makes the "never mixed" rule structural instead of a display choice.
