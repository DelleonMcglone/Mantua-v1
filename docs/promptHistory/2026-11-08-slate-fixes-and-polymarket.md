# Prompt history — slate follow-through and Polymarket (Task 111)

**Original (owner, 2026-11-08):** "Analyze this response from Mantua" — the
agent's answer to "Analyze todays games that start after 4pm EST and
compare them against polymarket": a schedule read with a wrong opening
sentence about kickoff times, five separate analyses instead of the slate
card, a marketplace search, a failed payment to a Base-only Polymarket
service from the Arc buyer wallet, a second search, and six hundred words
of otherwise honest prose with no next step. Then: "Yes, fix them and add
Polymarket too."

**Refined:** four code fixes and one feature. (1) Every schedule row
carries the kickoff on the Eastern clock so the model never converts UTC.
(2) The slate tool takes a kickoff window and a Polymarket flag, so a
filtered or comparative slate question is still one call and one card.
(3) The slate and the brief use one assessment vocabulary — twenty points
is "Audit forecast" in both — and "Research further" becomes reachable in
the brief (a material gap on weak inputs). (4) Marketplace search results
say whether the buyer wallet can pay each service, payable first, with a
note, and the prompt forbids calling an unpayable one. (5) Polymarket's
public Gamma API, which costs nothing, is read by a pure module that
matches games by nickname and kickoff; the slate table gains Polymarket's
price for the same team and the gap against Mantua, a live Polymarket game
shows its price and no gap, and a standalone `mantua_polymarket_prices`
tool answers Polymarket-only questions with the sportsbook reference
beside it.

**Why the refinement is better:** the owner's reading of the answer put
the blame on the model; the trace put three of the faults on the tools we
gave it. Fixing the tools (a filter the model can pass, a time it can
quote, a verdict it can read before paying) is durable where a prompt
scolding is not. Reading Polymarket from its public API answers the
question the owner actually asked, costs nothing, and keeps the spec's
guardrails in code: same team, pregame against pregame only, never an
executable price.
