# Prompt history — validate tool results in the Agent chat's cards (Task 117)

## Original prompt (owner, 2026-12-10)

> Do this task here: "Validate tool results in the Agent chat's cards"

The task was suggested during Task 116: the Agent chat's cards cast their
tool result to a type without checking it, so a malformed result can
throw during render and crash the whole panel (seen when a result that
said "ok" carried no `venues` list).

## Refined prompt

Make a malformed, partial or unexpected tool result harmless in the Agent
chat. Before a card reads a result, check the parts that card cannot draw
without; a result that fails draws one quiet line (or nothing, when the
result itself says it is not "ok"), and an error boundary around each
card catches what the check could not foresee. A valid result draws
exactly the card it drew before. No new dependency; wallet, confirmation
and trade behaviour unchanged.

**Success:** unit tests for the checker and the per-tool verdicts; a
browser test that replays the crash and shows the reply intact; type
check, lint, unit tests, build and the browser suites pass.
**Failure:** a valid result that loses its card; a confirm or a success
receipt hidden by an over-strict check; a panel crash.

## Why the refined prompt is better

"Validate" could mean a full schema for every field of twenty cards. The
refinement fixes what is checked (only what would throw, so a working
card is never hidden), what the reader sees, and adds the boundary that
makes the guarantee hold for anything a hand-written check misses.
