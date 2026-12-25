# Task 026 — Drawdown analysis, risk limits and portfolio reporting (P1, Stage 2)

Owner brief, 2026-11-23. Branch `026-drawdown-risk-reporting`.

## Description

This task measures drawdowns, past and forward-looking, and brings every
limit into one versioned risk policy (`docs/risk/policy.json`), adding
loss limits, drawdown responses and a capital floor. The policy is
applied to Task 018's sizes and Task 020's calls. Daily, weekly and
season portfolio reports are produced from it.

Read-only for trading. The policy gates Mantua's recommendations (sizes
and calls); it places, cancels or closes no order. The Stage 3 execution
layer will enforce limits again, independently.

## Success criteria

- Historical drawdowns are measured correctly and attributed, with an
  underwater chart.
- Forward drawdown risk is estimated, including the "no edge" case and
  the Kelly-fraction comparison.
- One versioned risk policy holds every limit, and Tasks 018 and 024 read
  from it with no duplicate copies.
- Drawdown and loss responses change Task 018 sizes and Task 020 calls,
  with reasons, and never force trades.
- Policy changes follow the tighten/loosen rules and are logged.
- Daily, weekly and season reports run, sourced, separate for paper and
  live, and refuse "final" on a failed tie-out or reconciliation.

## Failure conditions

- Limits defined in more than one place after this task.
- The agent changing the risk policy, or loosening a limit without the
  owner's confirmation and the delay.
- Forcing exits or trades on a breach.
- Drawdowns distorted by deposits or withdrawals.
- Reports marked final with a failed tie-out or reconciliation.
- Mixing paper and live.

## The migration

The limits in `docs/sizing/risk-settings.json` (Task 018) and
`docs/exposure/settings.json` (Task 024) moved to the policy unchanged,
as its version 1 (effective 2026-11-22). Both files now hold no limit,
and their readers refuse to load one that does. Version 2 (effective
2026-11-23) adds the Task 026 limits and only tightens, so it took effect
at once. Task 018's and Task 024's existing tests pass unchanged.

| Added in version 2                                 | Value                                                                                                       |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Loss limits                                        | 3% a day, 6% an NFL week, 15% a season, of the equity at the period's start (see the 2026-12-24 correction) |
| Drawdown at 10%                                    | Kelly fraction × 0.5                                                                                        |
| Drawdown at 20%                                    | Every new Actionable or Wait call becomes Investigate                                                       |
| Drawdown at 30%                                    | No new Actionable calls, no new positions sized                                                             |
| Capital floor                                      | Not set: the owner's to choose                                                                              |
| Factor, signal, venue and settlement-source limits | Not set                                                                                                     |

## Edge cases

- **A drawdown across seasons** is one episode: the curve is continuous.
- **A very small account:** one loss can be a large share, and is
  reported as such.
- **Limits tightened while positions exceed them:** shown as breached
  and alerted with the positions. Nothing is forced.
- **Stale marks during a drawdown:** the day is flagged stale on the
  underwater series, and its report is not final.
- **A capital floor reached mid-week:** new Actionable calls stop from
  the next status, whatever the day.
- **Deposits during a drawdown:** neither end it nor hide it (the
  time-weighted index).
