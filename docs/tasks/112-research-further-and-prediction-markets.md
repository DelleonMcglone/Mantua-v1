# Task 112 — "Research further" is a workflow; Kalshi joins Polymarket; spreads and totals in the brief

Owner, 2026-11-08: "Research further needs to be accessible, it shouldn't
be gaps in research — it should be accessible for free or payable with
x402." And: "Put [Polymarket spreads and totals] in scope and add the same
coverage for Kalshi."

## The problem

After Task 111 a brief could end on **Research further** with the next
step "verify the quarterback and re-run the analysis" — a sentence, not a
step anyone could take. The slate's top matchups had the same dead end.
Meanwhile the brief's snapshot said "unavailable" for moneyline, spread
and total although Polymarket (and Kalshi) list all three for every NFL
game, free.

## Task description

### Research further as a workflow

- `lib/sports/research-plan.ts` (pure, tested): the brief's unresolved
  questions, its strongest evidence drivers and its data-quality reasons
  map to **research steps** — one per question — each with the free
  Mantua reads that can answer it (both injury reports, team stats, recent
  form, head-to-head, standings, Mantua pool history, Polymarket and
  Kalshi prices) and the x402 marketplace keyword that finds a payable
  service for what free data cannot settle (injury news, odds history,
  advanced stats). Questions covered: who starts at quarterback; has the
  market priced the listed absences; line movement since open; is the
  team-strength read right; is the head-to-head sample recent; missing
  standings; no injury report ingested. A plan always has at least one
  step.
- The brief's `decision.researchPlan` carries the plan; the slate's top
  matchups carry one when their assessment is Research further or Audit
  forecast.
- `mantua_research_further` (`lib/sports/research-further.ts`): re-runs
  the analysis, executes every distinct free read the plan names in one
  call, summarises each in a sentence (the data rides along, bounded),
  marks each question **answered** (all free reads returned),
  **partial** (free data cannot settle it; payable services listed) or
  **open** (a read failed), and — when the buyer wallet is configured —
  searches the marketplace for each keyword and lists the **payable**
  services with price. Nothing is paid inside the tool: the model offers
  the paid call with its cost, and `call_paid_service` audits it as
  before. Runner for the logged-out analyst too (free reads only).
- Client: the brief card shows the plan under the decision for Research
  further / Audit forecast and the chat adds a **Research this further**
  chip there and on each such slate matchup; `ResearchDossierCard` renders
  the dossier — per question the status, each finding with its source tag
  and one-line summary, and each payable service with price and a
  **Check … ($0.0x)** chip whose prompt names the service, the URL, the
  price and the question and asks the model to state the cost paid.
- Prompt: Research further / Audit forecast are workflows — call the tool,
  report what each read showed, say which questions stay partial or open,
  offer the paid call with its price; never end on "verify X" without
  having run the free reads.

### Kalshi, and spreads and totals

- `lib/sports/prediction-markets.ts`: one `VenueGame` shape for both
  venues (moneyline mids, bid–ask, liquidity or volume, freshness, live
  flag, and the **spread and total markets nearest even money**), same-team
  quotes, matching (Polymarket by nicknames + kickoff; Kalshi by
  abbreviations + Eastern date, with LAR/LA, JAX/JAC, WSH/WAS aliases), a
  one-minute cache shared by every caller, and the prices-card row.
- `lib/sports/kalshi.ts` (tested): Kalshi's public trade API — series
  KXNFLGAME (winner), KXNFLSPREAD ("X wins by over N.5"), KXNFLTOTAL
  ("over N.5 points"); event tickers encode the Eastern date and the two
  abbreviations, away then home; prices are the mid of yes bid and ask in
  dollars, else the last price; unquoted markets are skipped.
- `lib/sports/polymarket.ts`: now also parses the spread ("Spread: Texans
  (-7.5)") and total ("… O/U 44.5") markets nearest even money.
- `mantua_prediction_market_prices` replaces `mantua_polymarket_prices`:
  per game and per venue the favourite's mid (same team everywhere), the
  gap venue − book, spread and total lines, in-play marking; `venues`
  selects one or both. `PredictionMarketCard` replaces `PolymarketCard`.
- The slate tool gains `includeKalshi`; the slate card gains Kalshi
  columns, a Kalshi line per top matchup and a Kalshi count in the header.
- Every `mantua_analyze_market` run by the agent or the analyst now reads
  both venues (cached) and the brief's snapshot fills **moneyline, spread
  and total** from them, named by venue and labelled prediction-market
  prices, not a sportsbook's; "unavailable" now names both venues when
  neither lists the game.

Nothing in the estimator, the forecast ledger or real-trade execution
changes.

## Acceptance

- [x] A brief with Research further / Audit forecast carries a plan whose
      every step has a free read; the card shows it and offers the chip.
- [x] `mantua_research_further` on the Seahawks game runs the injury
      reports, stats, form, standings and venue prices in one call and
      lists payable services for the quarterback question.
- [x] Kalshi TB @ CHI parses to home CHI 71.5 %, spread CHI −3.5 at
      58.5 %, total O/U 47.5 at 49 %; matched to Mantua's event by
      abbreviation and Eastern date.
- [x] The brief's snapshot reads "Polymarket: … · Kalshi: …" for
      moneyline, spread and total when matched.
- [x] Server: tsc, eslint, prettier; polymarket, kalshi,
      prediction-markets, research-plan, matchup-brief, slate-intelligence
      tests pass. Client: tsc, eslint, prettier; slate-card-core and
      source-pills tests pass.

## Failure conditions

- A research answer that ends on "verify X" without the free reads run.
- A paid call made inside the tool, or without its cost stated.
- A venue's in-play price compared with a pregame line or estimate.
- A venue price, spread or total presented as a sportsbook line or as an
  executable Mantua price.

## Edge cases

- Kalshi rate-limits (429): the venue carries a note, the slate and the
  brief render with Polymarket alone, the dossier marks venue findings
  not ok.
- A franchise with two abbreviations across feeds (Rams, Jaguars,
  Commanders): matched through the alias table.
- No buyer wallet (the logged-out analyst, or x402 disabled): the dossier
  lists no payable services and says so; the free reads still run.

## Out of scope

- Paying inside the research tool. Kalshi URLs deeper than the series
  page (the market pages rate-limit automated checks). Non-NFL venues.
