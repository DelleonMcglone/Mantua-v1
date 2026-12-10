# Task 120 — Research UI P2, part 1: question-aware charts, chart prompts

Owner, 2026-12-10: "yes, continue plz" (to starting P2 after P1 merged as
#334, #335 and #336).
Specification `docs/specs/generative-research-ui.md` §7.
Prompt and refinement: `docs/promptHistory/2026-12-10-research-ui-p2.md`.
Part 2 (multi-component layouts) is Task 121.

Branch: `claude/project-thread-u4et4b` (the session's assigned branch
stands in for `120-research-ui-p2-question-aware-charts`).

## Task description

§7 asks for prompt-aware visualization selection, range controls,
chart-specific follow-up prompts and multi-component layouts,
deterministic first. This task is the two that change what a reader sees
in a turn; layouts are Task 121. Range controls already exist where a
result supports them (the history chart, Task 116), so none is added.

Client only. No server change, no dependency, no new tool, no prompt
change.

### Question-aware selection

- `prompt-intent.ts`: a fixed list of words and phrases per visualization
  kind, matched as whole words in the reader's own question (the first
  500 characters). The model has no part in it and no tool result is
  read. A question that names no subject prefers nothing.
- `visualizationsForSteps(steps, question)`:
  - within one read, the kinds the question asked for are drawn first;
    the rest keep their order;
  - the calculator opens from the start when the question asked about
    expected value;
  - when the question asked for something, the charts it did not ask for
    stop one short of the turn's six, so one place is held for what it
    did ask for (a later read cannot take a place back).
- Nothing is drawn that was not drawn before: the question orders and
  reserves, it never invents. The reserve has a cost: a turn that would
  fill all six places with charts the question did not ask for shows
  five, whether or not an asked-for chart arrives. The word list is kept
  to plain subject words so an everyday word ("model", "live", "likely",
  "slate") does not set a reserve.
- Each choice depends only on the question and the reads so far, so a
  chart still never moves when a later read lands.
- Both chats: the Analyst chat passes the question of the turn, the Agent
  chat the user's message.

### Chart follow-up prompts

- `follow-ups.ts`: each kind offers at most two prompts, each a fixed
  sentence around the names the chart already shows. Pressing one asks
  its question exactly as typing it would.
- A turn offers at most three, none repeated, never a question already
  asked in the thread, and the charts the question asked for offer theirs
  first.
- Only the latest reply offers prompts, and only once it has finished and
  did not fail. They are one row at the end of the reply, so nothing
  above them moves when they appear or go.
- Analyst chat only. The Agent chat's cards already carry contextual
  follow-up chips (Task 110); a second row would repeat
  them, and the Agent chat's confirm flow is left exactly as it is.

## Rules

- **The model selects nothing.** Selection is a word list over the
  reader's question; prompts are fixed templates.
- **No number goes into a prompt.** A prompt carries names only.
- **A name goes into a prompt only when it is exactly an NFL team's
  name** (full name or nickname, `nfl-teams.ts`; "<team> to win" counts
  as its team). A name is feed text and a prompt is text the model will
  read, so anything else offers no prompt. Venue rows (titles written on
  other platforms) never supply a name.
- **A prompt is a question, never an action.** No prompt trades, and a
  chip does nothing but ask.
- **The question is the reader's, shown as theirs.** The chip's
  accessible name is its label followed by the full question, which is
  also its tooltip, and appears in the thread
  as the reader's message.
- **Quota unchanged.** A pressed prompt is a question like any other and
  counts as one.

## Success criteria

Specification §7 and §11 for these two features; unit tests for the word
list, the registry's ordering and reserve, the prompts and the name
guard; browser tests in the Analyst chat and on phones; the existing
suites unchanged except where a starter prompt's own words now order its
charts; type check, lint, unit tests, build, desktop and mobile suites.

## Failure conditions

- A chart drawn, removed or reordered by anything the model wrote.
- A chart that moves after it was drawn.
- A prompt carrying a number or free text from a result.
- A prompt on an earlier reply, on a streaming reply or on a failed one.
- Any change to the Agent chat's cards, chips or confirm step.

## Edge cases

- No question (older messages): nothing preferred.
- A question longer than 500 characters: only the start is read.
- "ev" inside "every" or "event": not a match.
- "track record": the forecast record when the question is about Mantua
  ("Mantua", "your", "forecast"); otherwise a team's record.
- A question naming two subjects: both preferred.
- An asked-for chart arriving after the turn is full of other asked-for
  charts: the cap of six still holds.
- A name that is not exactly a team's, however name-like: no prompt.
- A live game that is over: no "this quarter" prompt.
- The simulated portfolio: no prompt (the Agent chat draws it; it offers
  none there anyway).

## Implementation checklist

- [x] Task document and prompt history
- [x] `prompt-intent.ts` + tests
- [x] Registry: order, reserve, `asked` + tests
- [x] `follow-ups.ts` + tests
- [x] `ChartFollowUps`, calculator opens when asked
- [x] Analyst and Agent chat wiring
- [x] Browser tests (Analyst, mobile)
- [x] Type check, lint, unit tests, build, browser suites
- [x] Independent code review and fixes (below)
- [x] `docs/architecture.md` updated

## Review

Neither o3 nor Gemini can be reached from this environment, so one
independent Claude reviewer read the staged change. What it found and
what was done:

- Names in prompts were checked by shape, and instruction-shaped text
  could pass. Now only an exact NFL team name passes.
- Everyday words set a reserve and cost a chart. The vaguest words were
  removed, "track record" now depends on whose record is meant, and the
  cost of the reserve is stated above.
- A chip's accessible name did not contain its visible label. It now
  starts with it.
- Chips were 36 px tall on a phone. They are 44 px, and the phone test
  asserts the project's touch target.
- Chips under each chart shifted the reply when they appeared. They are
  one row at the end of the reply.
- A prompt already asked earlier in the thread came back. Every earlier
  question is now excluded.
- Tests: label length is checked for the longest names per kind; the
  streaming and failed gating has a unit test (`analyze-turns.test.ts`);
  the browser test's title says only what it shows.
- `AnalyzePanel.tsx` was over the 150-line rule before this task (335
  lines). The turn view and turn types moved to their own files, which
  leaves it at 263; splitting the rest is outside this task.

Not changed: parallel reads that finish out of start order can change an
earlier-started read's charts. That predates this task.
