# Polymarket (international) — fees and other costs

Task 016. The machine-readable schedule is
[`fee-schedules/polymarket.json`](fee-schedules/polymarket.json); this page
explains it. Every number below is cited there with its source and the
time it was read (2026-11-22). Nothing is taken from memory.

## Trading fees

- **Formula:** `fee = C × feeRate × p × (1 − p)`, in USDC, where C is the
  shares traded and p the share price
  ([fees page](https://docs.polymarket.com/trading/fees)).
- **Who pays:** takers only. Makers are never charged.
- **Sports rate (NFL included):** 0.05. At 100 shares that is $1.25 at
  50¢ and $0.45 at 10¢ or 90¢.
- **Rounding:** to 5 decimal places; the smallest fee charged is 0.00001
  USDC, and anything smaller is zero.
- **Per market:** each market publishes `feeType`, `feesEnabled` and
  `feeSchedule { rate, exponent, takerOnly, rebateRate }`
  ([market details](https://docs.polymarket.com/market-data/market-details)).
  NFL markets publish `sports_fees_v3` with rate 0.05 and exponent 1.

## Versions

| Version | In force from        | What changed                                                               | Source                                                           |
| ------- | -------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 1       | 2026-07-10 00:00 UTC | Sports taker rate 0.03 → 0.05; sports maker rebate 25% → 15%               | [changelog](https://docs.polymarket.com/changelog), Jul 10, 2026 |
| 2       | 2026-11-20 23:59 UTC | Sports rate unchanged at 0.05; maker rebates become account tiers of 0–15% | [changelog](https://docs.polymarket.com/changelog), Nov 20, 2026 |

Before 2026-07-10 no version is recorded: the changelog gives the earlier
sports rate (0.03) but not the date it started, so an as_of before then
gets no cost estimate.

## Other costs

- **Settlement or redemption fee:** none is stated on the fee pages.
- **Network (gas) fees:** the venue's relayer pays for deposit wallets,
  the default for accounts created on or after 2026-05-04
  ([wallets page](https://docs.polymarket.com/trading/gasless)). An
  externally owned account pays POL gas itself; that case is not
  estimated.
- **Deposit and withdrawal:** no Polymarket fee. Intermediaries such as
  Coinbase or MoonPay may charge their own. This is a per-account cost:
  shown, never spread over trades.
- **Maker rebates:** 0% below $200,000 of 30-day maker volume
  ([maker rebates](https://docs.polymarket.com/programs/maker-rebates)).
  Mantua has no trading account (D-164), so none is assumed.

## Assumptions, where the pages are silent

- Sells use the same formula as buys.
- Rounding is half away from zero, per fill.
- A fee is not refunded when a market voids or resolves 50-50.
- The formula is used for exponent 1 only. How another exponent would
  enter it is not documented, so any other value is refused.

## Not consistent across the venue's own pages

The Help Center article (dated 2026-07-10) lists category rates that
differ from the current fee page for several non-sports categories. Sports
is 0.05 on both. The fee page and the Nov 20 changelog entry are the later
sources and are the ones used.

## Changes

The live feed re-reads the published fee parameters of every followed
market at each discovery. A difference from the version in force creates
a new version from that moment, with the diff, and raises the
`fee-schedule-changed` alert until it is acknowledged.