- **Less money during a drawdown** (a withdrawal, a smaller paper reset): a
  gain recovers the dollars won, not its larger percentage of what is left
  (owner's decision, 2026-12-24).
- **No trades in a period:** no drawdown, and the forward simulation says
  there is nothing to simulate when there is no equity.

## Correction (2026-11-23): one Kelly and one settlement rule

The Stage 2 gate (Task 029, finding F3-1) found that the forward
simulation (`server/src/lib/risk/forward.ts`) wrote the Kelly formula and
the settlement payoff inline, a second copy of Task 018's
`sizing/kelly.ts:kellyStake` and `sizing/backtest.ts:settlePnl`. It now
calls `kellyStake` for the full Kelly stake and
`sizing/backtest.ts:settlePerContract` for what each contract makes.
`settlePerContract` is the per-contract rule that `settlePnl` already
applied, now exported unrounded; `settlePnl` wraps it and rounds to the
cent as before. The simulation keeps the unrounded value, as it did
before, because rounding every simulated trade to the cent would have
changed its figures.

Nothing the simulation reports changed. `forward-pin.test.ts` pins two
seeded tables (15 rows, recorded from the code before the fix) and
passes on the code before and after the fix. A 40-seed sweep, six rows
each, also gave byte-identical output. `forward-shared.test.ts` checks
that `forward.ts` contains no Kelly or payoff arithmetic of its own.

## Correction (2026-12-24): loss limits for accounts opened during the period

The loss limits are a share of the equity at the period's start. When every
account was opened during the period that equity is zero, and the limit read
0 dollars and "ok" whatever was lost. So an account opened today had no
daily limit, one opened mid-week no weekly limit that week, and one opened
after 1 March no season limit until the next season.

- **With no money at the period's start,** the limits are now a share of the
  money put in before the first trade or other P&L of the period
  (`server/src/lib/risk/loss-base.ts`). Accounts opened together before any
  trade all count. An account reset before any trade counts once, at its new
  size.
- **Money added after that does not count** until the next period: a new
  account, a deposit or a reset after a loss never makes the loss a smaller
  share. This can be strict: after a 100 dollar account has made one trade, a
  10,000 account opened beside it shares a season limit of 15 dollars until
  1 March. Open the accounts for a season before trading in any of them.
- **With money at the period's start** nothing changed: the limits are a
  share of it, and money added during the period does not count.
- **A loss measured on no money at all** reads as breached, not ok.
- **Taking money out after the first trade does not lower the limits** until the
  next period either: they stay a share of the money the period opened with.
- **Positions with no buyers or not yet paid** were a separate gap: see the next
  correction.
- **What to expect.** A limit that was silently off can now read as breached,
  which stops new Actionable calls and new paper buys until the period ends
  or the loss is won back. A replay opens its account at the replay's start, so
  its buys are now held to the loss limits too.
  The policy file is unchanged, and nothing recorded was changed: status
  snapshots already stored keep what they said.

## Correction (2026-12-24): loss limits and positions with no buyers or not yet paid

Finding SF-017. Task 023's P&L carries a position at its cost once its market has
closed or it has no buyers left. The loss on it left the loss limits until it was
paid, and a breached limit could read ok.

The founder decided on 2026-12-24 how the loss limits read the policy's "realized +
unrealized loss" (`server/src/lib/risk/recognized.ts`):

- **A gain offsets a loss only when somebody can take it.** An unrealized gain with
  no price offered now (no buyers, a stale book, a closed market) and no stored
  payout offsets nothing, and is no capital when the next period starts.
- **Each loss is recognized once,** on the day (in the week, in the season) it was
  learned: when the market showed it, when the final score was stored, or when the
  payout was stored, whichever came first. It stays in the capital the next
  period's limits are a share of, and in the drawdown.
- **What comes later recognizes only what is left.** A settlement, payout, refund or
  correction counts the difference from what had been recognized. A payout counts
  from the moment it is stored, though the engine books it later.
- **Buyers leaving is not a loss, and buyers coming back is not a gain.** A gain
  counted on an earlier day is kept until the market or a payout shows less. One the
  market showed before a period began, but that nobody would buy when that period
  began, adds nothing when the price returns: only a rise since then does. The rest
  counts once, when the position is sold or its payout is stored.

A period starts from the figure the one before it ended on, so a position's days,
weeks and seasons each add up to its final result. The time a score was learned comes
from the game revisions (`event_revisions`). When a game has none, a loss known only
from its score counts when the payout is stored. A period does not hold its first
millisecond, for any event of the ledger (`pnl/periods.ts`).

Not changed: the limits' percentages, the periods, the recovery rules, the drawdown,
the policy file and stored records. P&L, equity, the tie-out and every report still
carry the position at its cost.

## What is not built

- **The recovery rule in the forward simulation.** It starts from today's
  drawdown and treats every later gain as a percentage of the account. After a
  reset to a smaller account during a drawdown it shows the drawdown ending
  sooner than the risk status will.

- **Drawdown response for open positions.** A response gates new sizes
  and calls only; nothing reduces a position already held. That is the
  brief's rule.
- **The forward simulation's future positions settle within their
  week.** Each simulated trade resolves in the week it is opened.
- **Recording in production** (live account reads, risk status
  snapshots, the alerts that compare them) is off until the owner sets
  the repo variable `RISK_RECORDING` to `1`.

## Checklist

- [x] Historical drawdowns in % and dollars, episodes with peak, low,
      recovery, length and time to recover; underwater series and chart.
- [x] What drove each drawdown: Task 025's parts and groups, summing to
      the loss.
- [x] Forward drawdown risk, seeded, with the base, no-edge and high-cost
      cases and the Kelly-fraction comparison.
- [x] One versioned risk policy; Tasks 018 and 024 migrated to it.
- [x] Tighten/loosen rules with the owner's confirmation and the delay;
      no code writes the policy.
- [x] `risk_status`, the responses in Task 018 and Task 020, and alerts.
- [x] Daily, weekly and season reports with CSV exports, refusing final
      on a failed tie-out or reconciliation.
- [x] `docs/architecture.md`; lint, typecheck and tests clean.

## Correction (2026-11-23): open positions in the forward simulation

The Stage 2 gate (Task 029, finding F4-2) found that the forward drawdown
simulation took each open position's probability of paying from the raw
consensus P(home) for its team. Each open position is now given the
expected return of its own contract: Task 013's `payout_probability` at
the consensus, a void refunding the price (`forward-positions.ts`). With
no spec or no consensus it is the price paid (zero edge), as before when
there was no consensus. The simulation itself (`forward.ts`) is unchanged.
