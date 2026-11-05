# Task 099 — D-139: record the owner's position on the Polymarket ledger

Owner, 2026-11-05, answering the question D-139 left open ("does an
internal, non-redistributed evaluation ledger that calls the documented
public Gamma / CLOB endpoints, not scraping, and stores `t24` / `t1`
quotes in Mantua's own database for benchmarking its forecaster fall
inside Polymarket's Terms of Use licence?"): **"yes"**.

## Task description

A documents-only task. Record the owner's answer as the position in
`docs/decisions/v2-open-decisions.md` § D-139 (permitted, with the six
conditions from § 5 of the reading), update the heading of D-139 to
match, and lift the DRAFT marking on
`docs/audits/2026-11-05-polymarket-terms-reading.md` so the reading
states that it was signed off and what the owner decided on the one
question the full text could not settle. No code, no data pulled, no
integration.

## Success criteria

- [x] D-139 carries an "Owner's position" paragraph that states the
      answer, the six conditions it is subject to, how the open Capital
      Market Client question was resolved (owner's own reading; no
      Polymarket answer, no counsel), and the effect on roadmap P1.2.
- [x] The reading's status line no longer says DRAFT and says who signed
      off and when; § 5 keeps the draft reasoning as written so the
      record shows what was open and how it was closed.
- [x] The reading still authorises nothing by itself; P1.2 remains a
      separate task with its own design decision.

## Failure conditions

- Any fetch of venue quote data into the repository or the database —
  none.
- Rewriting the draft reasoning to fit the answer — none; the draft
  position is kept verbatim and the sign-off is appended.
- Overstating the footing — none; the record says the owner resolved
  the open question on their own reading and that a written answer from
  Polymarket or counsel's opinion would be stronger.

## Out of scope

- The proof of concept (P1.2): endpoint choice, schema for the
  observation source, rate limits, the clean-stop mechanism. Its own
  task and decision.
- Sending the note to Polymarket or obtaining counsel's reading; the
  owner decides whether to.
- Any change to the Kalshi, PMXT, SG Tips or Probalytics positions.
