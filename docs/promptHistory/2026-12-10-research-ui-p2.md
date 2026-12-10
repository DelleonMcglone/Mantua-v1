# Prompt history — generative research UI, P2 (Tasks 120 and 121)

## Original prompt (owner, 2026-12-10)

> yes, continue plz

In answer to: P1 is complete; P2 has not been started and will not be
unless asked. (`docs/specs/generative-research-ui.md` §7.)

## Refined prompt

Build §7 in two pull requests, each through CI and the preview before
the next:

1. **Task 120** — what a turn shows: deterministic selection from the
   reader's own question (order within a read, one place held in the
   turn, the calculator open when asked for), and chart-specific
   follow-up prompts in the Analyst chat.
2. **Task 121** — how a turn is laid out: related charts side by side on
   wide screens, one column on phones.

Range controls are already drawn wherever a result supports a range
(Task 116), so §7's "range controls" needs no new work unless a result
gains history.

The P0 and P1 rules hold, and §7 adds: selection is deterministic; the
model supplies no chart value and chooses no chart.

**Success:** §7 and §11 for these features with unit and browser tests,
and every existing suite passing.
**Failure:** a chart chosen or moved by model text, a prompt carrying
text a result could steer, or any change to the Agent chat's confirm
flow.

## Why the refined prompt is better

§7 is four features in one sentence and an estimate of five to ten days.
The refinement splits it by what changes (content, then layout), notes
the one item already done, and fixes two choices §7 leaves open: the
question, not the model, selects; and the Agent chat keeps its existing
chips instead of gaining a second set.

## Part 2 (Task 121)

The owner chose "Merge PR 338 into main" on 2026-12-10, and part 2
started after the merge, as the refined prompt set out: multi-chart
layouts, deterministic, with phones unchanged.
