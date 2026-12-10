# Prompt history — generative research UI, P0 (Task 116)

## Original prompt (owner, 2026-12-10)

The owner attached the implementation specification now stored at
`docs/specs/generative-research-ui.md` ("Mantua Generative Research UI")
with no further words.

## Refined prompt

Implement the specification's foundation and all of P0 (§5.1–§5.4) in one
pull request, merged once CI is green (both chosen by the owner when asked):

1. A shared visualization layer (`client/src/features/visualizations/`):
   a discriminated union of visualization kinds, runtime-validated adapters
   from tool results, a registry that selects, dedupes and caps what a turn
   shows, and SVG/CSS components in the existing theme tokens.
2. Both chats render it from the tool results they already receive over
   the existing SSE stream: the Analyst chat beside its source pills, the
   Agent chat beside its existing cards.
3. P0 visuals: matchup probability and team comparison; the slate
   divergence chart; cross-platform pricing; probability history.

Every number drawn comes from a validated tool result. Nothing is parsed
from prose, nothing is fabricated, a consensus-served estimate is never
drawn as an independent model, a reference price is never drawn as an
executable one, and a malformed or empty result draws nothing and leaves
the pills and prose as they are.

**Success:** the acceptance list in the specification's §11 for P0, with
adapter and registry unit tests, an end-to-end test of each chat, and the
type check, lint, unit tests and build passing.
**Failure:** a regression of any existing card, pill, quota, consent or
trade flow; a chart from an unvalidated or fabricated value.

## Why the refined prompt is better

The specification covers four phases and leaves the first increment's
size, and what may be done with it, open. The refinement fixes the scope
(foundation plus all of P0), the delivery (one PR, merged when green) and
the two rules that decide every design choice here: values only from
validated tool results, and honest labelling of what each number is.
