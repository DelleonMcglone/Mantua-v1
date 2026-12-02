# Polymarket (international CLOB) — NFL market data (Task 012 venue research)

Read 2026-11-21 (about 19:15 UTC) from `docs.polymarket.com`, `polymarket.com/tos`
and live unauthenticated calls to the documented public endpoints. The
earlier terms reading is `docs/audits/2026-11-05-polymarket-terms-reading.md`;
the owner's position is D-139 (permitted for an internal evaluation ledger,
six conditions), the table design D-140, the benchmark D-141.

**Verdict for Task 012: recommended as the first venue**, under D-139's
conditions, with D-139 explicitly extended by the owner to continuous book
storage (see "Terms" below).

## NFL coverage

- Gamma `/sports` lists NFL as sport id 10, series 12185 (`nfl-2026`),
  tag 450.
- One event per game, slug `nfl-{away}-{home}-{YYYY-MM-DD}` with the
  **UTC** date of kickoff (`nfl-mia-buf-2026-11-22`); the builder already
  exists (`polymarket-match.ts`, corrected 2026-11-07 for UTC dates).
- Each event carries `gameId`, `startTime` and about 300 markets:
  - one `moneyline` market;
  - about 34 `spreads` and 21 `totals` markets;
  - halves, quarters, team totals, exact margin.
  - Player props and first-touchdown scorer are separate events
    (`…-player-props`, `…-first-td-scorer`).
- Every market has two outcome tokens (`clobTokenIds`; Protocol V2
  markets use `positionIds`). Outcomes are team names or Over / Under, so
  a "YES" is whichever token the mapping names.
- **Tick size varies by market:** 0.01 on the moneyline seen, 0.001 on a
  spread, 0.01 on totals. Minimum order size 5. A tick change arrives as
  a `tick_size_change` message.

**Resolution wording** (live moneyline, Dolphins vs. Bills;
`resolutionSource` nfl.com/scores):

- **Overtime is included** if played.
- **Tie** resolves 50-50.
- **Postponement or cancellation.** If the game is cancelled, has not
  started by Tuesday 11:59 PM ET, or is abandoned with no result, the
  market resolves 50-50.
- The spreads text repeats the overtime line. **The totals text read had
  no overtime sentence.** Under the mapping rules that is unclear wording
  and goes to the review queue, never auto-mapped.

So even the moneyline is not a plain "team X wins": a tie or a
postponement pays 0.50. Task 012 maps it with those two flags set, not
as a pure binary.

## Public market-data API (no auth)

**Gamma** `https://gamma-api.polymarket.com`: `/events`, `/markets`
(offset and keyset paging), `/sports`, `/sports/market-types`. Discovery
and metadata, not a live price.

**CLOB** `https://clob.polymarket.com`:

- `GET /book`, `POST /books` (batch, at most 500 tokens), `/price(s)`,
  `/midpoint(s)`, `/spread(s)`, `/last-trade-price(s)`, `/tick-size`,
  `/prices-history`.
- `/book` returns `market`, `asset_id`, `timestamp` (epoch **milliseconds**
  as a string), `hash`, `bids`, `asks`, `min_order_size`, `tick_size`,
  `neg_risk`, `last_trade_price`.
- Prices are decimal strings in [0, 1] (USD per share); sizes are shares
  (one share pays $1 if it wins), so dollars at a level = price × size.
- **Sort order:** bids ascending, asks descending, so the best price is
  the **last** entry on each side (confirmed live; the OpenAPI schema says
  otherwise and is wrong).
- `hash` is for change detection only.

**Data API v2** `https://data-api.polymarket.com/v2`: `/trades`,
`/prices-history`, `/oi`, `/live-volume`, `/holders`. Trade timestamps
are epoch seconds. **Data API v1 retired on 2026-11-02**: `/trades`
returns 410. Nothing in `server/src` calls it today.

## WebSocket

**Market channel** `wss://ws-subscriptions-clob.polymarket.com/ws/market`,
public, no auth.

