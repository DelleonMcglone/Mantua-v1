# Task 024 — Capital allocation, exposure and correlated position monitoring (P1, Stage 2)

Owner brief, 2026-11-22. Branch `024-exposure-correlation`.

## Description

Task 018 sizes positions within the owner's limits but treats different
games as independent, and so did Task 019's slate scenarios. Positions in
different games can still lose together when they rest on the same team,
the same model factor or the same signal version.

This task shows where capital is allocated, measures exposure from
several angles, estimates how positions are correlated, uses that in
portfolio risk, and checks a proposed trade against all of it before
sizing and trade quality accept it.

Read-only: it reports and checks. It places no order and rebalances
nothing.

## Success criteria

- Allocation and every exposure measure work for paper and live, against
  all limits.
- The correlation model is estimated out of sample with shrinkage and
  CIs, and versioned.
- Portfolio risk is reported with and without correlation, and Task
  019's simulation uses the correlated model.
- `check_exposure` works, and Tasks 018 and 020 use it, with their
  changed results recorded.
- Monitoring and alerts work, and the daily report and pre-kickoff
  snapshot run.
- No orders or rebalancing anywhere.

## Failure conditions

- Treating positions as independent after this task without showing the
  comparison.
- Estimating correlation on vault data, or without shrinkage or CIs.
- A pre-trade check that misses a breach.
- Mixing paper and live.
- Placing orders or rebalancing.

## What the first fit found

Version 1 of the correlation model was fitted on 2026-11-22 from the 284
finished 2025 games that have a stored market consensus before kickoff.
The error measured is the market consensus's own, because that is the
probability in production (D-163).

| Pairs of games            | Pairs  | Raw correlation | 95% interval    | Shrinkage chosen | In use |
| ------------------------- | ------ | --------------- | --------------- | ---------------- | ------ |
| Same team, one season     | 4,723  | 0.026           | −0.005 to 0.059 | 0                | 0      |
| Same week, no shared team | 1,935  | 0.010           | −0.033 to 0.061 | 0                | 0      |
| Other games               | 33,528 | −0.002          | −0.010 to 0.004 | 0                | 0      |

No correlation is measurable in the market's errors, and walk-forward
validation shrank all three estimates to zero. So under version 1 the
correlated simulation gives the same figures as the independent one.
That is a finding about the market's errors over one season. It says
nothing yet about a model's errors, because no model is in production.

## Results of Tasks 018 and 020 after the integration

- **Task 018:** all 46 existing tests pass unchanged. The exposure check
  is an optional argument of `sizeOne`; without it, sizing is as before.
  New behaviour, with the check: a size that fails is scaled down to the
  largest that passes and reports "limited by correlated exposure".
- **Task 020:** all 27 existing tests pass unchanged. New behaviour, when
  a check was run: the portfolio-fit item fails if the trade would breach
  a limit or the weekly risk budget, and a failing fit makes the call
  Investigate, never Actionable. It warns past 80% of a limit.
- **Task 019:** all existing tests pass. `slatePnl` keeps the independent
  figures and adds the correlated ones beside them when a model is given;
  its flag now says which version each is.

## Follow-up: the check in production paths (2026-11-23)

The first delivery passed the check only as an optional argument, and no
production reader used it. It now runs wherever Mantua sizes or assesses
a trade, from the same portfolio state sizing reads:

- `sizePosition` and `sizeSlateAt` (Task 018) take it, and the sizing and
  scenario reports pass it for the week's slate.
- The Task 019 scenario engine sizes every scenario with it, so Task
  020's assessment reads a size that already fits.
- `assessTrade` (Task 020) runs it at the recommended size and records it
  in the facts, so the portfolio-fit item reads it in production.

A held position's tie is counted as paying nothing and its void as
refunding the price, the cautious reading where its spec is not at hand.

## Edge cases

- **Both teams of one game.** The game's P&L per outcome nets them; its
  exposure is the worst outcome.
- **Several positions on one team in a week.** They add up under the
  per-team limit and in exposure by team.
- **No Task 009 factors** (a position opened outside Mantua, or any
  position today): exposure by factor shows "unattributed", which never
  alerts as a factor.
- **Very few positions.** One game is one bet: HHI 1, one effective bet.
- **A correlation estimate that flips sign between refits** is listed in
  every result that uses the new version.
- **Limits changed while positions are open.** The breach is shown and
  alerted with the positions involved. Nothing is forced.
- **Stale marks.** The position counts at its last good exit value, or
  at cost when there is none, and is listed as stale.

## What is not built

- **Exposure by factor from real attributions.** Task 009's factor
  attributions are not stored with a trade, so every position is
  unattributed. The measure, its threshold and its alert are built and
  tested on constructed positions.
- **Correlation from a shared factor.** History does not record which
  factor drove each game's edge, so it cannot be estimated. The
  same-week estimate stands in for "the same signal version priced both".
- **More than one season.** Only 2025 has stored consensus history
  locally. Earlier seasons arrive one a month (Task 001); each refit uses
  what is stored.
- **Automatic refits.** `correlation:fit` is run by hand after each NFL
  week and a changed fit is committed as a new version.
- **Recalculation on every change of a mark.** Exposure is recalculated
  each time it is asked for and on the daily schedule; nothing pushes it.
- **Snapshots in production** are off until the owner sets the repo
  variable `EXPOSURE_RECORDING` to `1`.

## Checklist

- [x] Capital allocation by ten keys, against every Task 018 limit.
- [x] Exposure by game outcome, team, factor, signal, venue and
      settlement source; concentration and effective number of bets.
- [x] Versioned correlation model with walk-forward shrinkage, CIs and
      small-sample flags; never the vault.
- [x] Correlated portfolio risk in Task 019's simulation, with the
      independent version beside it.
- [x] `check_exposure`, used by Tasks 018 and 020; their results
      recorded.
- [x] Alerts, the daily report and the pre-kickoff snapshot.
- [x] `get_exposure` and `get_portfolio_risk`.
- [x] `docs/architecture.md`; lint, typecheck and tests clean.

## Correction (2026-11-23): portfolio risk by each contract's payout probability

The Stage 2 gate (Task 029, finding F4-1) found that `get_exposure`,
`get_portfolio_risk` and `check_exposure` simulated held positions with
the raw consensus P(home), not Task 013's `payout_probability`.

The risk context now carries each held contract's payout rule (its spec
in force and its game's season type), read with the positions and, for
the check, for every contract mapped to the games being sized. The
simulation (Task 019's, corrected the same day) values each position by
its contract's payout probability. A NO side held as the other outcome
token takes its game's rule for its team. A position with no spec, or on
a game with no consensus, is valued at its price, and its game is listed
in `impliedFromPrice`. The weekly risk budget is still unset in policy v2,
so the check gated nothing before or after; the reported bad-week figures
change.

## Correction (2026-12-25): one contract in several accounts is one position

The "maximum per position" limit had a row for each account's position, so
two paper accounts with 150 dollars each in one contract showed no breach of a
200 dollar limit in the exposure report, the risk status or their alerts. The
order check already counted the whole. `limitUsage` now gives a contract one
row (per venue) with what all accounts hold, and the check uses it too. Stored
reports and snapshots are not changed.

The preview blocks on any risk status breach (Task 028), so a contract that is
over the limit only across accounts now also blocks new paper previews, on
every contract, as the same breach in one account always did.
