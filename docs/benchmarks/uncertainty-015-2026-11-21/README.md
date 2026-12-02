# Uncertainty checks — first run (Task 015, 2026-11-21)

`uncertainty-checks.json` and `uncertainty-checks.md` come from
`npm run uncertainty:checks -w @mantua/server` against the **local
database**: the 2025 season's consensus and per-book probabilities
(training). It is not production.

## What it shows (2025, training, 285 games at each decision time)

- **The consensus's own interval is narrow.** Its spread is the books'
  disagreement plus staleness. The line moves much more than that before
  kickoff (RMS 0.10 log-odds from kickoff − 24 h, 0.047 from − 90 min).
  So the expected coverage of the close allows for that measured drift,
  as well as for the close's own noise.
- **Against that allowance, observed coverage is above expected at every
  level and at both times.** For example, 95% at kickoff − 90 min:
  observed 0.737 [0.683, 0.785], expected 0.721.
  - The move to the close is heavy-tailed: median |move| ÷ RMS move is
    0.44 and 0.43, against 0.674 for a normal move.
  - So the Gaussian expectation understates coverage in the middle.
  - This is not evidence that the intervals are too wide.
- **Width scale factor: 1.58, not applied.**
  - Fitted by maximum likelihood on 2025 only.
  - The factor depends on the criterion. Matching coverage instead is
    degenerate and pushes it toward 0; leaving out the drift allowance
    gives 8.09.
  - It stays at 1 until a test season confirms a factor.
- **Width vs error: no evidence that wider intervals have larger errors.**
  Widest minus narrowest third of the standardized error:
  - kickoff − 24 h: −0.21 [−0.42, 0.03];
  - kickoff − 90 min: 0.01 [−0.23, 0.26].
    Book disagreement does not mark the games the consensus gets wrong.

## Not measured here

- **Test season (2026).** The local database has no scored 2026 game with
  a stored consensus. Run the read-only `uncertainty-checks` workflow
  (dispatch, train 2025, test 2026) for the test split on production.
- **EV coverage and label changes.** The local database has no venue or
  settlement tables. On production:
  - EV coverage needs settled contracts with stored books, and there are
    none yet (Task 014);
  - the label-change report uses the week's slate. The consensus is
    labelled `no approved signal` either way; the report shows how each
    EV interval's verdict moves.

The vault (2006–2009) is never read: the script refuses seasons up to 2009.
