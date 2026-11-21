# Prediction-market venues — comparison and recommendation (Task 012, Phase A)

Researched 2026-11-21 from each venue's official docs, legal pages and
public endpoints. One page per venue:

- [Polymarket (international CLOB)](polymarket.md)
- [Polymarket US](polymarket-us.md)
- [Kalshi](kalshi.md)
- [Mantua's own Arc markets](mantua-onchain.md)

**This was the deliverable the brief made a gate.** The owner approved
the venue list on 2026-11-21 (D-164 in
`docs/decisions/v2-open-decisions.md`): Polymarket (international) only,
for now.

## Comparison

| Question                  | Polymarket (intl)                                                                                          | Polymarket US                                                                                                                                                                                      | Kalshi                                                                                                  | Mantua on Arc                               |
| ------------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| NFL coverage              | Every game; ~300 markets each (moneyline, spreads, totals, halves, quarters…)                              | 29 games listed; ~640 markets on one game                                                                                                                                                          | Every game; one winner market per team, spreads, totals, ~300 more series                               | None trading (markets held closed)          |
| Tie / OT / postponement   | OT included; tie → 50-50; not started by Tue 11:59 PM ET → 50-50; totals text silent on OT                 | Tie → $0.50; rescheduled > 2 days → last fair price                                                                                                                                                | OT included; tie → $0.50 each; postponed > 48 h → fair price; abandoned before 55 min → last fair price | Mantua's own resolver                       |
| Public REST               | Yes, no key (Gamma, CLOB `/book` `/books`, Data API v2)                                                    | Public gateway, but its Terms bar our use; Data Guide REST (BBO, L2) under a Market Data Agreement                                                                                                 | Yes, no key (markets, orderbook, trades, candles, historical)                                           | Chain reads (pool state, quoter)            |
| Public websocket          | **Yes, no auth**; no sequence numbers (hash + ms timestamps)                                               | Retail WS needs a KYC'd key; Data Guide has a gRPC stream under the agreement                                                                                                                      | No: every connection needs a member key; true `seq` per subscription                                    | No (block events)                           |
| Order book depth          | Apparently full aggregated book (33 / 8 levels seen); not documented                                       | L2 book and BBO (Data Guide); depth not measured                                                                                                                                                   | Full depth (`depth=0`), bids only per side, ask implied                                                 | AMM: no book; quoter ladder at chosen sizes |
| Historical data           | Trade-price series (fine buckets 7–90 days, 3 h / 12 h permanent); trades 3 years; **no historical books** | Price history, ≈ 24 h per request                                                                                                                                                                  | Candles with bid/ask OHLC, OI; NFL from 2025-05; trades; no bulk archive                                | Chain history                               |
| Rate limits               | Generous, per 10 s: `/book` 1 500, `/books` 500, overall 15 000; WS cap removed                            | 20 req/s per IP                                                                                                                                                                                    | ~20 reads/s on Basic; unauthenticated limits unpublished                                                | Mantua's own RPC budget                     |
| Data terms (store / show) | ToS 2026-08-11: licence to use, copy, distribute; **storage permitted** under D-139's six conditions       | App Terms 2026-10-23 **bar** storage, derived works, display and AI/ML without an express licence; a **Market Data Agreement** (`data@polymarket.us`) is the licensed read-only route, text unread | **Barred**: storing, caching, benchmarking, display, ML without written authorization                   | Own data                                    |
| Regional restrictions     | US close-only for orders; reading public data not restricted; Mantua limited to Content Features           | US DCM; state rules unread                                                                                                                                                                         | 55 countries barred from trading; non-trading access not restricted                                     | Attestation-only eligibility                |
| **Recommendation**        | **Support first**                                                                                          | Not until the Market Data Agreement is obtained and accepted                                                                                                                                       | Not until written authorization                                                                         | Adapter when markets open                   |

## Recommendation

1. **Polymarket (international) first, and alone for now.**
   - It is the only venue whose terms permit what Task 012 does: storing
     books and top-of-book changes and benchmarking against the
     consensus. The owner already ruled on the same Terms (D-139), and the
     effective date has not moved.
   - It is also the only venue with a public websocket, and it has a full
     book and generous limits.
   - Two conditions apply:
     - **Extend D-139.** It covered two quotes per game; continuous
       storage of book snapshots and every top-of-book change needs an
       explicit extension. Scope it to the mapped moneyline, spread and
       total markets.
     - **Operator-only.** Condition 2 (no venue quote on any public
       surface) makes the cross-venue view operator-only, behind
       `MANTUA_OPS_KEY`.
   - Also send the note to `hello@polymarket.com` now. A written answer
     settles the Capital Market Client and robots-clause questions before
     the ledger grows.
2. **Kalshi: not until Kalshi authorizes it in writing.**
   - Developer Agreement v1.1 §3 limits API use to a member's own trading.
     §3.1 bars caching and storing. §3.5 bars benchmarking. The Data Terms
     bar public display and ML.
   - The websocket needs a member key in any case.
   - Technically it is the best feed (true sequence numbers, bid/ask
     candles, open interest), so a written request is worth making.
   - The adapter interface admits it later without change.
3. **Polymarket US: not until its Market Data Agreement is in hand.**
   - Its public App Terms (effective 2026-10-23, read in full in
     `docs/audits/2026-11-21-polymarket-us-terms-reading.md`) limit data to
     one's own trading and bar bulk downloads, derived commercial works,
     display and AI/ML use without an express licence.
   - Its Data Guide offers exactly that licence for read-only consumers:
     a Market Data Agreement from `data@polymarket.us`, then read-only
     scopes with L2 depth and a gRPC stream.
   - If the agreement permits internal storage and benchmarking, it is a
     strong second venue: US-regulated, with an official read-only path.
4. **Mantua on Arc: when markets open.**
   - No NFL contract trades today.
   - Its "book" would be a quoter ladder, which the interface below
     allows for.

**Edge case "one venue or none".** With only Polymarket approved, a game
with no Polymarket contract has no venue row. The cross-venue view shows
the consensus and the synthesis with "no venue". This is the normal case,
not an error.

## Reuse inventory

| Existing                                         | Gives Task 012                                                                                        |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `lib/venues/polymarket-match.ts`                 | UTC-dated slug builder, team-code overrides, home-outcome matching, `POLYMARKET_TERMS_EFFECTIVE_DATE` |
| `lib/venues/polymarket-gamma.ts`                 | Gamma read and list parsing, `MANTUA_USER_AGENT`                                                      |
| `lib/sports/resilience.ts` (`ResilientJson`)     | Retry with backoff, circuit breaker, timeouts for REST snapshots                                      |
| `lib/odds/team-map.ts`, `lib/odds/game-match.ts` | Franchise keys; event-to-`canonical_games` matching by teams + kickoff, unmatched kept as rows        |
| `lib/odds/read.ts` (`getConsensus`)              | Task 001 consensus at `as_of` (pre-kickoff only) for the cross-venue view                             |
| `lib/synthesis/synthesize.ts`                    | Task 008 synthesis (today = consensus) for the cross-venue view                                       |
| `venue_observations` (migration 0036)            | Pattern: isolated table, flag off by default, terms date per row, quarantine instead of delete        |
| `lib/sports/kalshi.ts` (`parseEventTicker`)      | Kalshi ticker parsing, if Kalshi is ever authorized                                                   |
| Node 22's global `WebSocket`                     | A websocket client with **no new dependency**                                                         |

## Proposed adapter interface (for approval, not yet code)

```ts
interface VenueAdapter {
  venue: VenueId; // "polymarket" first
  /** Contracts for upcoming NFL games, with raw settlement wording. */
  discover(window: { from: Date; to: Date }): Promise<VenueContract[]>;
  /** A full book from REST: the snapshot and the recovery path. */
  snapshot(contractIds: string[]): Promise<BookSnapshot[]>;
  /** A live stream of normalized events; absent for REST-only venues. */
  stream?(contractIds: string[], sink: (e: VenueEvent) => void): StreamHandle;
  /** Venue facts the core needs: units, tick, sequence semantics, staleness limit. */
  capabilities: VenueCapabilities;
}
```

The core owns the normalization (probability in [0, 1] plus native
units, sizes in contracts and dollars), gap and staleness handling,
storage, `get_market` and `get_executable_price`.

- **Sequence numbers:** `VenueCapabilities` says whether the venue has
  true sequence numbers (Kalshi), hashes only (Polymarket), or blocks
  (Arc). The resync rule is chosen from that.
- **Executable price:** a derived book (Arc) can supply
  `get_executable_price` from a quote call instead of a book walk.
- **Mapping:** a mapping step turns `VenueContract` into
  (`canonical_game_id`, outcome, flags), or into a review-queue row with
  the raw text.

## Open questions for the owner

1. **Extend D-139** to continuous storage of Polymarket book snapshots and
   top-of-book changes for the mapped NFL markets? (D-164 item 2)
2. **Send the Polymarket note** to `hello@polymarket.com` (internal,
   read-only, no redistribution; are we a Capital Market Client; does the
   robots bullet reach documented API calls)? The owner sends it; the
   agent sends no messages.
3. **Request Polymarket US's Market Data Agreement** from
   `data@polymarket.us`, so its terms can be read before any adapter? The
   owner sends it.
4. **Request Kalshi's written authorization** for storage, internal
   benchmarking and display? A draft can be prepared on request.
5. **Flag, not changed here:** the existing Task 112 / D-148 Kalshi read
   shows Kalshi prices in agent briefs and holds them one minute in
   memory. Kalshi's Data Terms bar "publicly displaying" without written
   authorization, and Developer Agreement §3.1 bars caching except for
   one's own trading. The same question applies to the Polymarket prices
   D-148 shows to users, against D-139 condition 2 (which is written for
   the ledger's stored quotes). The owner may want both re-read. Task 012
   changes neither.
