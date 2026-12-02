# Task 111 — Slate follow-through: kickoff filter, Eastern times, one assessment vocabulary, unpayable rails, and Polymarket for free

Owner, 2026-11-08, after reading the agent's answer to "Analyze today's
games that start after 4pm EST and compare them against polymarket":
"Yes, fix them and add Polymarket too."

## What the answer got wrong, and why

The reply was honest — same-team comparisons, a gap called a research
priority, nothing invented — but it took the wrong path, and three of the
four faults traced to the code shipped in Task 110:

1. **Wrong opening fact.** "the four 8:05/8:25pm ET kickoffs" for games at
   4:05 and 4:25 PM EST. The schedule rows carried `startsAt` in UTC and
   nothing else; the model converted the time itself and got it wrong.
2. **The slate card never rendered.** `mantua_slate_intelligence` took only
   a league and a window in hours, so a question narrowed to "after 4pm"
   fell back to five separate analyses and six hundred words of prose.
3. **Four steps to learn it could not pay.** The marketplace listing already
   shows a service's settlement rails; the agent searched, tried to pay a
   Base-only Polymarket service from the Arc buyer wallet, failed, and
   searched again.
4. **Polymarket is free.** Polymarket's Gamma API is public and unpaid. The
   marketplace was never the right source.
5. **Two labels for one gap.** The slate called a 20-point gap "Audit
   forecast"; the brief called the same gap "Research further".

## Task description

### Server

- `lib/sports/kickoff-context.ts`: `easternKickoffLabel` ("Sun 2026-11-08
  16:05 EST"), `easternMinutesOfDay`, `parseEasternClock` ("16:00", "4pm",
  "4:25 PM", "4 p.m. EST"). Pure, tested.
- Every schedule row carries `kickoffEastern`: `PublicGame` in
  `agent-sports-tools.ts` (get_game, recent games, head-to-head) and
  `PublicEvent` in `public-slate.ts` (get_sports_slate,
  mantua_search_markets, the board's own slate). The prompt tells the
  model to quote it and never convert `startsAt`.
- `mantua_slate_intelligence` takes `kickoffAfter` / `kickoffBefore`
  (Eastern clocks) and `includePolymarket`. `filterByEasternKickoff` keeps
  the kickoffs inside the window on the Eastern clock (a 4:05 kickoff is
  "after 4pm"; so is the 8:20 PM game); the header carries the filter
  label and the result says how many games it dropped.
- `lib/sports/polymarket.ts` (pure apart from the injectable fetch,
  tested): reads Polymarket's Gamma events tagged `nfl`, keeps the
  moneyline market of each game, parses the away-first outcomes and mid
  prices into bps, the bid–ask on the home side, liquidity, update time
  and the `live` flag; sanitizes every third-party string; matches a
  Mantua event by both nicknames and a kickoff within three hours;
  `polymarketQuoteFor` quotes the SAME team as the row; `polymarketRowFor`
  builds the standalone tool's row with the sportsbook reference from
  Mantua's feed beside it.
- The slate builder, when Polymarket was requested, adds to every row
  `polymarket` (the favourite's Polymarket price, spread, liquidity,
  freshness, live flag, URL, and the gap Mantua − Polymarket), a
  Polymarket line on each top matchup, a bottom-line sentence, the count in
  the header and the Polymarket notes. A game Polymarket marks live shows
  its price and no gap — an in-play price is never set against a pregame
  estimate (spec §6.1). A failed read is stated in the bottom line, never
  guessed.
- `mantua_polymarket_prices` (`lib/sports/polymarket-tool.ts`): the
  Polymarket-only read for a window, kickoff filter or team — per game the
  favourite, both prices, spread, liquidity, freshness, the book line for
  the same team, the gap, and why a row is not compared. Its output
  crosses the untrusted-data boundary like every other external source.
  Also a runner for the logged-out analyst.
- `matchup-brief.ts`: ≥ 20 points → **Audit forecast** (the slate's
  label); ≥ 8 points on complete data with confidence above low → Paper
  trade; ≥ 8 otherwise → **Research further** (previously it fell to
  Monitor, which left "Research further" unreachable); ≥ 4 → Monitor;
  else Pass.
- `x402-buyer.ts`: every search result carries `payable` (the buyer can
  settle on one of the service's rails), payable services sort first, and
  the search returns a note when some or all are unpayable. The prompt:
  call only `payable: true`; never search the marketplace for Polymarket.

### Client

- `SlateCard`: the kickoff filter and Polymarket match count in the
  header; two more columns (Poly %, Gap vs Poly) when the scan included
  Polymarket, with a "live" marker and no gap for in-play games; a
  Polymarket line on each top matchup.
- `PolymarketCard`: the standalone tool's table (matchup linked to
  Polymarket, kickoff, Polymarket favourite, Poly %, Book %, gap,
  liquidity, state), unmatched games, notes, and chips ("Compare the slate
  with Mantua", "Polymarket on …").
- `CircleAgentChat`: the new tool is a card with the verb "Reading
  Polymarket"; `source-pills` labels it Polymarket · prices.
- `BriefAssessment` gains "Audit forecast" (same warn tone).

## Acceptance

- [x] "Analyze today's games after 4pm and compare them against Polymarket"
      is one `mantua_slate_intelligence` call with `kickoffAfter: "16:00"`
      and `includePolymarket: true`; the card shows the 4:05, 4:25 and
      8:20 PM games only, with Polymarket's price for the same team.
- [x] Every schedule row carries `kickoffEastern`; 21:05 UTC on
      2026-11-08 reads "Sun 2026-11-08 16:05 EST".
- [x] A 20-point gap is "Audit forecast" on the slate card and on the
      matchup brief.
- [x] A Base-only marketplace service arrives `payable: false` with a note;
      the prompt says not to call it.
- [x] Polymarket is read from the public API; a game live on Polymarket
      shows its price with no gap; a failed read says "unavailable".
- [x] Server: tsc, eslint, prettier; polymarket, slate-intelligence,
      matchup-brief, kickoff-context and x402-buyer tests pass. Client: tsc,
      eslint, prettier; slate-card-core and source-pills tests pass.

## Failure conditions

- A Polymarket in-play price compared with a pregame line or estimate.
- A Polymarket price presented as an executable Mantua price.
- A paid marketplace call attempted for a service marked unpayable.
- A kickoff converted from UTC in prose.

## Edge cases

- Polymarket lists a game under a different nickname spelling: the game is
  listed as unmatched, never guessed.
- Polymarket's API down: the slate still renders, with the bottom line
  saying Polymarket was unavailable and why.
- "After 4pm" on a Monday: the window widens to the week first, then the
  clock filter applies to every day in it.

## Out of scope

- Polymarket spreads and totals and Kalshi were out of scope here and
  landed the same day in Task 112, which also renamed
  `mantua_polymarket_prices` to `mantua_prediction_market_prices`. Any change to the
  estimator or to real-trade execution.
