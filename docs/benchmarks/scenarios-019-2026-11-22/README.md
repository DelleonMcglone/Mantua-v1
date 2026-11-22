# Scenario report — first run (Task 019, 2026-11-22)

`scenario-report.md` and `scenario-report.json` come from
`npm run scenario:report -w @mantua/server` against the **local
database**. It is not production. Every scenario result is hypothetical.

**Result: nothing to run on locally.** The local database has no venue
tables, so there is no slate.

Run the read-only `scenario-report` workflow on production. Expect:

- a scenario table for each mapped contract on the week's slate;
- robustness "not applicable" for every contract, because the base case
  is the market consensus and its net EV is not positive;
- no slate P&L, because nothing is sized while the settings are in
  no-trades mode;
- the back-check with 0 cases, because no information model is wired.

None of that is evidence about how robust a real edge would be. It shows
the pipeline runs end to end under scenarios.
