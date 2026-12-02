# Liquidity report — first run pending (Task 017, 2026-11-22)

No report is committed here yet, on purpose. The local databases hold no
stored order books or trades (the feed writes to production only, and only
since 2026-11-21), so a local run would report nothing but empty tables.

Run the read-only `liquidity-report` workflow on production (dispatch). It
uploads `liquidity-report.md` and `liquidity-report.json`:

- liquidity by time before kickoff and game type;
- the hour before against the hour after inactives, the final injury
  report and large trades;
- the reliability of displayed depth (fragile share, refill after trades);
- the slippage validation of Task 016's estimates, with any fix logged for
  Task 016;
- the week's liquidity slate.

Reliability needs at least 30 events before it counts as measured. Until
then depth counts at half and no contract is labelled deep.
