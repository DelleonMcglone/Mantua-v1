# Prompt history — the unprompted agent paper-trading loop (Task 114 / PT-010)

**Original (owner, 2026-11-08):** "build the unprompted agent
paper-trading loop" — the roadmap item Task 109 left open after paper
trading shipped.

**Refined:** a scheduled tick (hourly, from Actions, behind the cron
secret) that analyses the pregame slate once and, for every user who
opted in with `paper.autoLoop` and already runs a paper portfolio, places
simulated buys on the matchups whose brief says Paper trade — one per
game, at the user's auto stake capped by their per-trade limit, inside
their daily paper budget and a per-run cap — with the brief's thesis and
the agent's probability recorded on each fill and an audit row per
attempt. The decision logic is pure and tested; the opt-in is off by
default and lives beside the paper portfolio on the profile page.

**Why the refinement is better:** "unprompted" is only acceptable when
the user has said so twice (opted in, and started a paper portfolio),
when the rule for acting is the one already shown on every brief (Paper
trade, never a bare gap), and when every fill can be judged later against
its own thesis. Reusing the brief's decision, the paper quote and the
paper store means the loop invents nothing: the same code the user's
ticket runs, on a timer, with no USDC.
