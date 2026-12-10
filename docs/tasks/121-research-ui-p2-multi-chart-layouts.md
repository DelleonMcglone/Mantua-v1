# Task 121 — Research UI P2, part 2: multi-chart layouts

Specification: `docs/specs/generative-research-ui.md` §7 (P2).
Prompt and refinement: `docs/promptHistory/2026-12-10-research-ui-p2.md`.
Part 1 was Task 120 (#338).

## Description

§7 asks for multi-component layouts. Until now every chart of a reply
took a full row of the chat, one under the other, however wide the panel
was. This task lets two small charts from the same read share a row when
there is room.

## What changes

Client only. No server change, no dependency, no new chart, no change to
what a turn draws or in what order.

- `visualization-layout.ts`: a pure function that groups the charts of
  one read into rows. Two neighbouring charts of a compact kind share a
  row; every other chart has a row of its own. Compact kinds are the
  win-probability bars and the team comparison, which an analysis draws
  together. Charts with a time axis, a wide table or inputs (line
  history, gaps, platforms, calibration, portfolio, the calculator) stay
  full width, and so does the live scoreboard, which is always the only
  chart of its read.
- `StepVisualizations` draws those rows. A shared row is two columns only
  when the chat itself is at least 42rem wide (a container query, so it
  follows the panel, not the window); below that it is one column, which
  is exactly the layout before this task.
- Both chats, since both draw through `StepVisualizations`.

## Rules

- **Deterministic.** The layout reads only the kinds of the charts of one
  read, in the order the registry gave them. The model has no part.
- **Order is unchanged.** The page's reading order, the keyboard order
  and a screen reader's order are the registry's order; a shared row is
  read left to right.
- **Nothing moves.** A read's charts arrive together and are grouped
  only with each other, so a later read does not regroup an earlier one.
  The one case that predates this task still applies: when the registry
  withdraws a team comparison built from separate team reads, an
  analysis gains its own. Rows are keyed by their first chart, so the
  calculator and the range control keep their state through that.
- **Phones are unchanged.** At 360 px and 430 px every chart is a full
  row, as before.

## Success criteria

- On a wide panel, an analysis shows win probability and the team
  comparison side by side, and the line history under them at full width.
- On a narrow panel and on phones the charts stack as before, with no
  horizontal overflow.
- DOM order equals the registry's order.
- Existing unit and browser suites pass unchanged.

## Failure conditions

- A chart reordered, dropped or drawn twice by the layout.
- A wide chart (time axis, table) squeezed into half a row.
- Horizontal overflow at any width.
- Any change to the Agent chat's cards, chips or confirm step.

## Edge cases

- One chart in a read: one full row.
- Three compact charts in a read: the first two pair, the third is full.
- A compact chart between two wide ones: full row.
- A read with no charts: nothing drawn, as before.
- The same chart id never appears in two rows.

## Implementation checklist

- [x] Task document
- [x] `visualization-layout.ts` + tests
- [x] `StepVisualizations` draws rows
- [x] Browser tests (wide panel, narrow panel, phone)
- [x] Type check, lint, unit tests, build, browser suites
- [x] Independent code review and fixes (below)
- [x] `docs/architecture.md` updated

## Review

Neither o3 nor Gemini can be reached from this environment, so one
independent Claude reviewer read the staged change. It found nothing
serious. What it raised and what was done:

- A chart on a row of its own was keyed by position, so it could lose
  its state if a row appeared before it. Rows are now keyed by their
  first chart's id in both shapes.
- The live scoreboard was listed as compact but can never have a
  neighbour, since it is the only chart of its read. It was removed from
  the list, and the tests no longer use inputs the registry cannot make.
- The test's list of kinds is now one the compiler keeps complete.
- A shared row gives both charts the same height. That is intended.
