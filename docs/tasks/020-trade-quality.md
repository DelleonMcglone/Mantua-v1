# Task 020 — Trade quality assessment: Actionable, Investigate, Wait, Pass (P1, Stage 2)

Owner brief, 2026-11-22. Branch `020-trade-quality`.

## Description

A probability difference alone does not establish a profitable
opportunity. This task turns what Tasks 008–019 say about one opportunity
into one transparent call, with its reasons, and records every call so
its track record can be measured.

Each opportunity is assessed against a fixed ten-item checklist. Versioned
rules then make one call: **Actionable**, **Investigate**, **Wait** or
**Pass**. A templated summary describes the call from the assessment's own
fields.

This task makes no trades and places no orders. "Actionable" means the
opportunity is ready for a trade preview. The user decides.

The module computes no probability, EV, cost, size or scenario. Every
number comes from the earlier modules, and a test fails if a file here
prices, sizes or reaches an order function.

## Success criteria

- Every evaluable opportunity gets a call with the full checklist,
  reasons and sources.
- The call rules follow the documented precedence, proven by tests, and
  thresholds are versioned settings.
- Waits re-evaluate automatically at their trigger or expire at kickoff.
- Every call is recorded immutably before kickoff.
- Summaries trace fully to the structured assessment and never tell the
  user to trade.
- The out-of-sample track record is reported for each call type, with
  CIs.

## Failure conditions

- An Actionable call when any blocking item fails.
- Calls based on central EV or unapproved signals.
- Summaries that recommend trading, or that state anything not in the
  assessment.
- Changing thresholds or rules automatically, or without a new version.
- Editing a recorded call after kickoff.
- Placing or preparing an order.

## Edge cases

- **Several venues.** Each venue's contract is assessed on its own. Only
  Polymarket is approved (D-164), so the slate says there is no cheaper
  venue to note.
- **A wait whose trigger never arrives.** Kickoff comes first: an
  `expiry` row is recorded and nothing is assessed.
- **Information arriving early.** Every recording run assesses the whole
  slate and records any call that changed. A wait that resolves before
  its trigger is recorded as a reassessment linked to it, with the same
  alert.
- **A call that changes several times.** Each version is a new row linked
  to the one before. An unchanged call is not repeated.
- **A slate with nothing actionable.** A normal result, stated plainly.
- **A market that pauses after an Actionable call.** The next run finds
  stale data or a not-tradeable book, and the changed call is recorded.
  The Actionable call itself lists "the market halts or its data goes
  stale" among the conditions that end it.
- **Today (D-163).** No signal is approved, so every probability is the
  market consensus and every call is Pass, with "no approved signal"
  among its reasons.

## What is not built

- **Closing line value** in the track record. No closing price is stored
  with a call. The report says so.
- **Replays of earlier seasons.** A replay needs the order books stored
  at the decision time. The feed began on 2026-11-20, so the replay
  covers settled contracts from then on and never the vault.
- **Disagreement classification (Task 009)** is carried as a fact but is
  empty while the probability is the consensus: there is no model
  disagreement to classify.
- **Recording in production** is off until the owner sets the repo
  variable `TRADE_CALLS_RECORDING` to `1`.

## Checklist

- [x] Ten-item checklist, each item pass, fail or warning with its value
      and source.
- [x] Call rules in the documented order; a blocking failure always
      produces Pass with every reason.
- [x] Rules and thresholds as versioned data
      (`docs/trade-quality/call-rules.json`).
- [x] `assess_trade(contract_id, side, as_of)` and the slate version.
- [x] Templated summaries built only from the assessment.
- [x] Insert-only record of calls (migration 0046), refused at or after
      kickoff.
- [x] Waits re-assessed at their trigger, expired at kickoff, with an
      operator alert when one resolves.
- [x] Track record for recorded calls and for the replay, with seeded
      CIs and proposals for the owner.
- [x] `trade:calls` script and the `trade-calls` workflow.
- [x] `docs/architecture.md`; lint, typecheck and tests clean.
