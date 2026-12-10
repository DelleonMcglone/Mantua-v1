# Prompt history — generative research UI, P1 (Tasks 118 and 119)

## Original prompt (owner, 2026-12-10)

> start P1 of the research UI spec once it merges

(`docs/specs/generative-research-ui.md` §6; P0 merged as #334.)

## Refined prompt

Build §6 in two pull requests, each merged when CI is green (the owner's
answers, 2026-12-10):

1. **Task 118** — the three features the existing tool results already
   support: live game intelligence (§6.1), the expected-value simulator
   (§6.4) and portfolio intelligence (§6.5).
2. **Task 119** — the two that need a decision or a server change:
   multi-model comparison (§6.2) with the shadow model kept out of chat,
   as today's policy has it, and forecast calibration (§6.3) from a new
   read-only chat tool that returns the scored record the public
   `/api/calibration` feed already publishes.

The P0 rules hold: every number from a validated tool result or labelled
as the reader's own input; live and pregame never mixed; a
consensus-served estimate never shown as a model; simulated and real
money never mixed; nothing executes.

**Success:** the specification's §11 for these features, with unit tests
for adapters and arithmetic, browser tests in both chats, and the type
check, lint, unit tests, build and browser suites passing.
**Failure:** a fabricated or defaulted number, an order placed from the
calculator, simulated balances shown as real, or shadow results in chat.

## Why the refined prompt is better

§6 lists five features of very different readiness. The refinement
splits them by what they need, records the two product decisions the
specification leaves open (shadow exposure, the calibration data source)
and fixes the delivery.

## Follow-up (owner, 2026-12-10)

> continue

After Task 118 merged (#335). Read as: start Task 119 as refined above.
Nothing in the refinement changed. Two things the checkout decided:

- The analysis result did not say whether the served model is the
  production slot's or the Mantua score model shown in its place, and
  named the shadow model only in a sentence. Both are now additive
  fields (`production.role`, `probabilities.teamStrengthState`), so the
  chart never reads a role out of prose.
- "Matched market baseline" is the reference price recorded with each
  forecast, scored on the same games as the model. The feed's `all`
  slice scores the model on every record and the reference on the subset
  that has one, so the tool uses the feed's one-view-per-game pairing
  (`homeViews`) instead.
