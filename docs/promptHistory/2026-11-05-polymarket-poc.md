# 2026-11-05 — Polymarket evaluation ledger, proof of concept (Task 100, roadmap P1.2)

## Original prompt

Owner: "start the P1.2 Polymarket proof of concept", minutes after
answering "yes" to D-139's question (Task 099): an internal,
non-redistributed evaluation ledger that calls the documented public
Gamma / CLOB endpoints, not scraping, and stores `t24` / `t1` quotes in
Mantua's own database for benchmarking its forecaster falls inside
Polymarket's Terms of Use licence.

## Refined prompt

Build the one-venue, read-only proof of concept D-139 describes, as code
that can merge and run behind a flag that is off by default:

- When `POLYMARKET_OBSERVATIONS_ENABLED=1`, the live tick reads the
  Polymarket game-winner quote for each scheduled NFL game at the first
  tick inside 24 h and the first inside 1 h of kickoff, through the
  documented Gamma endpoint only, with a named User-Agent and no key.
- Store the venue's home and away prices, the venue's event and market
  identifiers, the checkpoint label, hours to kickoff, the Terms'
  effective date and the raw fields, append-only, in a table nothing
  public reads.
- Never a price on any public surface, never an order, never a wallet.
- Each of D-139's six conditions is met by construction and the task
  document says how.
- Tests first (pure planner, slug and team-code mapping, quote parsing,
  client behaviour, failure containment); then typecheck, lint, the full
  server suite.
- Record the design decision (table choice, flag, checkpoint semantics,
  stop and quarantine) as D-140, and leave enabling the flag in
  production to the owner.

## Why the refinement is better

"Start the proof of concept" could mean a spike, a script, or a
production path. D-139 already fixed the shape (one venue, read-only,
`t24` / `t1`, flagged, never executable), so the refinement turns its six
conditions into acceptance criteria and names the one design choice the
decision left open: where the rows live. D-139 said `market_observations`
under its own source; reading the three existing readers of that table
showed none filters by source, so a venue row there would be served as a
sportsbook closing line on `/api/calibration`. The refinement makes the
separate table explicit (D-140) and asks for the deviation to be recorded
rather than silently made.

## Success criteria agreed

All six D-139 conditions met by construction; tests cover every pure
decision; the flag is off by default and is the clean stop; the owner's
first live run is a checklist item, not an assumption.

## Failure criteria agreed

Any venue price reachable from a route; any write to the sportsbook or
forecast ledgers; any invented price on an unexpected venue shape; any
request without the named agent.
