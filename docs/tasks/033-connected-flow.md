# Task 033 — Connect Research → Compare → Paper Trade → Execute → Monitor (P2, Stage 2)

Owner brief, 2026-11-23. Branch `033-connected-flow`.

## Description

One continuous flow from a research finding to a paper order and its
follow-up, in the UI (`/ops/flow`) and in chat (Task 032), without any new
calculation. A **decision** is opened when the user starts looking at a
game or opportunity. Every step after that runs an existing module and is
appended to the decision's timeline. The UI and chat read and write the
same decision, so either can pick up where the other stopped.

## Success criteria

- A decision object carries context through every step, in the UI and in chat.
- Each step links to the next in one action, with nothing re-entered.
- The monitoring view and the decision timeline work through settlement and review.
- Continuity journeys show zero re-entry and zero leaving Mantua.
- After this task, re-run the Stage 2 gate (Task 029).

## Failure conditions

- Any step that requires re-entering data already in the decision.
- New calculations in the flow layer.
- Chat and UI holding different state for the same decision.

## Decisions taken in the build

- **The decision object** (migration 0057; all three tables insert-only, with the ledger's immutability trigger):
  - `decisions` holds the game, the contract and side when known, where it was opened from, and the chat conversation that opened it.
  - `decision_steps` is the timeline. Each step records its kind, who took it (user, chat or Mantua), its source task, the ids it rests on (inputs, preview id, thesis version, order id), a one-line summary and how long it took.
  - `watchlist_entries` holds watchlist adds and removes; the latest entry for each game and contract wins.
  - Status, the latest step of each kind and the next step are derived from the steps (`state.ts`), never stored.
- **Resume, not duplicate:** opening a decision on a game and contract that already has an open decision resumes that decision, from any device, from the UI or from chat. Different contracts on the same game are separate decisions. A settled decision is not resumed.
- **Steps run the existing modules through the assistant's tool layer** (`steps.ts`):
  - findings (030), comparison (009), call (020), thesis (021), scenarios (019), size (018), and a preview (028) with the recommended size filled in;
  - the UI and chat therefore get the same results;
  - a step that needs a contract on a game-only decision says so and records nothing.
- **Orders join the timeline from anywhere:**
  - a refreshed or edited preview is recorded on the decision that made the original (`follow.ts`, hooked into the Task 028 routes);
  - a paper order confirmed from that preview is recorded too, so an order placed on the preview screen (for example from a chat link) is still on the decision.
- **The monitoring view** (`monitor.ts`) shows each module's own values:
  - position P&L (023), the game's exposure (024) and risk status (026);
  - events on the game or contract in the last 7 days (031);
  - the latest call and its wait (020);
  - the thesis checklist checked now (021, via 031's check);
  - after settlement: the thesis review (021) and each closed trade's report card (025).
- **Back-links:**
  - a position's contract finds its decisions, newest first;
  - a preview id finds the decision that made it;
  - a decision's view lists its previews (with their Task 028 state), orders and position.
- **Chat parity:** three assistant tools (`tools-decisions.ts`).
  - `decisions` (read): one decision, or the last week's decisions.
  - `open_decision`: starts or resumes a decision, and links a decision chat starts to its conversation.
  - `decision_step`: runs a step, recorded as the chat's.

  Answers that return a decision carry an "Open the decision" link. On the flow page, chat sits beside the decision. Each question names the decision (the name is visible in the message), and chat's links open the decision or preview on the page.

- **No new calculations:**
  - a static test fails on any arithmetic or `Math` in `lib/decisions` outside `timing.ts`, which only measures durations;
  - the tools test keeps the decisions code from importing order placement, confirmation or ledger writes.
- **One key per page:** the operator key is typed once and kept in memory only. Every panel on the page uses it: steps, the preview and its confirmation, monitoring and chat.
- **Entry points into a decision, each one action:**
  - the slate (Task 020's calls; each row opens its decision with game, contract and side carried);
  - the watchlist, showing each entry's latest call and its events;
  - a position's contract;
  - a link: `?d=<decision>` or `?game=&contract=&contractSide=&origin=`. `side` is not used because the app's launch links already take that parameter.

## Edge cases

- **Abandoned and resumed days later:**
  - the view is read fresh on every request;
  - old previews show as expired by Task 028's frozen expiry (tested), and new numbers come from a new preview step;
  - the next step is still offered.
- **Several decisions on one game:** one per contract; a game-only decision picks up the contract its latest step chose.
- **The call changes mid-flow:** the call step can be re-run, and the timeline keeps both results. The latest result is shown, and monitoring reads the latest recorded call.
- **A paper order partly filled:** the view shows each order's state, quantity and filled quantity as Task 027 records them.
- **A game postponed mid-flow:** the modules report it; each step shows what its module returns, and the flow adds nothing.

## Load times

Targets are 95th percentiles: a step within 3 s, the decision view within 2.5 s, and monitoring within 4 s (`timing.ts`). Each step records its duration. `GET /api/ops/decisions/timing` reports the 95th percentile for each step kind against the target, and the monitoring response carries its own load time.

A local run on the scratch database (20 runs each) measured: every step 1–9 ms, the decision view 1 ms and monitoring 9 ms. That database holds little data, so these are lower bounds. Production figures come from the timing endpoint once decisions are used.

## Continuity journeys

These are Playwright journeys against a stand-in that holds one decision store for the page and chat (`client/e2e/flow.spec.ts`; phone widths in `e2e/mobile/flow.spec.ts`). Re-entry counts any decision data typed again. Leaving counts any step that needed another page or app.

| Journey                                                                                                                                                                                   | Re-entry | Leaving Mantua |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | -------------- |
| Sunday slate: load the slate, open an opportunity, then findings, comparison, call, thesis, scenarios, a preview opened in place, confirming the paper order, the position and monitoring | 0        | 0              |
| No-trade week: the call is Pass, the game goes on the watchlist, and a later session resumes the decision from the list with its timeline and next step                                   | 0        | 0              |
| From an alert: chat runs a step on the same decision, and chat's link opens the decision in place                                                                                         | 0        | 0              |
| A game-only decision: a step that needs a contract says so, and the contract is typed once                                                                                                | 0        | 0              |

The operator key is typed once per page load. It is the page's authentication, kept in memory only on purpose, and not decision data. Every step was within its target in the journeys. The same key was sent with every request.

## Checklist

- [x] Decision object with persistence (0057), resume, and chat/UI sharing.
- [x] Linked steps, the watchlist and the slate entry point.
- [x] Monitoring view and decision timeline, through settlement and review.
- [x] Chat and UI parity (three assistant tools; the evaluation set gains seven questions, version 2, with both actions run dry).
- [x] Continuity journey results (above), desktop and phone.
- [x] Task doc and architecture notes.
