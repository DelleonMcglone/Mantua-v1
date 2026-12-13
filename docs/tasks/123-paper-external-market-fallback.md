# Task 123 — paper trading without a Mantua market: Polymarket and Kalshi as the price

## Description

Owner's spec, 2026-12-13 (P0, private beta): a paper trade should not
need an active Mantua market or pool liquidity. Decision record: D-182.

The chat's paper trade (Task 109, D-145) already filled from the
sportsbook line when no pool existed. This task puts Polymarket and
Kalshi between the two, records where each fill's price came from, and
has the agent say so.

- `server/src/lib/paper/paper-external.ts` (pure): is an outside market
  the same bet and a current price (`validateExternalMatch`), the fill at
  a venue's ask or bid with its recorded fee (`venueBuyFill`,
  `venueSellFill`, through Task 016's schedule code in
  `aggregator/venue-fees.ts`), each venue's answer for a trade
  (`venueCandidate`), which venue fills (`selectVenue`), and the rule that
  a position stays on its market (`sourceConflict`).
- `paper-quote.ts`: Mantua pool, then the better venue, then the
  sportsbook line; `pinned` keeps an open position on its source.
- `paper-store.ts`: the free venue readers as the production source,
  the new columns written with every fill, the position's source, marks
  from the position's own market.
- Migration `0062_paper_external_reference.sql`: `paper_fills` gains
  `market_source`, `external_market_id`, `price_timestamp`,
  `market_match_confidence`, `estimated_slippage_bps`, `execution_mode`,
  `pricing_method`; `paper_positions` gains `reference_source`,
  `external_market_id`. The spec's `reference_price` and
  `simulated_fill_price` are the existing `reference_price_bps` and
  `fill_price_bps`.
- `agent-chat.ts`: the tool result carries the comparable markets, the
  simulated position's net profit and maximum loss, and the disclosure;
  the prompt says a game with no Mantua market can still be paper traded.
- Client: the paper trade card, the paper ticket and the paper portfolio
  name the venue; `client/e2e/paper-external-market.spec.ts`.

## Success criteria

- [x] A paper trade fills with no Mantua market and no pool liquidity.
- [x] Polymarket and Kalshi both price fills; with both matched the
      better all-in price fills and is named; nothing is averaged.
- [x] A stale price, a spread or total, different teams, another kickoff
      or date, a market not taking orders and a game in a different state
      are each refused, with the reason.
- [x] A sportsbook fill is labelled indicative and not executable.
- [x] No depth or price is stated that a venue did not return.
- [x] No chain call and no real funds: the venue tier never calls the
      pool quoter, and the tables are the paper tables.
- [x] Live trading code is not touched.

## Failure conditions

- A fill at a price no venue quoted, or at the average of two venues.
- A venue position marked or exited at another source's price.
- A paper row written to a real-money table.

## Not verified

- Against live Polymarket or Kalshi data. Every test uses constructed
  listings in the readers' own shape; no venue was called.
- Migration 0062 against a real Postgres (it is nine `ADD COLUMN IF NOT
EXISTS` statements and one backfill of `paper_fills`).
- `placePaperTrade` and `readPaperPortfolio` end to end: they need a
  database and have no test harness in this repo. The rules they apply
  are tested as pure functions.
- The model's wording in a real chat turn.

## Out of scope

- Walking a venue's order book for depth (a new read; D-164 governs it).
- Leagues other than the NFL: the free readers cover only it.
- The Task 027 operator engine and its `PAPER_TRADING` switch.