- Subscribe `{"assets_ids":[…],"type":"market"}`; add or remove tokens
  later with `operation: subscribe / unsubscribe`. Optional
  `initial_dump`, `level` (1, 2 or 3, default 2; undocumented meaning)
  and `custom_feature_enabled`.
- Messages: `book` (full aggregated book), `price_change` (level changes
  with `best_bid` / `best_ask`), `last_trade_price`, `tick_size_change`;
  with `custom_feature_enabled`, also `best_bid_ask`, `new_market`,
  `market_resolved`.
- **No sequence numbers.** Only a book `hash` and millisecond timestamps.
  Gap detection therefore cannot be "seq jumped". Task 012 has to infer
  it: on reconnect, on a timestamp going backwards, or when a periodic
  REST `/book` hash disagrees with the hash of the locally maintained
  book, the book is replaced by a fresh REST snapshot.
- Heartbeat: send the text frame `PING` every 10 s; the server answers
  `PONG`.

**Sports socket** `wss://sports-api.polymarket.com/ws`, public. Game
status (Final, F/OT, Postponed, Canceled, …); the server pings every 5 s
and drops a client that does not answer within 10 s. The docs warn the
data may be delayed or wrong, so it is a hint for pause detection, never a
settlement source.

**RTDS is now "PolyBolt"** (`wss://ws-live-v2.polymarket.com/ws`):
crypto, equity and TWAP reference prices only, needs CLOB credentials.
Not used.

## Order book depth

No depth cap is documented; the socket's `book` is described as the full
aggregated book. A live `/book` for the Bills moneyline token returned 33
bid levels (0.01–0.91) and 8 ask levels. Full depth is an inference from
one snapshot, not a documented guarantee; Task 012 should flag a book
whose level count drops sharply between snapshots.

## Historical data

- **`/v2/prices-history`** (replaced the CLOB route on 2026-09-04):
  `interval`, or `start` / `end` (at most 15 days), or `as_of`, with
  `bucket_seconds` 60–86 400 and a cursor.
  - 3 h and 12 h buckets are kept permanently.
  - Finer buckets cover recent windows only: 1-minute at least 7 days,
    5-minute at least 60 days, 30-minute at least 90 days.
  - This is a trade-price series, not a book: **historical depth is not
    available**, so an `as_of` book query is only possible from what
    Task 012 itself stores.
- The legacy CLOB `/prices-history` still answers (`{t, p}`).
- **`/v2/trades`**: cursor paging, up to 1 000 rows, by `condition` (up
  to 20 ids) over a fixed three-year window.

## Rate limits

IP-based through Cloudflare; excess is throttled or queued rather than
rejected. Per 10 seconds:

| API     | Endpoint                          | Limit      |
| ------- | --------------------------------- | ---------- |
| Overall | general                           | 15 000     |
| Gamma   | general                           | 4 000      |
| Gamma   | `/events`                         | 500        |
| Gamma   | `/markets`                        | 300        |
| CLOB    | general                           | 9 000      |
| CLOB    | `/book`, `/price`, `/midpoint`    | 1 500 each |
| CLOB    | `/books`, `/prices`, `/midpoints` | 500 each   |
| CLOB    | `/prices-history`                 | 1 000      |
| Data v2 | general / `/v2/trades`            | 800 / 300  |

The websocket's old 100-token cap was removed on 2025-05-28; no current
subscription or connection limit is documented. A slate of 16 games with
a handful of tokens each is far inside every limit.

## Terms for data access and storage

- **Terms of Use effective 2026-08-11, unchanged** since the 2026-11-05
  reading, so `POLYMARKET_TERMS_EFFECTIVE_DATE` stays valid. No separate
  API, developer or data terms exist; builder tiers cover only rate limits
  and relayer quotas.
- **Licence:** "use, copy, and distribute in connection with such use",
  personal, limited, revocable and non-sublicensable. The 2026-11-05
  reading found no storing, caching, benchmarking or training restriction
  for a licensee at large.
