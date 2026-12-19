# nflseedR reference standings (EXP-038)

Offline research only. Nothing in `server/` or `client/` imports or runs this,
and it is outside the npm workspaces. R runs only in the manual
`nflseedr-reference` GitHub Actions workflow; there is no R in production.

- `reference.R` computes final regular-season standings, division ranks and
  conference seeds for the seasons given, with nflseedR's implementation of the
  NFL tie-breaking procedures, and writes them as CSV.
- Input: nflverse schedules through `nflreadr::load_schedules()` (registry
  source `nflverse`: stored and used for research; commercial status
  unverified, OD-1). Output is for internal test fixtures, not for display.
- nflseedR is MIT licensed (© 2021 Lee Sharpe, Sebastian Carl). No nflseedR code
  is copied into this repository.

See `docs/experiments/exp-038-nflseedr-registration.md`.
