# Task 096 — External market-data providers: evaluation (roadmap P1.1, P1.3)

Owner, 2026-11-04: "complete permission … to complete the task list."
Roadmap P1.1 (Kalshi, Polymarket, PMXT) and P1.3 (SG Tips, Probalytics):
produce an adopt / adapt / reject recommendation with licensing, cost and
failure modes before any integration; P1.2 is conditional on it.

## Task description

A read-only evaluation, `docs/audits/2026-11-04-market-data-providers.md`:
one matrix row per source (NFL coverage and identifiers, read access and
limits, quote fields, point-in-time history, storing / benchmarking
terms, cost, verdict), the findings that change sequencing, a
recommendation, and a "could not verify" list. No code, no data pulled,
no integration.

## Success criteria

- [x] Each of the five sources has a verdict with the evidence behind it
      and the terms language quoted where it was read in full.
- [x] The licensing question is answered where it could be (Kalshi: in
      writing, blocking) and marked unverified where it could not
      (Polymarket excerpts, Probalytics none).
- [x] P1.2's precondition is stated: no venue data enters the observation
      ledger until the owner records a reading of the venue's terms.
- [x] A minimal proof-of-concept shape is described without being built.

## Failure conditions

- Any fetch of venue quote data into the repository or the database —
  none.
- A recommendation that ignores the terms — none; Kalshi is rejected on
  terms despite the best technical fit.

## Out of scope, recorded

- Reading the full Polymarket Terms of Use and the Probalytics terms:
  both hosts were unreachable from the research environment; the owner
  (or counsel) reads them and records the position in D-139.
- The proof of concept itself (P1.2), which waits on that position.
