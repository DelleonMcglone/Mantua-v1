# Task 019 — Scenario analysis (P1, Stage 2)

Owner brief, 2026-11-22. Branch `019-scenario-analysis`.

## Description

Intervals say how uncertain a number is. Scenarios answer another
question: what happens to the trade if something specific turns out a
certain way? The scenario engine applies named overrides to the inputs at
as_of and re-runs the existing pipeline (Tasks 013–018) on them. It shows
which decisions flip and gives a slate-level picture of outcomes.

The engine computes nothing itself. A test fails if a scenario file
prices, sizes or writes to a live store.

## Success criteria

- The engine re-runs the full pipeline with overrides, and the base
  scenario matches the live results exactly.
- Every evaluable opportunity gets the standard scenario table, decision
  flips, break-even values and a robustness label.
- User-defined scenarios validate, run, and can be saved and re-run.
- Slate P&L distributions work, by enumeration and by simulation.
- Hypothetical inputs never reach live stores, proven by tests.
- The historical back-check of information scenarios is reported.

## Failure conditions

- Re-implementing EV, costs or sizing in the scenario engine.
- Hypothetical inputs leaking into live data, forecasts, shadow mode or
  calibration records.
- Accepting invalid or impossible overrides.
- Calling an opportunity "robust" when a standard scenario flips it.
- Hiding the independence assumption in slate P&L.

## Edge cases

- Several uncertain players on one team: each resolved each way.
- A scenario that leaves nothing to trade (depth to zero): not tradeable,
  size zero.
- Overrides that conflict: rejected, naming the conflict.
- Positions on both sides of a game: one pays in every outcome.
- Very large slates: simulated with a fixed seed beyond 12 games.
- A void: the price is refunded, the fees are not (Tasks 013 and 016).
- Contracts already settled: a market that is not open has no EV, so its
  scenarios are not evaluable and say why.

## Checklist

- [x] Override schema and validation.
- [x] Engine: overrides applied to inputs, pipeline re-run, base equals
      live.
- [x] Standard set: information, model, price and liquidity, cost,
      contract; skipped ones listed with reasons.
- [x] Table: flips, break-evens, robustness label, the wait note.
- [x] `run_scenario` and saved, versioned scenarios.
- [x] Slate P&L by enumeration and simulation; slate scenarios.
- [x] Hypothetical data never written to live stores (tests).
- [x] Back-check harness and report.
- [x] `docs/architecture.md`; lint, typecheck and tests clean.

## Results (2026-11-22)

- **The engine and every scenario kind are built and tested** on
  hand-computed cases and end to end on stored data.
- **Today's output is thin, for known reasons:**
  - no model is approved, so every base case is the consensus, whose net
    EV is not positive. Robustness is "not applicable" for every
    contract;
  - nothing is sized, so the slate has no P&L to distribute.
- **Information scenarios are not available today.** The consensus prices
  player status itself, and Task 004's quarterback models run offline and
  are not approved, so no information model is wired. A status override
  is refused with that explanation; the effect can be given as a
  probability or a log-odds shift. The interface for a model is in place
  and tested.
- **The back-check has no cases**, for the same reason: no information
  scenario makes a prediction to compare with the closing market.
- **Stated limits:**
  - slate P&L treats games as independent and leaves ties out of the
    joint outcomes;
  - the "most bearish eligible model" scenario is skipped while no model
    is eligible;
  - the slippage and spread scenarios need stored history and are skipped
    where it is missing.

## Correction (2026-11-23): slate P&L settled by each contract's payout probability

The Stage 2 gate (Task 029, finding F4-1) found that the slate P&L
compared a raw consensus P(home) with what each position cost: positions
were settled as paying $1 when their team won, with the game's raw
P(home), and ties were left out.

Each position now pays what its own contract pays in each outcome of its
game, by Task 013's `payout_probability` for that contract (its side and
its tie, overtime and void rules). A game's outcomes lie on one line; a
home and an away contract share its tie band, so both sides of one game
stay consistent, and a contract whose regulation tie loses loses with
both. A void keeps only what is not refunded. The enumeration is still
exact (outcomes with the same P&L are merged game by game). A position
with no spec in force is valued at its price and listed. The size of the
change is at most about 0.17 points of probability per position for an
overtime-included contract whose tie pays half, and about 3 points for
one that excludes overtime and loses a regulation tie.
