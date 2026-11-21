# Polymarket US (QCX LLC) — NFL market data (Task 012 venue research)

Read 2026-11-21 from `docs.polymarket.us` and live unauthenticated calls.
Polymarket US is operated by QCX LLC d/b/a Polymarket US, a CFTC-regulated
Designated Contract Market, under terms separate from the international
platform's. The 2026-11-05 reading did not cover it.

**Verdict for Task 012: deferred until the owner reads its Terms.** The
data looks usable; the licence is unread.

## NFL coverage

- `/v2/leagues/nfl/events` listed 29 games on 2026-11-21.
- One game (`nfl-mia-buf-2026-11-22`) carried 643 markets: winner,
  spreads, totals, halves, quarters and player props.
- **Resolution wording:**
  - a tie settles at $0.50;
  - a game rescheduled more than two days out settles at the "last fair
    market price".
- Neither the tie rule nor the reschedule rule is a plain "team X wins",
  so both are flags in the mapping.

## Public market-data API

**REST** `https://gateway.polymarket.us`, no key: markets, events,
series, sports, `/v1/markets/{slug}/book`, `/v1/markets/{slug}/bbo`,
`/v1/price-history`.

**WebSocket** `wss://api.polymarket.us/v1/ws/markets` **needs an API key
issued after KYC**. Using it would mean opening a member account, which
is outside this task's public-data-only rule. REST polling is the only
option without one.

## Order book depth

`/book` and `/bbo` exist. The depth returned was not measured in this
reading.

## Historical data

`/v1/price-history` offers intervals from 1 H to ALL, plus LIVE. Custom
ranges are capped at about 24 h per request. No historical book.

## Rate limits

- The public API allows 20 requests per second per IP.
- The general Retail API allows 25 requests per second.

## Terms for data access and storage

**Not read.** `polymarket.us/tos` renders with JavaScript, so scripted
fetches got only the page title. Whether it allows storing, benchmarking
or showing data is unknown. Until the owner, or a browser reading, records
what the terms say, nothing from this venue is stored.

## Regional restrictions

- A US DCM, available to US persons subject to its own eligibility rules.
- Its state-level rules were not read.

## Why deferred, not rejected

- It is the US-regulated venue, so on regional grounds it is the more
  natural fit for a US entity than the international platform.
- Its public REST surface covers everything Task 012 needs except a
  public stream.
- Two things are missing:
  1. a terms reading equivalent to the 2026-11-05 one;
  2. a decision on whether REST polling (no stream) is acceptable for
     live data.

  With both, an adapter is small: same model, a polling transport,
  slug-based mapping.
