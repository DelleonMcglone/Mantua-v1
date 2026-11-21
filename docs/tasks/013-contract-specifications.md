# Task 013 — Market settlement rules and contract specifications (P1, Stage 2)

Owner brief, 2026-11-21. Branch `013-contract-specifications`, from `main`
after Task 012 (PRs #250–#253, D-164, D-165).

## Description

A venue price can be compared with a Mantua probability only when we know
exactly what the contract pays for. Two contracts that both say "Eagles
win" can differ on:

- ties and overtime;
- postponement and cancellation;
- the settlement source and its timing.

This task turns each contract's rules into a structured, versioned
specification and uses it in three ways:

1. **Payout probability.** Convert game-outcome probabilities into the
   probability, and expected payout, that a contract pays YES under its own
   rules.
2. **Equivalence.** Decide which contracts are truly equivalent across
   venues, and flag the ones that only look alike.
3. **Settlement checks.** Check actual settlements against the rules, and
   give traders a plain-language summary.

Venue in scope: Polymarket (international), the only venue D-164
approved. The code is venue-agnostic, so a second venue is an extractor,
not a rewrite.

## Success criteria

- **Specs.** Every mapped NFL contract from Task 012 has a versioned spec
  that records each field's source. It is either spec complete or in the
  review queue with its missing fields listed.
- **Payout probability.** `payout_probability` is correct for every edge
  rule, proven by tests: win, loss, tie at 50-50, tie as NO, overtime
  excluded, and no result.
- **Equivalence.** Classes are built, and near-matches are flagged with
  their differences.
- **Rule changes.** A rule change (new description text or a new
  clarification) creates a new version with a diff and raises an alert.
- **Settlements.** Settlements are checked against the spec, and settlement
  history is reported per venue.
- **Summaries.** Plain-language summaries are generated from the spec only,
  and show unknown fields.

## Failure conditions

- Guessing or defaulting a payout-affecting rule.
- Comparing a venue price with the raw win probability instead of the
  payout probability.
- Treating "similar" contracts as equivalent.
- Missing a rule change, or applying new rules to past data.
- Using a contract that is not spec complete in EV, trade quality or trade
  preview.

## Edge cases

- Regular-season ties. Playoff games cannot tie, by league rule.
- Postponed games played days later, inside or outside the venue's
  deadline.
- Games moved to a neutral site; forfeits.
- A data provider that corrects a score after settlement.
- Voided contracts with refunds. Polymarket does not void: its fallback is
  an equal split, where each share pays $0.50.
- Rules changed mid-season, including through Polymarket clarifications,
  which are published separately from the market description.
- An oracle whose result differs from the official one. Polymarket
  settles through UMA, with a 15-minute challenge window on these markets
  and a DVM vote if disputed twice.
- Rules text in an unexpected format: an unrecognised sentence is never
  interpreted.

## Documented estimates

- **Regular-season ties.** 8 ties in 2,383 games, 2017–2025 (the
  10-minute overtime era), a rate of 0.336%. Source: nflverse `games.csv`
  (the Task 001 schedule source), read 2026-11-21.
- **Regular-season games tied after regulation.** 131 of 2,383, a rate of
  5.50%. Used only for contracts that exclude overtime.
- **Playoffs.** No ties, by NFL rule.
- **No-result probability: not estimated.** nflverse omits cancelled games
  (2022 BUF at CIN has no row), so the data cannot support a rate.
  `payout_probability` reports the probability given a result, plus the
  no-result payout the rules specify, with that probability stated as not
  estimated.

## Checklist

- [x] Spec schema with per-field source and status; payout-affecting fields
      listed.
- [x] Polymarket extraction from Gamma API fields and the rules text
      (recorded fixtures), including tricky wording.
- [x] Unknown fields go to the review queue with the missing list. Owner
      confirmations are recorded with a decision id, never defaulted.
- [x] Versioned store (migration), `get_spec(contract_id, as_of)`, rule
      change → new version, diff, alert.
- [x] Clarifications fetched on a schedule and included in the raw text.
- [x] `payout_probability` with the documented tie and overtime rates.
- [x] Equivalence classes and "similar, not equivalent" with the differing
      rules; shown in the Task 012 cross-venue view.
- [x] The cross-venue gap uses the payout probability, and only for
      spec-complete contracts.
- [x] Settlement monitoring (mismatch, late, equal split, dispute), alerts,
      per-venue history.
- [x] Plain-language summaries from the spec, unknowns shown.
- [x] `docs/architecture.md`, `docs/venues/polymarket-settlement.md`.
- [x] Lint, typecheck and tests clean.
- [x] Live check (2026-11-21, local scratch database): 260 followed
      contracts got a version-1 spec. All are incomplete, missing the
      venue-change, forfeit, score-correction and payout-per-contract
      rules; totals also miss overtime.
- [ ] **Owner:** confirm or leave unknown the five payout rules and the
      settlement deadline listed in `docs/venues/polymarket-settlement.md`.
      Until then no Polymarket contract is spec complete and no venue gap
      is computed.
