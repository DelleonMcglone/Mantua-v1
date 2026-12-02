# Prompt history — structured sports intelligence responses (Task 110)

**Original (owner, 2026-11-08):** the file `mantua_structured_responses.md`
— eight design principles (conclusion first, scan before depth, compare like
with like, disagreement is not an edge, show uncertainty, separate game
states, make the next step clear, never invent missing data), the default
slate response (header, like-for-like table, top three matchups by research
importance, other games, live and completed apart, takeaway, follow-ups),
the expanded matchup response (snapshot, story, key factors, why Mantua
disagrees, what invalidates it, confidence and data quality, decision
support), chat presentation requirements, ten guardrails, an implementation
checklist and acceptance criteria.

**Refined:** the structure lives in two pure server modules that arrange
what the estimator already computed — a slate builder behind a new
`mantua_slate_intelligence` tool and a `brief` block on every
`mantua_analyze_market` result — rendered as cards with contextual follow-up
chips, with the rules the spec states carried in code (priority weighs the
gap by confidence and data completeness; twenty points is an audit, not an
edge; live games never rank against pregame lines; unverified figures say
"unavailable"; the decision vocabulary has no "bet"). The prose rules go in
the system prompt. Nothing in the estimator, the forecast ledger or the
execution gate changes.

**Why the refinement is better:** the chat renderer has no markdown
headings or tables, so the spec's hierarchy had to be cards or nothing; and
putting the ranking, separation and "unavailable" rules in tested code
means the model cannot talk its way past them in a long reply.