- **Robots and extraction tools** are barred; whether that reaches
  documented API calls is the reading's second, smaller doubt.
- **Capital Market Clients** (defined by example, including "financial
  technology companies") may not access the Data at all "unless otherwise
  agreed to in writing". The owner resolved that Mantua is not one on
  their own reading (D-139); no written answer from Polymarket exists.

**What Task 012 adds beyond D-139.** D-139 permits an internal ledger of
`t24` / `t1` quotes, two per game. Task 012 stores periodic full-book
snapshots and every top-of-book change, for about 300 markets a game if
all were taken. On the reading's own logic this is still a licensed copy,
but it is a different scale and a websocket client is the kind of
automated collector bullet 7 might reach. So:

- the owner should **extend D-139 explicitly** to continuous book storage
  (the D-164 draft does this);
- the scope should stay narrow: the moneyline, spread and total markets
  that Task 012 maps, not all 300;
- this is the moment to send the short note to `hello@polymarket.com`
  that the reading recommended. A written "fine" settles both open
  questions at once.

**D-139's six conditions carry over unchanged**, and the one that shapes
Task 012 most is condition 2: no venue quote on any public surface as a
price or probability series. The cross-venue view must therefore be
operator-only (behind `MANTUA_OPS_KEY`, as D-141's benchmark is), unless
the owner widens condition 2.

## Regional restrictions

`docs.polymarket.com/api-reference/geoblock`:

- **Blocked:** IR, SY, CU, KP, and the Crimea, Donetsk and Luhansk regions.
- **Close-only on frontend and API:** the **US** and others (UK, FR, DE,
  IT, AU, SG, several Canadian provinces, …).
- **Close-only on the frontend only:** IE, JP, NL, KR; MT for sports.
- The restriction is framed around order placement; nothing restricts
  reading public data. `GET polymarket.com/api/geoblock` returned
  `blocked: true` for the research IP (US).

The Terms adopt that list as Restricted Jurisdictions and limit persons in
them to the "Content Features". The 2026-11-05 reading (item 9) already
treated Mantua as a US Restricted Person and concluded read-only public
data is inside what is left to it: no wallet, no orders, nothing touching
the Technology Features (condition 4).

## Existing code

- `server/src/lib/venues/polymarket-gamma.ts` — Gamma read, list
  parsing, `MANTUA_USER_AGENT` (condition 1).
- `server/src/lib/venues/polymarket-match.ts` — UTC-dated slug builder,
  team-code overrides (`JAC→jax`, `LA→lar`, …), home-outcome matching,
  the terms date constant.
- `server/src/lib/sports/polymarket.ts` — Task 112 display read
  (moneyline, spread and total nearest even money).
- `venue_observations` (migration 0036) — the isolated-table, flag-gated,
  quarantine-capable pattern Task 012's storage should copy.

## Measured behaviour (Task 012, 2026-11-21)

Recorded from the public endpoints while building the feed:

- **REST `timestamp` is the book's last change, not the request time.**
  Four `/books` calls 20 s apart returned the same timestamp, up to 47 s
  old. A REST book can therefore be stamped earlier than stream deltas
  already received.
- **`best_bid_ask` arrives before the `price_change` it reflects,** in the
  same frame and with the same millisecond timestamp. It cannot be used as
  a gap check. The per-change `best_bid` / `best_ask` echo on
  `price_change` can, and was consistent in recorded traffic.
- **Mirrored books.** Each change on one outcome token arrives with its
  mirror on the other: a bid at p is an ask at 1 − p.
- **Market counts.** About 56 moneyline, spread and total markets per game
  (34 spread lines and 21 totals on the game read), so the feed follows the
  main lines only.
- **Initial books.** The channel does not always send a `book` for every
  subscribed token before its first `price_change`. The REST snapshot
  covers that.
- **Noise.** `new_market` messages for unrelated markets arrive on the
  market channel. They are counted and ignored.
