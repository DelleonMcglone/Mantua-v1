# Task 117 — A bad tool result never crashes the Agent chat

Owner, 2026-12-10: "Validate tool results in the Agent chat's cards", the
follow-up found in Task 116. Prompt and refinement:
`docs/promptHistory/2026-12-10-agent-card-validation.md`.

Branch: `claude/blissful-meitner-x1zn4i` (the session's assigned branch
stands in for `117-agent-card-validation`).

## Task description

`renderResult` in `client/src/features/agent/CircleAgentChat.tsx` casts
`step.data` to each card's type and reads it. A result that says "ok" but
lacks a part a card dereferences (`result.venues.includes`,
`t.pnlUsd.toFixed`) throws during render, and the whole agent panel is
replaced by "Your agent hit a problem".

Two layers, both in `client/src/features/agent/`:

1. **A check before the card reads the result.**
   - `shape-check.ts`: `firstProblem(data, spec)`. A spec names parts by
     path (`"games"`, `"games[].polymarket.comparison"`) with a type
     (`array`, `object`, `number`, `string`, `boolean`), `?` for "null
     allowed", `??` for "null or absent allowed". Nothing under a null or
     absent parent is checked. An element of a list that a path reads
     into must be an object, so a `null` in `legs` fails.
   - `card-shapes.ts`, `card-shapes-research.ts`: one spec per tool, read
     off the card's code. Only what would throw is listed (containers
     that are mapped or indexed, numbers and strings a method is called
     on). A value a card only prints is not, so a working card is never
     hidden by a stricter rule than its own code.
   - `card-check.ts`: `cardVerdict(tool, data)` → draw; draw nothing (the
     result's own `status` is not "ok", so the reply's words cover it); or
     "unreadable" with the first failing path. An analysis is checked by
     the card it will draw: the brief when there is one, else the
     estimator's own card. The dossier is checked only for the part of
     the brief its card reads (the decision).
2. **An error boundary around each card** (`CardBoundary.tsx`), for a
   render error the check could not foresee (for example a `null` element
   inside a list). The card is replaced by the same line; the error and
   the tool are logged to the console.

3. **A pending trade is not a fill.** `mantua_execute_trade` and
   `mantua_sell_position` return `status: "pending"` when the receipt
   times out (hash possibly null). The receipt case drew a green
   "Bought …" for it; it now draws "Submitted, not confirmed yet", with
   the hash when there is one. Found by the review; display only, no
   trade logic changed.

What the reader sees for a result that cannot be drawn: "This result
could not be displayed." in place of that one card. The prose, the other
cards, the charts and the confirm step of other cards are untouched.

## Success criteria

- The crash is reproduced in a browser test and no longer happens.
- A valid result draws the card it drew before: every existing browser
  test passes unchanged.
- Type check, lint with zero warnings, unit tests, the client build, the
  desktop and mobile browser suites.

## Failure conditions

- A valid result loses its card, or a confirm or a receipt is hidden by a
  check stricter than the card's own code.
- A malformed result crashes the panel.
- Any change to wallet, confirmation or trade behaviour.

## Edge cases

- A result that is not an object (`null`, a string): unreadable.
- A result whose `status` is not "ok" and lacks the card's parts: nothing
  is drawn, as before for the tools that already checked.
- Optional parts (`fill`, `portfolio`, `policy`, a venue): absent or null
  is fine; present, their numbers must be numbers.
- A tool with no spec (a future tool): drawn as before, inside the
  boundary.
- A step that is still running or that failed: unchanged (spinner, error
  banner).
- Source-pill tools: unchanged (they never read the result).

## Implementation checklist

- [x] Task document and prompt history
- [x] `shape-check.ts` + tests
- [x] `card-shapes.ts`, `card-shapes-research.ts`, `card-check.ts` + tests
- [x] `CardBoundary.tsx`, wired into `StepCard`
- [x] Browser test replaying the crash (`e2e/agent-bad-results.spec.ts`)
- [x] Type check, lint, unit tests, build, browser suites
- [x] Independent code review and fixes (a Claude reviewer agent stood in
      for o3 and Gemini, which are not reachable from this environment)
- [x] `docs/architecture.md` updated

## Review

The reviewer compared every spec with the server's real results,
refusals and pending states included, and found no result a spec would
wrongly reject. Its findings, all applied and confirmed:

- Rules stricter than the card's own code were relaxed (`??`): the
  preview's `market`, `estimate` and `fees`; gap and price fields the
  formatters tolerate; paper positions read on one branch only; the
  brief's research plan; the dossier's brief.
- A `null` or non-object entry in a list a card reads into now fails the
  check; social post URLs and balance values are checked.
- The pending trade receipt (above), and a `key` on the boundary.

Left as it is: `manage_wallet` carries the wallet's own `status`
("active"), so a malformed result of that tool draws nothing rather than
the "could not be displayed" line. Its refusal (`cap_raise_rejected`, no
address) used to throw and now correctly draws nothing.

## Result

- Unit tests: 13 for the checker and the verdicts.
- Browser test `e2e/agent-bad-results.spec.ts`: the original crash (an
  "ok" result with no `venues` list), a result that is not ok, a render
  error past the check (caught by the boundary), a pending trade, and a
  complete result after them, in one reply.
