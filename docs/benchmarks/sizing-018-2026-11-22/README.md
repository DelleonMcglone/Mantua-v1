# Sizing report — first run (Task 018, 2026-11-22)

`sizing-report.md` and `sizing-report.json` come from
`npm run sizing:report -w @mantua/server` against the **local database**.
It is not production. Every backtest figure is a simulation.

**Result: no rule placed a bet, so the default is no trades.**

- No model is approved (D-163). Every EV is labelled "no approved signal",
  and only a "positive" label is sized.
- There are also no settled contracts with stored books yet, so there was
  nothing to simulate on.
- This is not evidence about which Kelly fraction is best. The comparison
  needs an approved signal and settled contracts.

The local database has no venue tables, so the week's slate is not sized
here. Run the read-only `sizing-report` workflow on production for the
slate; it will list every contract as left out, with the reason.
