# Task 021 — hand review of 20 theses (2026-11-22)

## What was reviewed

Twenty theses, read in full against their structured rows: 12 Actionable,
3 Wait, 5 Investigate. They are in `samples.md` beside this file.

**These are constructed inputs, not real opportunities.** No signal is
approved (D-163), so every production call is Pass and production has no
thesis to review. The inputs are Task 020's test fixture with a few
fields changed (`server/src/lib/thesis/samples.ts`), assessed by the real
call rules and written by the real generator. The review therefore covers
the writing and the mapping. It says nothing about whether real theses
will be right.

Reviewer: Claude (the session that built the task). The owner has not
reviewed them.

Each thesis was checked for three things:

- **Accuracy:** does each sentence say what its fields hold?
- **Clarity:** can it be read once and understood?
- **Balance:** is the market's case real, and at least as long as
  Mantua's?

## Findings and fixes

| #   | Kind     | Samples    | Finding                                                                                                                                               | Fix                                                                                                          |
| --- | -------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 1   | Accuracy | A8         | The NO-side sample was labelled with the other team ("Dolphins NO"), which reads as a position against the Dolphins.                                  | A sample error. The headline always uses the contract's own outcome label with the side ("Bills NO").        |
| 2   | Accuracy | A9         | With no factor breakdown, evidence said "this disagreement type has no record" although no type was recorded.                                         | It now says no disagreement type is recorded, so there is no record and the evidence is thin.                |
| 3   | Clarity  | I5         | "A person first checks a likely scenario flips it: a likely scenario flips it: …" repeated a phrase. The repeat came from Task 020's "to check" text. | Task 020 now writes "the trade's robustness (…)".                                                            |
| 4   | Clarity  | I1, I2, I3 | "…checks why Mantua and the market disagree: information timing: the market moved…" had two colons in a row.                                          | Task 020's "to check" items now put the detail in brackets.                                                  |
| 5   | Clarity  | W1, W2, W3 | "Waiting for: liquidity is usually deeper…" and a doubled bracket around the time.                                                                    | "It waits until {time}: {trigger}."                                                                          |
| 6   | Clarity  | All        | "Robustness is robust."                                                                                                                               | "Scenario robustness is rated robust."                                                                       |
| 7   | Clarity  | A10        | "If the market is right could not be tested" is not a sentence.                                                                                       | "The scenario market-is-right could not be tested (reason)."                                                 |
| 8   | Clarity  | All        | Three or more factors were joined with "and … and"; a second clause began with a capital letter mid-sentence.                                         | Lists are joined with commas and a final "and"; the prose names two factors and the table keeps all of them. |
| 9   | Clarity  | All        | Intervals were shown in brackets with no word saying what they were.                                                                                  | "(interval 52.0% to 60.0%)".                                                                                 |
| 10  | Length   | All        | The first drafts ran 335 to 432 words against a target of about 150 to 250.                                                                           | Sentences merged and shortened; the monitoring checklist is a list, not prose. Now 220 to 264 words.         |

## After the fixes

- **Accuracy:** no sentence states something its rows do not hold. The
  automated check agrees: every number and time in every sentence is a
  rendering of a mapped field.
- **Balance:** the market's case runs 45 to 80 words and Mantua's 8 to 24
  in all 20. It always includes the market's price, the "market is right"
  and most-bearish-model results (or why they were not run), the factors
  as the market weighs them, and the price move that removes the edge.
- **Banned language:** none found, by reading and by the filter.

## Not fixed

- **Length.** 12 of 20 are at or under 250 words; 8 run 252 to 264. The
  longest are waits, which quote Task 020's two conditions in full.
- **Factor contributions are in log-odds, not points.** Task 009 reports
  each factor's contribution in log-odds and only the total gap in
  points. Converting each factor to points would be a new computation.
- **Scenario and factor names are identifiers** ("contract-void",
  "price-plus-3c"). They are quoted as stored so that each maps to its
  field.
- **The Kelly limit text is long** ("sized by fractional Kelly (0.25 of
  Kelly at the 25th-percentile probability)"). It is Task 018's own
  wording.
