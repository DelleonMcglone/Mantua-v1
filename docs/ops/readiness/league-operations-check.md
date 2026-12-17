# Research, agent analysis and paper trading in every league, without funded markets

Checked 2026-12-17. No Mantua market is funded in production: `MarketFactory.marketCount()` is 0 and the seeder is off. So every league must work from facts, sportsbook lines and outside venues alone.

## Result

All 17 leagues work without a funded market:

- the NFL;
- 16 schedule leagues: NBA, WNBA, MLB, NHL, NCAAF, NCAA men's and women's basketball, MLS, Premier League, La Liga, Bundesliga, Serie A, Ligue 1, Liga MX, Champions League, Europa League.

| Function                                                           | Without a funded market                                                                          | Evidence                                             |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| Research (facts cards, schedule, standings, team history, weather) | Reads ESPN-sourced stores; independent of markets                                                | `lib/schedule/*` tests; per-league research dispatch |
| Home chat ("Ask Mantua")                                           | `get_league_schedule`, standings and facts per league                                            | `research-chat.ts` tests                             |
| Sports Agent analysis                                              | Facts and the sportsbook line; a game with no market is analysed, not traded                     | `lib/agent/trade-simulation.ts` tests                |
| Paper trading                                                      | Prices from Polymarket or Kalshi (D-182) or the stored sportsbook line, never from an empty pool | `lib/paper/paper-quote.ts` tests                     |
| Outside venues                                                     | Every one of the 16 schedule leagues has a Polymarket or Kalshi series mapped                    | `lib/venues/venue-games.ts:23-42`                    |

A scratch check put an unfunded market through each path (quote, simulate, paper fill, chat price) for every league: 55 of 55 passed.

## Gaps found and fixed (PR #492)

1. A buy on a created but unfunded market returned a generic error. It now returns 503 `MARKET_UNFUNDED` in single-market and combo buys.
2. The agent's simulation called an unfunded market tradable. It is now `unfunded`: a blocker that says the market is not open for buying yet.
3. A paper quote could price from an unfunded pool's opening mark. It now uses the sportsbook line or an outside venue instead.
4. The slate and league lists counted unfunded markets as live. They now need `markets.funded_at`.

## Known, by design

- Lists that show only games with a Mantua market hide games without one. In production today, with no market, they are empty. Facts and research lists are not affected.
- Hedging strategies get no ticks outside the NFL.
- No test exercises research dispatch end to end. A follow-up: one test per league family (US pro, college, soccer).
