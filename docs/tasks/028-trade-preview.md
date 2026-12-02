# Task 028 — Trade preview: price, size, EV, costs, portfolio impact (P1, Stage 2)

Owner brief, 2026-11-23. Branch `028-trade-preview`.

## Description

One preview of a proposed trade, assembled from the existing modules
only and frozen at a moment: what you're buying, Mantua's call, the price,
the size, the money at risk, expected value, costs, risks and portfolio
impact, in that order. The user reviews it and confirms a paper order
from it (Task 027). A confirmed, valid preview is now a required input for
every paper order, and Stage 3's live orders will use the same rule. There
is no live option.

## Success criteria

- `create_preview` returns every section, from the existing modules only,
  with sources.
- Previews expire by time and by price tolerance, and become invalid on
  stale data, a rule change or a call change.
- Paper orders can only be placed from a valid, confirmed preview, proven
  by tests in Task 027.
- Breaches block orders, and trading against a Pass needs a recorded
  acknowledgement.
- Every preview and decision is recorded immutably.
- The preview screen works on desktop and phone, with accessibility
  checks passing.
- No live trading option exists.

## Failure conditions

- A number calculated in the preview instead of the source module.
- A paper order placed without a valid, confirmed preview.
- Confirming an expired or invalid preview.
- Hiding a non-Actionable call, the maximum loss or a limit breach.
- Urgency or pressure design.
- Any live order path.

## Decisions taken in the build

- **Sources gained the numbers the preview needed.** Task 018's `atSize`
  gives total cost, maximum loss and payout, net EV in dollars,
  break-even and the difference from the recommendation; Task 024's
  `check_exposure` gives available capital after the trade; Task 025
  gained the `previewCall` grouping ("against the call", "with the call",
  "no preview").
- **The market consensus shown is Task 014's payout probability**, which
  under D-163 is the consensus.
- **Blocking reuses Task 027's checks.** The preview runs Task 027's
  pre-trade checks for the order it would place; any reason, and any
  Task 024 or Task 026 breach, blocks the order.
- **"Against the call" is a Pass.** Investigate and Wait are shown at the
  top too, but only a Pass needs the acknowledgement.
- **Operator-only.** The screen and API use the operator key, like the
  other operator endpoints, because venue data is operator-only (D-139).
  The key is kept in memory on the page and never stored.
- **Limit orders rest GTC; market orders are IOC.**
- **Replay orders need no preview.** They are the configured test set,
  run in a rolled-back shadow ledger and never kept.
- **Accessibility checks without a new package.** Playwright checks roles,
  labels, keyboard reach, wording and touch targets; axe-core was not
  added.

## Edge cases

- **A size larger than the book:** a partial-fill warning with the size
  that can fill; the size cannot be evaluated, so the order is blocked.
- **A size below the minimum order:** blocked with Task 027's reason.
- **Changing the size several times:** each change is a refresh, with
  what changed; a new size without a new limit takes the worst price for
  that size.
- **A contract on several venues:** Polymarket is the only approved venue
  (D-164), so one venue is previewed and the preview says so.
- **A market pausing during a preview:** the preview becomes invalid at
  once ("the market is paused, not open").
- **Prices at 1¢ or 99¢:** shown to the cent; the fee follows p × (1 − p)
  in Task 016.
- **A paper account with no available capital:** blocked ("not enough
  paper capital").
- **A preview created right before trading closes:** invalid as soon as
  the market is no longer open; the order expires unfilled in Task 027 if
  it closes first.

## Checklist

- [x] Preview API assembled from existing modules, with every source id.
- [x] Sections in order; non-Actionable call at the top; money at risk
      before EV.
- [x] No number computed in the preview (provenance and no-arithmetic
      tests).
- [x] Freezing, expiry, tolerance, invalidation and refresh diffs, from
      versioned settings.
- [x] Confirmation restating the order, blocked cases, the Pass
      acknowledgement, and the preview-id rule in Task 027.
- [x] Immutable preview and decision records (migration 0053).
- [x] Preview screen: desktop and phone, accessible, no pressure design.
- [x] Task doc, architecture notes and API docs; lint, typecheck and tests
      clean.
