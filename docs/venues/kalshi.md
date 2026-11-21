# Kalshi — NFL market data (Task 012 venue research)

Read 2026-11-21 from Kalshi's official docs (`docs.kalshi.com`), its legal
PDFs and live calls to the public endpoints that need no key. The
kalshi.com pages refuse scripted fetches (HTTP 429), so they were read in a
browser. Earlier reading: `docs/audits/2026-11-04-market-data-providers.md`,
decision D-139 (Kalshi rejected on its terms).

**Verdict for Task 012: not supported until Kalshi gives written
authorization.** Technically Kalshi is the best feed of the three. The
terms forbid exactly what Task 012 does: storing quotes, benchmarking with
them and showing them.

## NFL coverage

| Series         | Contracts                                                                       | Example                              |
| -------------- | ------------------------------------------------------------------------------- | ------------------------------------ |
| `KXNFLGAME`    | One binary market per team per game (YES = that team wins). No tie market seen. | `KXNFLGAME-26NOV30CARTB-TB`, `…-CAR` |
| `KXNFLSPREAD`  | One market per team per line, "wins by over N.5".                               | `…-PIT8` = PIT wins by over 7.5      |
| `KXNFLTOTAL`   | One market per line, "over N.5 points".                                         | `…-62` = over 61.5                   |
| about 300 more | Halves, quarters, team totals, `KXNFLOT` (overtime), `KXNFLTIE`, props, futures | —                                    |

Event tickers encode the US-Eastern date and the teams, away then home
(`KXNFLGAME-26NOV08TBCHI`). The existing parser
`server/src/lib/sports/kalshi.ts` (`parseEventTicker`) already reads them.

**Settlement wording** (live `rules_secondary` and the contract terms PDF
`assets.kalshi.com/contract_terms/FOOTBALLGAMEWIN.pdf`, last modified
2026-10-06):

- **Overtime counts.** All overtime periods are included in deciding the
  winner.
- **Tie.** The market resolves at $0.50 for each team. So a "team X
  wins" contract is not a plain binary: it pays half on a tie.
- **Postponement.** The market stays open if the game starts within 48 h;
  otherwise it resolves to a fair price.
- **Abandonment.** Before 55 minutes of play, the market settles at the
  last fair price; after 55, on what has happened so far.
