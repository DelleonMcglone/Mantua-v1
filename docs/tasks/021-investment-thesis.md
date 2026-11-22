# Task 021 — Investment thesis generation (P1, Stage 2)

Owner brief, 2026-11-22. Branch `021-investment-thesis`.

## Description

Task 020 makes a call on each opportunity. A trader needs more than a
call: a short, honest argument they can read in a minute, check, act on
and look back at. This task writes a structured, falsifiable thesis for
every Actionable, Wait and Investigate opportunity, built only from
Mantua's own data, and reviews each thesis after the game settles.

The thesis explains. It does not persuade, and it never tells the reader
to trade. A Pass has no thesis.

The structured fields are the source of truth. The prose is written by a
versioned template (`template/1`); no language model is used, so there is
no model or prompt to pin. Every value reaches a sentence through a field
path, and the mapping from sentence to fields is stored with the thesis.

## Success criteria

- Every Actionable, Wait and Investigate opportunity gets a structured
  thesis with all required sections, prose, and a sentence-to-field
  mapping.
- Faithfulness, balance and banned-language tests pass for every thesis.
- Theses are versioned, linked when inputs change, and recorded before
  kickoff.
- Settled theses get a review with a label, and the aggregate review
  report runs.
- The hand review of 20 theses is done and its findings fixed.

## Failure conditions

- Any statement not traceable to Mantua's data, or any outside fact.
- A thesis without "The market's case", or with a shorter one than
  Mantua's case.
- Hype or certainty language, or an instruction to trade.
- Editing a recorded thesis after kickoff.
- Changing models or rules automatically from review results.

## Edge cases

- **One factor only.** The thesis says the whole difference rests on that
  factor, and the market's case gives the market's side of it.
- **Several venues.** Only Polymarket is approved (D-164); the thesis
  says it is the one venue priced.
- **Wait to Actionable.** The call is a key input, so the change makes a
  new version linked to the one before, with the change listed.
- **Invalidated before kickoff.** When the call becomes Pass the open
  thesis moves to `invalidated` with Task 020's reasons. If the call
  comes back, a new version re-opens it.
- **Ties and voids.** The review label is "no result (tie or void)".
- **A factor that cannot be checked afterwards.** The review label is
  "unverifiable".
- **No actionable opportunity on a slate.** No thesis is written, and the
  report says that this is a normal result.

## What is not built

- **Real theses.** No signal is approved (D-163), so every production
  call is Pass and production has no thesis. Tests and the hand review
  use constructed inputs.
- **A live read of Task 009's explanation.** Explanations are produced
  per game and model offline and are not stored for a live signal.
  `fromExplanation` converts one when it exists; until then "Why Mantua
  differs" says that no factor breakdown is recorded.
- **Checking a factor after the game.** No post-game data on a factor's
  assumption is stored (whether a player played, for example), so the
  stored-data review records each factor as unverifiable. The label
  rules themselves are tested.
- **Moving a thesis to `active` automatically.** `moveTo` records it, but
  nothing yet reports a paper trade or a trade to it.
- **Outside evidence.** The research agent task adds it later, in its own
  labelled section.
- **Recording in production** is off until the owner sets the repo
  variable `THESIS_RECORDING` to `1`.

## Checklist

- [x] Ten sections as structured rows, each with its field and source.
- [x] Templated prose with a stored sentence-to-field mapping.
- [x] Faithfulness, balance and banned-language checks; a thesis that
      fails is refused.
- [x] `generate_thesis(contract_id, side, as_of)` and the slate run.
- [x] Versions linked on a change of call or key input, with the change
      shown.
- [x] Insert-only record of versions and lifecycle events (migration
      0047), refused at or after kickoff.
- [x] Lifecycle: draft, active, invalidated, settled, reviewed.
- [x] Post-settlement review with a label, and the aggregate.
- [x] Hand review of 20 theses, findings recorded and fixed
      (`docs/benchmarks/thesis-021-2026-11-22/`).
- [x] `theses` script and workflow.
- [x] `docs/architecture.md`; lint, typecheck and tests clean.