- Spread and total markets carry only `rules_primary` ("wins by more than
  7.5 points"). Their PDFs (`FOOTBALLSPREAD.pdf`, `FOOTBALLTOTALS.pdf`)
  were not read.

## Public market-data API

**REST.** `https://external-api.kalshi.com/trade-api/v2` is now the
recommended host. `api.elections.kalshi.com/trade-api/v2`, which
`kalshi.ts` uses today, is "also supported" with no end date.

- **No key needed (tested 2026-11-21):**
  - `/series/{t}`, `/events`, `/markets`
  - `/markets/{t}/orderbook`, `/markets/trades`
  - `/series/{s}/markets/{t}/candlesticks`
  - `/historical/cutoff`, `/historical/markets`, `/historical/trades`,
    `/historical/markets/{t}/candlesticks`
- **`/markets` is cached** and can lag the exchange by several seconds.
- **Units:**
  - Prices are fixed-point dollar strings (`yes_bid_dollars` "0.5600",
    up to 4 decimals, 6 in some responses).
  - Quantities are `*_fp` strings with 2 decimals; contracts are
    fractional.
  - Response timestamps are ISO-8601 UTC. Query timestamps are Unix
    seconds; milliseconds return 400.
  - `taker_side` is deprecated for `taker_outcome_side` and
    `taker_book_side`. Source: `docs.kalshi.com/getting_started/fixed_point_migration`,
    updated 2026-11-05.

**WebSocket.** `wss://external-api-ws.kalshi.com/trade-api/ws/v2`.

- **The connection is authenticated even for public channels.** Every
  connection needs a key-signed handshake (RSA-PSS or Ed25519), which
  means a Kalshi member account and the Developer Agreement.
- **Message model:**
  - `orderbook_snapshot`, then `orderbook_delta` (price, signed size
    change, side).
  - `sid` identifies a subscription; `seq` is contiguous within it. On a
    gap, resync with `get_snapshot`.
  - Optional conflation of 0, 100 or 1000 ms.

## Order book depth

- The book is bids only on each side: `yes_dollars` and `no_dollars`,
  `[price, count]`, sorted ascending.
- A YES ask is implied as 1 − the best NO bid.
- `depth` takes 0 (all levels) or 1–100.
- No per-level order count. An unknown ticker returns 200 with empty
  arrays, so "empty" and "not found" must be told apart by a market read.

## Historical data

- Data is split into a live tier and a `/historical/*` tier. The cutoff
  (2026-11-21) was 2026-09-22 for trades and settled markets.
- `KXNFLGAME` history starts with markets opened 2025-05-20; no earlier NFL
  game series was found.
- **Candlesticks:**
  - Intervals of 1, 60 or 1440 minutes, at most 5,000 per request.
  - Each candle carries bid, ask and trade OHLC, volume and open
    interest.
  - Historical candles use un-suffixed field names (`close`, `volume`),
    unlike the live docs.
- No bulk archive.

## Rate limits

- Token buckets; most requests cost 10 tokens.
- The Basic tier gets 200 read tokens per second (about 20 reads/s,
  3 s of burst). Higher tiers are earned by trading volume.
- **Unauthenticated requests have separate, unpublished limits** charged
  to the caller's IP.
- A limit returns 429 with no `Retry-After` header.

## Terms for data access and storage

**Developer Agreement v1.1** (`kalshi.com/developer-agreement`; PDF last
modified 2023-11-09; binds on first use of the API). Unchanged since the
2026-11-04 reading.

- **§3, permitted use:** "expressly limited to facilitating a members own
  trading on the Exchange".
- **§3.1, storage:** "Collecting, caching, aggregating, or storing data or
  content accessed via the API" is barred except for one's own trading.
  Sharing with third parties needs prior written authorization.
- **§3.5:** use "for any other benchmarking or competitive purposes" is
  barred.
- **§3.7:** no sublicensing.
- **§4.1.1:** "You must be a Member of Kalshi's Exchange."

**Data Terms of Use** (PDF last modified 2024-09-11; undated).

- Personal, non-commercial use only.
- Prior written consent is needed for ML or AI training and for
  "archived or cached data sets".
- Barred without written authorization: distributing, "publicly
  displaying", compiling, text-and-data mining, and building indexes,
  products or valuation services from the data.

## Regional restrictions

- The Member Agreement (2026-10-01) lists 55 Restricted Jurisdictions
  (including the UK, Canada, Australia, France, India and Singapore) plus
  sanctioned territories.
- The restriction applies to _trading_ only, not to non-trading access.
- No official page lists US-state sports geofences. Third-party trackers
  name several states; unverified.
- Reading public data is not geo-restricted. The Developer Agreement still
  makes any API user a member bound by § 3.

## What Task 012 could and could not do here

- **Could, technically:** everything. Full depth, true sequence numbers,
  candles with bid and ask, open interest.
- **Cannot, on the terms:**
  - store snapshots or top-of-book changes, so no `as_of` and no history;
  - benchmark against the consensus;
  - show prices on any surface;
  - use the websocket without a member key.
- **Path to support:** Kalshi's written authorization covering storage,
  internal benchmarking and display (and, if ever wanted, ML). Until then
  Kalshi stays out of the Task 012 pipeline.

## Existing code

- `server/src/lib/sports/kalshi.ts` (Task 112, D-148) reads
  `KXNFLGAME` / `KXNFLSPREAD` / `KXNFLTOTAL` from `/markets`, holds them
  one minute in memory, and shows them in agent briefs.
- Its ticker parser and team-abbreviation logic would carry over to an
  adapter.
- The terms above bear on that existing display too. See the open
  question in `docs/venues/README.md`.
