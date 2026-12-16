# Multi-sport schedules

Mantua lists sixteen competitions. Only the NFL has markets. Every other
league shows its real schedule, or says when it is back, and nothing on
those pages can be traded. This page says how that works, what runs when,
and how to change it.

Owner's spec: 2026-12-13. Built in phases: P0a (server, PR #345), P0b
(pages, PR #346), P0c (confirmed dates, the hand-run sync, this page).

## The rule that matters most

A schedule league never gets a market by being listed here. Markets are
created by `cron-sports-sync.ts` for the leagues in its own list, and nine
files keep their own `["nfl"]` lists. None of them reads the registry.
Opening a market for a new league is a separate, owner-approved change to
those lists. Adding a league to the registry only gives it a schedule.

Two guards keep the new games away from features built for the NFL:

- Their `leagues` rows are marked `coverage = "schedule"`
  (`SCHEDULE_COVERAGE`).
- The agent's tools (`makeSportsToolsDb`) and the paper quote
  (`readPaperEvent`) skip that coverage, so these games cannot be
  analysed, forecast or paper traded.

A new reader of `events` that looks a game up by id alone must skip that
coverage too.

## The sportsbook line (D-183, phase 1)

The owner decided on 2026-12-15 that every listed league gets the NFL
market experience, and that a market opens only where a sportsbook line
exists for the game. The first step stores that line.

- The schedule sync reads the feed's odds block for a game still to be
  played (`line.ts`): the posted moneyline with the vig removed. Soccer
  needs all three prices (home, draw, away). There is no spread fallback
  and no default: a game without a usable moneyline has no line.
- It is stored on the game (`events.line_home_bps`, `line_draw_bps`,
  `line_book`, `line_at`, migration 0075), refreshed while the feed posts
  one and kept once the game starts.
- The slate serves it as `referenceLine` (home, draw, away, the book, when
  it was read). It is a reference labelled by its book. No page shows it
  yet and nothing is tradable because of it.

No market opens in this step. The rule below still describes the code.

## Opening and settling markets (D-183, phases 2 and 3)

Built and off. No market exists on any of these leagues until the owner
sets `SCHEDULE_MARKET_LEAGUES`.

**The switch.** `SCHEDULE_MARKET_LEAGUES` is unset by default, which
creates nothing. A comma list of league ids (`nba,epl`) opens those
leagues; `all` opens every one. The NFL is never part of it. Each market
seeds its pool with `MARKET_SEED_USDC` of the operator's money.

**Opening** (`GET /api/cron/schedule-markets`, cron secret, optional
`?league=`). For each league it plans from the stored games
(`market-plan.ts`) and creates what is missing through the NFL's on-chain
path.

- A game gets markets only with a sportsbook line read in the last 36
  hours, an announced start, and a start inside three days.
- Two markets a game; three for soccer (home wins, away wins, Draw as
  outcome 2). They open at the line's own shares.
- One pass opens at most `SCHEDULE_MARKETS_PER_RUN` new markets (default
  24), soonest games first, whole games only.
- With the switch off, or with no signer, the answer still lists what
  each league would get. That is the check to run before turning it on.
- Nothing calls this route on a schedule yet. That is part of turning it
  on.

**Settling** (inside `GET /api/cron/resolution`, after the NFL pass). It
does not read the switch: a market that exists settles either way. It
reads nothing from the feed when no such market is unsettled.

- The feed is read fresh for the day of each game with an unsettled
  market, and the stored game must already be final with the same score
  and the same ending. Two reads at different times have to agree.
- Soccer settles on regular time. A level game pays the Draw market and
  settles both sides as NO.
- A soccer game that went to extra time or penalties is **held for a
  person**: the stored score includes the extra goals and the 90-minute
  score is not stored. The ops override route settles it.
- Every other sport settles on the final score, including overtime, a
  shootout and extra innings. A level score there is held as bad data.
- A cancelled or postponed game voids its markets, as the NFL's does.
- Everything else is the NFL's: the criteria gate (which now knows the
  draw and checks the ending, for these games only), the confidence
  record, the dispute window, the resolution log.

## Trading a game on its league page (D-183, phase 4)

A game with open markets is traded from its league's page with the NFL's
own parts.

- The slate (`GET /api/sports/slate?league=`) puts live prices on a game
  that has markets (`slate-prices.ts`): `liveOdds`, the home price, and
  `marketPrices` with each side's own price. Two markets: the home pool's
  price and its complement, as on the NFL board. Three markets: each from
  its own pool, and none at all if one of the three cannot be read. A game
  with no market costs no chain read and carries no price.
- The game row shows the NFL row's price buttons, and a Draw row for a
  soccer game. A tap puts that side in the NFL's ticket: beside the list
  on a wide screen, in the bottom sheet on a phone.
- The ticket offers two sides, or three with a Draw. The trade route
  takes outcome 2; a game without that market answers "No market for this
  game yet" as any game without one does.
- A game with no market keeps "Market pending". A finished game shows no
  price. Last season's results cannot be tapped.

## The market page and positions (D-183, phase 4b)

- **Market page.** A game with a market has a "Market page" link on its
  row. It opens the NFL's market page in place of the list, with the
  ticket still beside it: summary, chart, depth, fees, past markets,
  positions, comments, activity and holders. A soccer game shows three
  sides in the summary, three lines on the chart and three holder lists.
- **Left unavailable on purpose.** Research keeps its "appears once this
  game is in the data layer" note, and the venue comparison and the Agent
  tab are not offered, because none of the three covers these leagues yet.
- **Depth** is read from the home side's pool, as on the NFL page. For a
  soccer game that is one pool of three.
- **Names.** `lib/sports/market-label.ts` names a market in one place:
  "Liverpool to beat Everton", or for outcome 2, "Draw, Liverpool v
  Everton". Positions, claims, the portfolio and market metrics read it.
- **Close.** The Close link from any positions list carries the side that
  is held and the game's start, so the league's page opens on that game's
  day with the ticket on Sell, on the right side, with the amount filled.
  This also corrects the NFL: an away position used to open on the home
  side.
- **Keeper.** The registry keeper covers every market on the chain, so it
  writes these markets' live and final states too. A Draw market is given
  its own opening probability, never the home number's complement.
- **Alerts.** See "Alerts for every league" below: a Draw position has
  its own price alerts.

## Paper trading and combos (D-183, phase 5)

**Paper.** `POST /api/paper/quote` and `/trade` take a schedule league's
game, and outcome 2 for a soccer Draw.

- With a market, the fill is the real quoter's output for that side's own
  pool, as for the NFL.
- With no market, the reference is the game's stored sportsbook line, one
  price per side (`scheduleSides` in `paper-store.ts`). It is used only
  while the game is still to be played: the stored line is the pregame
  one, so in play the price is the pool's or there is none.
- With neither, the game has no price and cannot be paper traded.
- Polymarket and Kalshi are never read for these leagues.
- A position settles by the sport's own rule, the one its real markets
  use (`decideScheduleSettlement`): a level soccer game pays the Draw. A
  soccer game that went past regular time waits, then follows the
  market's own resolution once a person has settled it.
- A Draw on a game that cannot end level is refused.

**Combos.** A leg is a market, and a combo settles from its legs' own
resolutions, so a leg from any league works as it is. What changed:

- A leg may be outcome 2. It is named for its game, "Draw (Liverpool v
  Everton)", so two Draws from two games are not read as one team twice.
- The monitor never hedges a leg of a three-way game: a hedge buys the
  one other side, and such a game has two.
- The Sports Agent's own combo proposals leave Draw legs out. Its tools
  are unchanged.

**Page.** The ticket on a schedule league's page has the Real and Paper
choice. Each side of a game with a market has a "+ Combo" button, enabled
until the game starts, and the "Build a combo" button sits above the
ticket.

## Discovery, past markets and the live glance (D-183, phase 5b)

**Markets (Discover).** `GET /api/markets/discover` adds every schedule
league that has a market on the chain (`readMarketLeagues`), and lists
only that league's games with markets (`withMarketsOnly`), priced from
their own pools as on the league page. A league with no market adds
nothing, so with the switch off the list is the NFL's alone. A soccer row
lists the home side first and a Draw price. A price tap opens the game's
league page on the day it is played, with that side in the ticket. The
league chips are the leagues the list holds.

**Past markets.** A game with a Draw market reads its result from that
market too: a level game reads "Draw", the home contract paid nothing and
the Draw contracts paid $1.00, never a win for the away side. The row
reads "Home v Away". A schedule league's market page has the "Past
markets" link, which opens the browser on that league. A league's chip
appears once it has a past market.

**Live glance.** On a phone a league's page shows the live glance above
its games, as the NFL page does. A soccer card shows three prices, home
first. A Draw position is shown as the Draw. A NO position on a
three-way game is left out of the glance, since it is long two outcomes.

**Not done.** Discover's depth figure is the home pool's, as on the
market page.

## Research and the Sports Agent (D-183, phase 6)

No Mantua model covers any league but the NFL, and none is invented. So
for a schedule league's game the Research section and the agent's
`mantua_analyze_market` return `kind: "schedule"`
(`lib/schedule/research.ts`): the side's market price (its pool), the
sportsbook line the market opened from (vig removed), and the stored
facts as sentences (venue, recent results, the stored record, table
place, poll rank, the two sides' meetings). The read says that no Mantua
model covers the league. No forecast row is written for it, on the page,
in the agent, or when an agent trade on it fills. This is what the NFL
serves while its kill switch stands: the market's number, labelled as the
market's.

A soccer game has a third side, the Draw (outcome 2). Its read carries
both sides' facts and counts the drawn meetings.

`lib/schedule/research-dispatch.ts` decides which analysis answers, for
the Sports Agent (`agent-chat.ts`) and the home page's analyst
(`analyst-sports-tools.ts`) alike: a schedule league's game gets this
read, and every other game gets the NFL's analysis, unchanged.

The agent's market tools take every league: `mantua_search_markets` and
`get_sports_slate` read the NFL's slate and every other league's games
with a market (`scheduleMarketSlates` in `routes/sports-slate.ts`, shared
with Discover). A soccer row lists the Draw as outcome 2.
`mantua_simulate_trade`, `mantua_execute_trade`, `mantua_sell_position`
and `mantua_paper_trade` take outcome 2, and a Draw position's exit hint
names the Draw's own market. The agent's policy can permit or leave out
any of these leagues (Portfolio → Agent). The market page's Agent tab
appears on every league's market page; for a soccer game the hand-off
names the three markets.

The agent's prompt and tool definitions changed, so its model version
(`forecastModelVersion`) is new and its scored record starts again from
this change, as the owner accepted (D-183, decision 4).

**Since done.** Paper trading by team name came in phase 8, baskets and
combos on the Draw in phase 9, and the Polymarket and Kalshi comparison
in phase 10 (all below).

## Alerts for every league (D-183, phase 7)

- **Price alerts.** A held side that moves 10¢ from entry is alerted in
  every league. A soccer game's Draw is named with its game ("Draw
  (Liverpool v Everton) up 12¢ since you bought"). On a three-way game,
  NO on a market is long the other two outcomes, so it is named as that
  market's NO ("No draw", "Liverpool not to win") and opens that market,
  as the Close link does; it is never named as the other team.
- **Kickoff and final.** The schedule sync now sends the game events the
  NFL's live-sync tick sends: it reads the stored statuses before it
  writes, and alerts everyone holding a position in a game that kicked off
  or went final (`lib/push/schedule-game-alerts.ts`). A soccer game is
  named home first. An alert failing never fails the write.
- **Links.** A notification opens any league with markets
  (`client/src/lib/launch-route.ts`, which used to open only the NFL): a
  soccer competition or college basketball inside its sport's page, on the
  game's day (`starts=`), on the held side, the Draw included.

**Per-league browser tests.** `client/e2e/parity-leagues.spec.ts` opens
every league in season in the fixtures (NBA, NHL, NCAAF, both college
basketball leagues and seven soccer competitions), taps a price, and
executes a trade built for that league's game, on the Draw for soccer;
and opens a Draw alert's link. WNBA, MLB and MLS are between seasons in
the fixtures and the Champions League between rounds, so they have no
game to trade there.

The switch (`SCHEDULE_MARKET_LEAGUES`) stays the owner's to turn on.

## The leagues

`server/src/lib/schedule/registry.ts` is the one list.

| League id                                                          | Navigation         | Games fetched by                              |
| ------------------------------------------------------------------ | ------------------ | --------------------------------------------- |
| `nfl`                                                              | week               | not fetched here (the NFL pipeline owns them) |
| `nba`, `wnba`, `mlb`, `nhl`                                        | day                | month                                         |
| `ncaam`, `ncaaw`                                                   | day                | day (yesterday to seven days ahead)           |
| `ncaaf`                                                            | week               | week (this one and the next)                  |
| `mls`, `epl`, `laliga`, `bundesliga`, `seriea`, `ligue1`, `ligamx` | matchday (by date) | month                                         |
| `ucl`, `uel`                                                       | round              | month                                         |

College basketball is two leagues. Each soccer competition is its own
league with its own season.

Teams are keyed `league:ABBR` for the US pro leagues and
`league:<provider team id>` for college and soccer, where abbreviations
are not unique.

## Season states

Derived on read (`season-state.ts`) from the stored season dates and the
stored games. Nothing sets a state by hand.

| State              | Meaning                                                        | Page                               |
| ------------------ | -------------------------------------------------------------- | ---------------------------------- |
| `ACTIVE`           | Regular season, a game within the league's usual gap           | schedule                           |
| `PRESEASON`        | Exhibition games                                               | schedule                           |
| `POSTSEASON`       | Playoffs, bowls, a cup final                                   | schedule                           |
| `SEASON_BREAK`     | In season, next game further off than the usual gap            | schedule, opens where play resumes |
| `OFFSEASON`        | Between seasons                                                | when it is back                    |
| `SCHEDULE_PENDING` | Between seasons, new schedule not published                    | when it is back                    |
| `DATA_UNAVAILABLE` | No season stored, or the last good read is over three days old | "not available right now"          |

## What runs when

| What            | Trigger                                                  | Does                                                                       |
| --------------- | -------------------------------------------------------- | -------------------------------------------------------------------------- |
| Daily pass      | Vercel cron, 10:15 UTC (`vercel.json`)                   | Every league: season dates, calendar, its window of games, the next opener |
| Live pass       | cron-job.org, every 5 minutes (running since 2026-12-14) | Only leagues with a game on: today's games and scores                      |
| Either, by hand | `schedule-sync` workflow in GitHub Actions               | The same endpoint, one click, optionally one league                        |

The endpoint is `GET /api/cron/schedule-sync?mode=daily|live[&league=<id>]`
with the cron secret. It stores games and season dates and nothing else:
no signer, no market, no settlement, no price. A league that fails does
not stop the others; the response lists each league's counts and any
errors, and is a 502 only when every league failed.

The daily pass makes about 53 feed calls. The live pass makes none when no
game is on, and one per league that has one. Pages never call the feed:
they read the database through `/api/sports/leagues` and
`/api/sports/slate?league=<id>`, both cached for a minute.

### Setting up the live pass (owner)

Until this exists, scores for the schedule leagues update once a day.

1. In cron-job.org, clone the existing live-sync job (so the secret header
   comes with it).
2. Change the URL to `https://mantua.ai/api/cron/schedule-sync?mode=live`.
3. Keep the five-minute schedule. Save and enable.

cron-job.org disables a job after repeated failures. This endpoint answers
200 when no game is on, so a quiet day does not count as a failure.

## Past games

The daily pass stores only the dates around today. Earlier games are
loaded by hand with the `schedule-sync` workflow's `history` mode, which
calls `GET /api/cron/schedule-sync?mode=history&league=<id>` with:

- `from=YYYYMM` and optionally `to=YYYYMM` for every league but college
  football. Pro leagues and soccer take one feed call per month. College
  basketball takes one per day, so the route accepts one month per call
  and the workflow loops month by month.
- `season=YYYY` for college football, which the feed serves by season,
  season type and week.

A history run stores games and nothing else: it never changes a league's
season dates, state or next opening. It can be repeated safely. One call
makes at most 45 feed calls; the workflow allows 36 months per run.
Nothing schedules it.

Once a league's season is loaded, its page can step back through it, and
each card's recent results reach further back.

## What a card shows

A schedule league's card shows the start time, the teams, the score once
there is one, and "Market pending". "Details" opens what is known about
the game, from `GET /api/sports/game-facts?league=<id>&event=<id>`:

- the venue;
- each side's last five stored results, and a count of its stored results
  this season with the date it counts from ("Since Oct 22: 14 wins, 9
  losses"). Exhibitions and playoffs are left out. It is a count of what
  is stored, never called a season record: nothing proves every game
  since the opener is stored;
- the two sides' stored meetings.

A game still to be played whose start moved says so on the card ("Time
changed. Was Sat, Dec 19, 10:00 AM."), and a postponed game that is back
at its first time says "Back on." Both come from `schedule_changes`, the
log the sync appends to when it sees a start move by ten minutes or more,
a postponement, a cancellation, or a postponed game return. The note
compares the game's start now with its start before the first change
logged in the last 30 days, so a game moved and moved back has none. If
the log cannot be read the games are served without notes.

Facts only (owner's call, 2026-12-14). There is no probability, forecast
or pick: no model is approved for any sport but the NFL. The results come
from the stored window, which is weeks and not a season, so the card says
how far back they go and that it is not a season record. The route serves
schedule leagues only: the NFL, and an NFL game asked through another
league, are refused.

## A game's event name (P26)

A game that belongs to a named event shows that name on its row, above the teams: a bowl ("Rose Bowl Game"), a playoff round ("World Series - Game 5"), a cup stage ("NBA Cup - Semifinals") or a holiday tournament in college basketball. An ordinary game shows nothing.

- **Source.** The headline of the first note of type `event` on the game in the schedule feed, already in the payload the sync reads. Spaces are collapsed and the name is cut at 96 characters.
- **Stored** in `events.event_note` (migration 0069, one nullable column, no backfill). Once a name is stored it is kept even if the feed later drops the note.
- **Served** as `note` on a game in `GET /api/sports/slate`. It is a name, not a forecast.

**In the home chat (P35).** A game returned by `get_league_schedule` carries the name as `event`, and the prompt tells the chat to name it as given and add nothing about what is at stake. The logged-in Sports Agent does not have this read.

## Where a game is shown (P30)

A game that is not over names the national networks showing it in the United States in the line above the teams, after the time: "NBC", "ABC, ESPN", "ESPN+, NHL Net".

- **Source.** The names in the game's `broadcasts` in the schedule feed whose market is `national`, already in the payload the sync reads, so there is no extra feed call. In the feed's order, at most three, without repeats. A team's own local channels are left out.
- **Stored** in `events.broadcast` (migration 0070, one nullable `varchar(64)`). Once stored it is kept if the feed later drops it.
- **Served** as `broadcast` on a game in `GET /api/sports/slate`, only until the game is final.
- These are United States listings. For soccer the feed names the American rights holder where there is one and often nothing.
- A listing, not a link: nothing here sells or streams a game.
- **In a team's next games (P47).** `GET /api/sports/team-games` gives a coming game's listing as `shownOn` (not for a postponed game), and the line under a standings row ends with it: "vs New York Knicks, Dec 16, 7:30 PM, on ESPN".
- **Neutral site (P53).** The same line says ", neutral site" before the listing when the feed marks the game so (`neutralSite` on an upcoming game in `GET /api/sports/team-games`): "vs Chicago Blackhawks, Dec 18, 1:00 PM, neutral site, on ESPN+". "vs" and "at" are then only how the feed lists the two sides.
- **Neutral site in results (P54).** A finished game at a neutral site says so too, wherever a result line is drawn (a team's latest results, a facts card's recent form and past meetings): "W 5-2 vs CHI, Dec 18, neutral site".
- **Neutral site on a game row (P55).** `GET /api/sports/slate` gives `neutralSite: true` on such a game, finished or not, and its row on the games page says "Neutral site" beside the time and the listing. The facts card already said so.
- **Neutral site in the home chat (P56).** A game returned by `get_league_schedule` carries `neutralSite: true` too, and the prompt has the chat say the game is at a neutral site and not call the listed home side the host.
- **Where a neutral-site game is played (P57).** A coming neutral-site game in `GET /api/sports/team-games` carries `venue` when the feed names the place, and its line reads "neutral site at PSD Bank Dome". The home chat's schedule read carries the same `venue`. Only for neutral-site games: elsewhere the facts card names the place.
- **Where a neutral-site result was played (P58).** A result line does the same: "W 5-2 vs CHI, Dec 18, neutral site at PSD Bank Dome", in a team's latest results and on a facts card.
- **A changed start in the home chat (P59).** The games page marks a game whose start moved ("Time changed. Was Sat ...") or that is back on after a postponement. `get_league_schedule` now reads the same change log over the same 30 days and gives such a game `previousStartEastern` or `backOn: true`, by the page's own rule (`scheduleChangeNote`), so the chat and the page agree.
- **Longest lines on a phone (P60, tests only).** The team games fixture now carries the longest line of each kind (a ranked opponent, a neutral site with its place, a three-network listing; a neutral-site result with its place), and the phone suite checks both stay inside the screen at 360 and 430 px.
- **A changed start in a team's next games (P64).** `GET /api/sports/team-games` gives `timeChanged: true` on a coming game whose start moved in the last 30 days, from the same change log and rule as the games page's note, and the line says ", time changed" after the time. The game's own card gives the start it had before.
- **Where a live game stands (P65).** A game being played said only "Live" and the score. The sync now keeps the feed's own short status for a game in play (`status.type.shortDetail`: "End of 2nd", "5:12 - 3rd", "Top 7th", "67'") in `events.live_detail` (migration 0071, one nullable column), overwritten on every pass and null whenever the game is not in play. `GET /api/sports/slate` gives it as `liveDetail` for a game in progress only, and the row shows it beside "Live". It is as fresh as the last live pass (every few minutes), and the page already says how old the data is. A fact from the feed, not a forecast.
- **Where a live game stands, in a team's games and the home chat (P66).** A team's next games read "vs New York Knicks, being played now (End of 2nd)", and a game in progress from `get_league_schedule` carries `liveDetail`, both from P65's column and only for a game in play.
- **Live and next on the home page (P68).** A "Today in other leagues" row with games on and more still to come says both: "2 live now, next at 7:00 PM". Before, it said only how many were live until the last one finished.
- **How a finished game ended (P69).** A game that went past regular time said only "Final". The sync now keeps the feed's short status for a final game when it is not plain "Final" or "FT" ("Final/OT", "Final/2OT", "Final/SO", "Final/10", "AET") in `events.final_detail` (migration 0072, one nullable `varchar(16)`), kept once stored. `GET /api/sports/slate` gives it as `finalDetail` on a final game only, and the row reads it in plain words: "Final, overtime", "Final, 2 overtimes", "Final, shootout", "Final, 10 innings", "Final, extra time", "Final, penalties"; anything else stays "Final". The audit reports a game that is not over but carries it. Seen on the feed: NHL "Final/OT" and "Final/SO", NBA "Final/OT".
- **How a game ended, in results and the home chat (P70).** A team's results (facts card, standings row, a team's games) read "W 3-2 (shootout) vs BOS, Dec 10" when the game went past regular time, and a finished game from `get_league_schedule` carries `finalDetail`, which the chat is told to say in plain words. Both from P69's column; no migration.
- **A live game's short codes in plain words (P71).** The row and a team's next games read the feed's half-time and baseball codes in plain words (`liveWords`): "HT" is "Half time", "Top 7th" / "Bot 7th" / "Mid 7th" / "End 7th" are "Top of the 7th" / "Bottom of the 7th" / "Middle of the 7th" / "End of the 7th". Everything else is shown as the feed says it. Client only; the API and the home chat keep the feed's words.
- **The busiest row header on a phone (P72).** A phone test puts the longest live status ("Bottom of the 9th"), three networks and the neutral-site mark on one game at 360 and 430 px. It found the status wrapping inside the "Live" chip; the chip now stays on one line and the network listing shortens first.
- **Overtime in a team's form (P74).** On the facts card, a side with no stored season record shows its recent form; it now says how many of those games went past regular time: "3 wins, 2 losses (1 past regular time)". Client only, from P70's `finalDetail`.
- **The winner of a finished game (P78).** On a finished game the losing side's name and score are dimmed, and the winner's name carries a screen-reader ", won". A tie (a draw, or a cup tie settled on penalties, which the feed scores level) marks neither, and a game not over marks neither. Client only (`data-outcome` on each side).
- **The losing side's logo too, and on a phone (P79).** The losing side's team logo is dimmed with its name and score, and a phone test checks the winner and the dimmed loser at 360 and 430 px. Client only.
- **Who won a penalty shootout (P80).** A cup tie settled on penalties is scored level, so the row showed no winner. The feed gives each side's `shootoutScore` (League Cup, Oct 28, 2026: Manchester City 4, Brighton 3 after 2-2; Liverpool 6, Chelsea 5 after 1-1). The sync keeps both in `events.home_shootout` / `events.away_shootout` (migration 0073, two nullable `smallint`), only for a final game, both or neither, kept once stored. `GET /api/sports/slate` gives `homeShootout` and `awayShootout` on a final game; the row shows each beside its score, "2 (4)", and the shootout winner is marked and the loser dimmed as in P78. The audit reports a shootout score on a game not over. Hockey shootouts need none of this: the feed already counts the deciding goal in the score.
- **Who went through, in a team's results (P81).** A result on the facts card and in a team's games carries `teamShootout` / `opponentShootout` when the tie was settled on penalties, and reads "D 2-2 (won 4-3 on penalties) vs BHA". The outcome stays D and the record counts it as a draw, as the game itself was drawn.
- **Shootout scores in the home chat (P82).** The home chat's schedule read (`get_league_schedule`, research-chat.ts only) gives `homeShootout` and `awayShootout` on a finished tie settled on penalties, both or neither, and its description says the side with more went through while the game stays a draw. The Sports Agent (agent-chat.ts) is unchanged.
- **The audit checks shootout scores (P83).** It lists finished games that ended on penalties (an ending with "pen") but have no shootout scores, which is how it shows what a history pass has still to fill, and shootout scores the page would not show as a settled tie: one side only, not a whole number, or level. A shootout on a game whose own score is not level is real and is not listed: the second leg of a two-legged tie level on aggregate (Guadalajara 2-1 Cruz Azul, Dec 13, 2026, then 4-5 on penalties; Midtjylland 1-2 Nottingham Forest, Mar 19, 2026, then 0-3).
- **Penalties result line in the browser (P84).** Tests only: the team-games fixture carries a tie settled on penalties, and the desktop and phone tests check it reads "D 2-2 (won 4-3 on penalties) vs BHA" and fits a phone.
- **The audit lists endings the page does not read (P77).** A finished game whose `finalDetail` is not one of the forms the page reads in plain words would quietly show "Final". The audit (`knownEnding` in audit.ts, kept in step with the client's `endingWords`) now lists such games, so a new form on the feed is seen and taught to the page.
- **Endings checked against the real feed (P76).** Sampled from ESPN's scoreboards: NHL "Final/OT" and "Final/SO", NBA "Final/OT", a League Cup tie "FT-Pens" (STATUS_FINAL_PEN), MLB "Final/10", "Final/11", "Final/13"; Champions League and MLS days sampled all ended "FT". Each is now a test case on both sides. A tie decided on penalties keeps its drawn score, so its result reads "D 1-1 (penalties)".
- **Overtime in the browser tests (P75).** The fixtures now carry an overtime loss on the facts card and a double-overtime result on a team's games, so the desktop tests read "1 win, 1 loss (1 past regular time)", "L 95-101 (overtime) at MIA" and "L 96-101 (2 overtimes) at MIA, …, neutral site at …", and the phone test checks that longest line stays inside the screen. Tests only.
- **Filling in endings for games already played (P73).** Games stored before migration 0072 have no `final_detail`. The `history` pass re-reads whole months and the upsert fills the column (it is written with `coalesce`, so a game that ended in regular time stays null), so no code is needed. Run it only after the production deploy that applied 0072, or every write fails on the missing column. Leagues where a game can go past regular time, this season and the last one stored:
  - `gh workflow run schedule-sync -f mode=history -f league=nhl -f from=202610 -f to=202612`
  - `gh workflow run schedule-sync -f mode=history -f league=nba -f from=202610 -f to=202612`
  - `gh workflow run schedule-sync -f mode=history -f league=ncaam -f from=202611 -f to=202612` (and `ncaaw`)
  - `gh workflow run schedule-sync -f mode=history -f league=ncaaf -f season=2026`
  - `gh workflow run schedule-sync -f mode=history -f league=ucl -f from=202609 -f to=202612` (and `uel`; knockout games can go to extra time)
  - `gh workflow run schedule-sync -f mode=history -f league=mls -f from=202610 -f to=202612` (playoffs)
  - `gh workflow run schedule-sync -f mode=history -f league=mlb -f from=202603 -f to=202610` and `-f league=wnba -f from=202605 -f to=202610` (last season: extra innings and overtime)

  League soccer (Premier League and the rest) has no extra time, so it is left out. Check afterwards on `GET /api/sports/team-games` or a game's facts: a result past regular time carries `finalDetail`.

- **In the home chat (P46).** A game returned by `get_league_schedule` carries the same text as `shownOn`, under the same rule (not once the game is final). The prompt has the chat call it the United States listing and say there is none when it is missing, never guess a channel.

## Finding a team

A list of twelve or more games gets a "Find a team" box (college
basketball has more than a hundred games on a Saturday). It matches the
start of any word of a team's name, or its abbreviation, without case or
accents, and every word typed must fit the same team. It filters the
games already on the page; nothing is asked of the server.

## Back to the current step (P25)

A schedule page opens on today's games, this week, the current matchday or round, or, for a league on a break, where play resumes. After stepping away from that step, a button beside the arrows leads back to it. It says "Today", "This week", "Current matchday" or "Current round" when that step holds the present moment, "Next games" when it is ahead of now, and "Latest games" when the stored steps have all passed. It is not shown on the opening step itself. Client only.

## The national poll in college standings (P28)

A college league's standings open on its national poll, ahead of the conference tables: "AP Top 25 (Week 6)" for men's and women's basketball, and for football the playoff committee's ranking once it is published (the AP poll before that).

- **Source.** One more call in the standings pass, to the feed's rankings for the league (`/apis/site/v2/sports/<providerKey>/rankings`). The first poll the feed lists with any teams is used, named with its week.
- **Stored** as the first group of the league's row in `league_standings`, marked `kind: "ranking"`. No migration: the groups are already stored as JSON. Places 1 to 25 only; two teams tied on a place both stay. Each row has the team's current record, taken from its conference table when the team is found there by its full name (P37); the poll's own record, which is the one on the day of the poll, is kept only for a team not found. The place the team held in the poll before is stored (`previousRank`) and shown in the poll's last column, "Last" (P29): the earlier place, or "NR" for a team that was not ranked then. The poll has its own columns, so when a search lists a team's line in the poll next to its line in a conference, each table keeps its own.
- **If the call fails** the conference tables are stored without the poll, the run names the league in `noRanking`, and the next run adds it back.
- **Shown** as the table the standings open on, with place, team, wins and losses. The conference list, the team search and a team's games work on it as on any table.
- **Never a team's own line.** A game's facts card takes a team's record from its conference table, never from the poll.
- **On a game's facts card (P32).** A ranked team's line opens with its place in the stored poll and the poll's name: "No. 6 in AP Top 25 (Week 6) · Big Ten Conference · 9-1". The place is matched by the team's full name. An unranked team's line is unchanged. The card follows the same rules as the table place: only for a game not yet over, in the stored table's season, from a table read in the last three days.
- **In a conference table (P38).** A ranked team's row carries its place in the poll before its name, the way a game row does: "2 Purdue Boilermakers". Matched by the team's full name from the poll stored with the same standings. Client only.
- Facts only: a place in a poll, never a chance of winning.
- **In the home chat (P31).** `get_league_standings` for a college league with no `group` or `team` returns the poll (with every table's name, as before). With `team` it returns that team's one line from the poll and the whole of its conference table, so the answer stays under the 40 team cap. A poll comes back marked `kind: "ranking"`, and the prompt tells the chat to name the poll and its week and never call a place in it a conference place. The logged-in Sports Agent does not have this read.
- **Short names (P41).** `group` in `get_league_standings` also finds a table by its initials ("ACC", "MAC") and by "SEC", not only by words in its name.

## Opening dates

Between seasons the daily pass looks up to seven months ahead in the feed
for the next season's first game that is not an exhibition. That date is
shown as "Expected to open … Date not confirmed."

A date is shown as confirmed only when it is listed in
`server/src/lib/schedule/official-dates.ts`, and it is listed there only
after someone read it on the league's own site. To confirm one:

1. Read the date on the league's own site. A news report does not count,
   and neither does a schedule the league itself calls preliminary.
2. Add an entry: league id, season name, first game's start in UTC, the
   page, and the day it was read.
3. Say in the pull request where it was read.

When the feed names the same day, the feed's kickoff time is kept. When
the feed has no date or a different one, the announced date is shown. An
entry stops applying by itself once its date has passed.

State on 2026-12-14:

| League  | Next opening                     | Status                                                                                 |
| ------- | -------------------------------- | -------------------------------------------------------------------------------------- |
| MLS     | Friday 19 February 2027          | Confirmed on mlssoccer.com                                                             |
| Liga MX | Friday 8 January 2027 (Clausura) | Confirmed on ligamx.net                                                                |
| MLB     | 24 March 2027 in the feed        | Not confirmed: mlb.com refused the read, and the labor agreement expired on 2026-12-01 |
| WNBA    | none in the feed                 | Not announced on wnba.com. 7 May 2027 is a news report only                            |

## Adding a league

1. Add it to `LEAGUE_REGISTRY` with its provider path, how its games are
   fetched, how its teams are keyed and its usual gap between games.
2. Run the hand sync for that league and read `/api/sports/leagues?league=<id>`.
3. Add it to the client's list (`client/src/features/markets/sports.ts`,
   or `SOCCER_LEAGUES` for a soccer competition).

It needs no migration. It gets a schedule and no market.

## Known limits

- **Source.** The schedule feed is ESPN's public scoreboard: unofficial,
  no service agreement, commercial rights unverified. A league whose feed
  stops answering reads as "not available" after three days and does not
  affect the others.
- **Date ranges.** The feed refused `dates=YYYYMMDD-YYYYMMDD` on every
  league on 2026-12-13. This sync uses months and single days. The NFL
  live-sync's `?dates=` backfill is not affected: its feed adapter has
  split a range into single days since 2026-09-30 (`expandDateRange`).
- **History.** Only what has been fetched is stored, so pages offer only
  those dates. Earlier dates need a history run (see Past games).
- **College football page size.** That feed answers a request for more
  than about 500 games with 25, so its registry entry asks for 400.
- **Matchweek numbers.** The feed does not carry them for domestic
  soccer, so matchdays are named by their dates.
- **Trading rules.** The spec's "freeze at the scheduled start" conflicts
  with D-103 (trade in play, close on final). D-103 stands; no schedule
  league has a market for the question to apply to.

## Home page and combos (owner, 2026-12-14)

- **Today's League Matches.** "Today in other leagues" is renamed and moved to the top of the home page, under the prompt cards. It now lists every league with a game today, the NFL included (`GET /api/sports/today` counts every registry league; the NFL row opens its markets). It says "Markets on NFL games. Other leagues are schedules only." when both kinds are listed. The home chat reads the same counts with `get_today_across_leagues` (P90; `research-chat.ts` only).
- **Featured Matchup.** The NFL board on the home page is replaced by one game a day from any league (`GET /api/sports/featured?from=<ms>`, `lib/schedule/featured.ts`, database only). Games still to come or being played are scored by what is stored about them, in the owner's order: nationally televised in the Eastern evening (when one exists, only those are considered), then championship and playoff games (the feed's event name), games inside one division or conference (the stored standings: in a league whose conference tables carry a division, NBA, NHL and MLB, only the same division counts (P89); the nearest the data comes to a rivalry, and said as "Both in the <group>"), ranked teams (a national poll, or the top of a table), and trading on Mantua's own market when it has had at least 5 fills in a day. The owner's league order comes first (2026-12-14, P91: "If its Sunday, Monday or Thursday a NFL should always be the individual matchup shown during football season, and then a NBA game should be the individual matchup shown during basketbal season"): on a Sunday, Monday or Thursday (the reader's day, Eastern) with an NFL game still to come or being played, only NFL games are considered; otherwise, with an NBA game that day, only NBA games; otherwise every league. A game on the day is what "in season" means. The scoring above picks the game inside that league (`LEAGUE_FIRST` in `featured.ts`). Apart from that order no league is preferred by name and no matchup is written in. Ties go to more national networks, then the later start. The card says why the game was chosen and opens it: its market for a league with markets, otherwise its schedule with the game in view (`scheduleLeague` on the market route). The NFL's games come from its market pipeline, which stores no TV listing, so the daily schedule pass sets only the `broadcast` column on NFL games already stored, from the ESPN week it already reads (P89): no row is created and no other column is written. Hidden when there is no game to feature. The home chat reads the same pick with `get_featured_matchup` (P88; `research-chat.ts` only, never the Sports Agent), told it is not a forecast. Each team carries its record from the stored table when there is one (P85). Facts only.
- **Combos.** The Combos card left the home page. A compact, full-width "Build a combo across today's games" button sits directly above the Buy/Sell ticket on a league's market page (on phones, where the ticket is a sheet, at the top of the page) and opens the Combo Builder. Combo legs must all be on one Eastern calendar day (`not_same_day`) and in games not yet started (`leg_started`); closed, finished and unpriced legs were already refused. The builder says so before any price when the picked legs are on different days, naming the days (P86). It also marks a saved leg whose game has started since it was picked, and says to remove it (P87). Legs may come from any league with markets; today that is the NFL only, and no market opens for another league without the owner's decision. A single market still trades in play (D-103).

## Today in other leagues (home page)

Under the NFL board the home page lists the other leagues with a game on
the reader's day. College basketball is one row and soccer is one row, as
in the navigation. Each row shows the number of games and one line on
where the day stands (live now, the next start, or all finished), and
opens that league's schedule. Counts and times only: no teams, scores,
prices or forecasts. With nothing to show (no games, a failed read, the
first load) the section is not drawn.

- Read: `GET /api/sports/today?from=<ms>`, where `from` is the start of
  the reader's local day. It must fall on a quarter hour and within two
  days of now, or the route answers 400. One grouped statement over the
  stored games, cached for a minute; never a feed call.
- The window is 24 hours from `from`, so on a clock-change day it is an
  hour off the local day.
- Postponed and cancelled games are not counted. A game left "in progress"
  more than 12 hours after its start is not counted as live.
- Code: `server/src/lib/schedule/today.ts`, `routes/sports-today.ts`,
  `client/src/features/markets/schedule/TodayOtherLeagues.tsx`.

## Asking the chat

The home page chat ("Ask Mantua") can answer schedule questions about every
league here except the NFL, which keeps its own tools. It has one read,
`get_league_schedule`, served from the stored games (no feed call):

- Input: a league id, and optionally a team, an opponent and Eastern
  `from`/`to` days. With no dates it covers today and the next two days, or
  for a team the last 30 days and the next 30. One call covers at most 120
  days and returns at most 40 games (`truncated` says when more matched).
- Output: each game's Eastern start, teams, status and score, plus the
  league's season state, its next game and, between seasons, the next
  opening and whether the league has confirmed it.
- Facts only. Nothing in the result is a probability, and the chat's rules
  tell it never to give a probability, odds, a pick, a lean or an edge for
  these leagues. Asked who will win, it says Mantua has no market or model
  for that league yet. This follows the owner's "facts only, no odds" call
  of 2026-12-14. D-183 (2026-12-15) replaces that call: these leagues are
  to get markets, in phases. Until the chat phase lands, this read is
  unchanged.
- Not stored, so the chat says so: player news, injuries and standings for
  these leagues.

The logged-in Sports Agent (`agent-chat.ts`) does not have this read yet.
The code is `server/src/lib/schedule/chat-schedule.ts`; the rule is in the
system prompt in `server/src/lib/research-chat.ts`.

**College rankings in the chat (P27).** A college game returned by `get_league_schedule` carries `homeRank` and `awayRank` (1 to 25) for a ranked side, and the tool takes `ranked: true` to return only the games with a ranked side, so a question like "which ranked teams play tonight" fits in the 40 games a call returns. The prompt tells the chat to quote a ranking as a ranking and never turn it into a chance of winning. The logged-in Sports Agent does not have this read.

**One conference's games in the chat (P40).** `get_league_schedule` takes `conference`, a conference name or part of one. The games are cut to those with a side in a matching conference table of the league's stored standings (full team name, as the games page does in P36), and the answer names the tables used as `conferences`. A table's initials ("ACC") and "SEC" also match. A name that matches no table is an error that lists the league's conference names. Home chat only; no extra feed call.

## Last season's results (between seasons)

A league between seasons still says when it is back. When finished games
from the season just played are stored, the page also offers "See last
season's results": the same game cards, opening on the season's last day,
with the same step control to go back. A finished game no longer carries
the "Market pending" mark, on any page.

The steps come from the stored games, not from the feed's calendar:
between seasons the feed moves on to next season's calendar (MLB's did by
December 2026) while the page still wants the last one. A single-league
read of `/api/sports/leagues` in the offseason carries `pastGameDays`: the
days with a finished game in the last 400 days, cut at the first gap of
two months walking back, which leaves the season just played without the
tail of the one before.

Past seasons are loaded with the `schedule-sync` workflow's `history`
mode (see "Past games"). The 2026 WNBA and MLB seasons were loaded on
2026-12-14.

### Calendars that list the days without games

Baseball plays nearly every day, so its feed's calendar lists the days
WITHOUT a game and flags it (`calendarIsWhitelist: false`). The parser
reads the flag and turns the list into the game days between the feed's
`calendarStartDate` and `calendarEndDate`. Before 2026-12-14 those off
days were read as the game days, so MLB's page would have offered about
two dozen wrong dates in season.

## Standings (P12)

The owner chose this on 2026-12-14: store each schedule league's standings, show them on the league page, and let the home chat quote them. Facts only.

**Where they come from.** ESPN's standings feed, `/apis/v2/sports/<providerKey>/standings`, one call per league. The daily sync (10:15 UTC) makes these 15 calls after the schedule pass; a full pass took about one second in testing. A league that fails, or whose feed has no table, keeps the table already stored and never stops the others, and the standings pass never changes the daily sync's own status. The pass can also be run on its own: `GET /api/cron/schedule-sync?mode=standings[&league=<id>]`, or the `schedule-sync` workflow with mode `standings`.

**What is stored.** Table `league_standings` (migration 0065, additive): one row per league with the season the feed names, the time the feed answered, and the tables as JSON. Per team: place, name, abbreviation, record, played, wins, losses, draws, overtime losses, points (hockey and soccer only), win percentage, games behind, point or goal difference and streak. The feed's playoff and clinch percentages are not stored. All 15 leagues together are about 67 KB.

**Reading rules** (`server/src/lib/schedule/standings.ts`):

- The tables are the feed's nodes that carry entries: two conferences for the NBA, WNBA, NHL, MLS and MLB (its two leagues), one table for the European leagues, Liga MX and the Champions League, 12 conferences for college football and 32 for college basketball.
- College feeds repeat stat names for home, road and conference splits, so each stat is read at its first occurrence, which is the overall one.
- College football's feed gives wins but no losses; they are read from the record ("11-2"). Soccer's record is wins, draws, losses, so it is never read that way.
- Order is the feed's own place when every team in a table has a different one. College feeds give every team the same seed, so those tables are ordered by share of games won, then wins, then point difference. That is a plain ordering of the stored record, not the conference's official tiebreak.
- Between seasons the table is last season's final one (WNBA and MLB now); the season label says which.

**On the page.** A schedule league's page has a Games or Standings switch. Standings shows the season, the day the table was read, and each table with the sport's own columns: wins, losses, win percentage, games behind and streak; games played, wins, losses, overtime losses and points for hockey; played, wins, draws, losses, goal difference and points for soccer. A league with more than three tables shows one at a time, picked from a list. On a phone the streak and goal difference columns are left out. Served by `GET /api/sports/standings?league=<id>` from the database only (5 minute cache); the NFL is not served there.

**In the chat.** The home chat has `get_league_standings` (league, optional group, optional team; at most 40 teams a call; a league with many tables returns only their names until narrowed). The prompt tells it to quote the figures, say which season and when the table was updated, and never turn a place in the table into a chance of winning. The logged-in Sports Agent does not have this read.

**On a game's facts card (P13).** When a card is opened, each side's line from the stored table is shown under its name: "2nd of 15 in Eastern Conference · 17-8", for soccer "12th of 20 · 20 points", for hockey the record with its points. College teams show their conference and record but no place, because the stored order there is not the conference's official one. The card also says which day the table is from. The line is shown only when all of these hold (`standingApplies`): the game is not finished, the table was read in the last three days, the table's season is the one the league's row describes, and the game falls inside that season. So a finished game never shows today's table, and between seasons next season's opener does not show last season's places. A team is matched by its full name, or by its abbreviation only when one team in the league has it. It is a fact from the table, not a forecast.

**Division tables (P20).** The NBA, NHL and MLB split each conference (for baseball, each league) into divisions. For those three the standings pass makes a second feed call a league (`?level=3`, the same feed one level down) and stores, on each team's row, its division and its games behind the division's leader. Nothing else in the stored table changes: the conference tables, their order and the line on a game's facts card are as before, and no migration is needed because the rows are JSON.

- All or nothing: the divisions are stored only when every team in the league has one and every conference holds at least two. Otherwise the tables are stored without them.
- When the second call fails, the conference tables are still stored, without divisions, and the run's answer names the league under `noDivisions`. The next run adds them back.
- On the page a league with stored divisions has a Conference or Division switch (League or Division for baseball). Division shows every division table at once, conferences in their order and each one's divisions by name. A division's order is its teams' order in the conference table, numbered from 1, and the games behind column counts from the division's leader. The team search, a team's games under its row and the jump to a game's card work the same in both views.
- The home chat's standings read returns the two new fields with each row; its groups are still the conferences.

**Not done.** Official tiebreak order for college conferences.

**A team's games from the table (P14).** A team's name in the standings is a button. It opens, under the team's row, its five latest stored results and its next five stored games ("vs New York Knicks, Dec 16, 7:30 PM", in the reader's own time; a game in play or postponed says so instead of a time). One row is open at a time. The read is `GET /api/sports/team-games?league=<id>&team=<name>&abbr=<abbr>` (`lib/schedule/team-games.ts`, `team-games-store.ts`): database only, schedule leagues only, cached at the edge for five minutes. The team is matched the same way as on the facts card: by its full name, or by its abbreviation only when one team in the league has it. A team with no stored games (for example a club whose league's past games were never loaded) reads "No games are stored for this team yet". A scheduled game more than twelve hours past its start is left out, because the feed never closed it. Scores and dates only: no price, no forecast.

**From a team's next game to its card (P15).** In a team's list, a next game is a button when the schedule has a step that covers its start (`periodAt` in `periods.ts`), and the league is in season. It switches the page back to Games on that step, brings the game's card into view with an outline, and opens its details. Stepping to another day lets go of the picked game. A game outside the stored dates, or between two rounds, stays plain text, so the page never jumps to a step it cannot show. Client only: no new read.

**Results too (P16).** Each result in a team's list now carries its game's id (`providerEventId` on `team-games` results), so a result is a button under the same rule: it opens the card of the game it is from when the schedule has a step for that day. Between seasons nothing is a button.

## Games with no time announced (P17)

The feed lists some games before their time is set (spring training, late rounds). It marks them (`timeValid: false`) and stamps them at midnight US Eastern of their day. Until P17 the pages showed that stamp as a 12:00 AM start.

- `events.time_tbd` (migration 0067, one nullable column) holds the feed's mark. Only the schedule sync writes it; it is true only for a game still to be played.
- A card reads "Time to be announced" in place of a clock time, and is listed under its day on the feed's clock, so a reader west of Eastern does not see it a day early.
- A team's list in the standings reads "vs Boston Red Sox, Feb 20, time to be announced".
- The home chat's schedule tool gives the day and "time not announced" in place of a time.
- When the feed later announces the time on the same day, that is not logged as a reschedule, so the card does not say "Time changed".
- Rows stored before this deploy get the mark the next time the sync reads their dates.

## Finding a team in the standings (P19)

A league with at least twenty teams in its stored tables has a "Find a team" box above them (`findTeams` in `standings.ts`). It looks in every table, so a college team is found without knowing its conference. Each team found stays under its own table's name with its own place, and still opens its games. Matching is the same as the search on a day's games: every word typed must start a word of the team's name or be the start of its abbreviation. At most 25 teams are listed, and the page says when the list was cut. Client only: no new read.

## Europa League (P21)

The Europa League (`uel`, feed `soccer/uefa.europa`) is a sixteenth registry league, set up exactly like the Champions League: a soccer competition stepped by round, teams keyed by the feed's team id, schedule only. It is listed under Soccer after the Champions League.

- Nothing else was needed: the daily and live passes, standings (one table of 36), a team's games, the facts card and the home chat's reads all work from the registry entry. Its `leagues` row is created on the first sync with `coverage = "schedule"`, so no market cron lists it.
- No market, price or forecast. It is not in any market list.
- The daily pass stores games from the current month on. Earlier rounds of a season already under way come from one hand-run history load (`mode=history`, `from` and `to` as `YYYYMM`).

## College rankings on a game (P23)

A college game's row shows each ranked side's national ranking before its name, as a small number ("4 Indiana Hoosiers"). It applies to `ncaaf`, `ncaam` and `ncaaw` only.

- **Source.** The schedule feed's `curatedRank.current` on each side of a game. It is the feed's own choice of poll (the AP Top 25, and for football the playoff committee's ranking once that is published), so the page calls it a ranking and names no poll.
- **Reading rule.** Only a whole number from 1 to 25 counts. The feed gives an unranked side 99, which is stored as no ranking.
- **Stored** on the game: `events.home_rank` and `events.away_rank` (migration 0068, two nullable columns, no backfill). The sync writes what the feed says each time, so a game still to be played follows the weekly poll, and a finished game keeps the ranking the feed last gave for it.
- **Served** as `rank` on a side in `GET /api/sports/slate`. Not on the facts card, the standings or the chat.
- It is a fact about the game, not a forecast: no probability or pick is derived from it.

**In a team's next games (P34).** The list a standings row opens names a ranked opponent with its ranking for that game: "vs No. 6 Duke Blue Devils, Dec 16, 7:30 PM". `GET /api/sports/team-games` sends it as `opponentRank` on an upcoming game, from the same stored columns, only when it is 1 to 25. Results are unchanged.

## Ranked teams only (P24)

On a college league's long list of games (twelve or more, the same length that brings the team search), a "Ranked teams" button cuts the list to the games where either side is ranked. It is offered only when the list has both ranked and unranked games, it works together with the team search, and the count line says how many of the games are shown. It filters what the page already has: no extra request.

## One conference's games (P36)

On a long college day (12 games or more) with games from more than one conference, a list next to the search offers "All conferences" and each conference that has a game that day, in the standings' order. Picking one leaves the games where either side is in that conference.

- **Source.** The league's stored standings (`GET /api/sports/standings`), read by the games page only for a college league. A team belongs to the conference whose table has its full name. The national poll is not a conference.
- A school outside the top division has no conference table, so its game shows only under the opponent's conference or "All conferences".
- It works together with the team search and "Ranked teams", and the count line ("1 of 14 games") shows while any of them is on.
- A league with fewer than four tables (the professional leagues) has no such list.
- Client only: no server change and no migration.

## Checking what the pages serve (P44)

A read-only audit of the schedule leagues, for after a deploy or when something looks off:

```
npm run schedule:audit -w @mantua/server
```

or the `schedule-audit` workflow, which is started by hand. It reads the public answers the pages themselves use (`/api/sports/leagues`, `/slate` for the last four days and the next three, `/standings`), so it needs no secret and no database, and it writes nothing. `SCHEDULE_AUDIT_BASE` points it at another site; the default is production.

It prints one line a league and exits 1 when it finds any of these (`server/src/lib/schedule/audit.ts`):

- a league in season with no next game, or one whose next game is more than six hours in the past;
- a league not updated for more than 30 hours;
- a game that started more than eight hours ago and is still scheduled or in progress;
- a final without a score;
- a game listed twice (the same feed id, or the same two teams at the same start);
- standings stored with no table, or with an empty table.

A postponed or cancelled game is not a finding, and neither is a league between seasons with no next game.

Since P61 it also checks the marks a game carries against the page's own rules: no TV listing on a finished game, a ranking only from 1 to 25, and a "time changed" note only on a game still to be played. Since P62 it checks each standings table's rows as well: every row names a team, no team is in one table twice, and every row has a place. Since P63 it checks a season's dates against its status: a league in season whose season end has passed, and a league between seasons still showing an opening date that has passed. A league between seasons with no opening announced is not a finding. Since P67 it also reports a game that is not being played but still says where a live game stands (P65's status), which would mean the page's rule for it broke.

## Paper trading by team name (D-183, phase 8)

"Paper trade Liverpool with $20" now finds the game in any league. The
agent's `mantua_paper_trade` tries the NFL catalog first, as before; a
name it does not know is looked up in every other league's stored games
in play or due in the next three weeks (`lib/schedule/team-game.ts`), or
in the one league the agent passes as `league`.

- A query must be whole words of the team's name ("Celtics", "Manchester
  City"), so a fragment never picks a team by accident.
- A name that fits more than one team ("Panthers": NHL and college
  football) is refused with the teams it fits; the agent asks, never
  guesses.
- `outcomeIndex: 2` with a team is the Draw of that team's game. Only a
  soccer game has one; an NFL or NBA game is refused.
- The tool's description changed, so the agent's model version is new
  again (D-183, decision 4).

## The agent's baskets and combos with the Draw (D-183, phase 9)

- **Named legs.** A basket or a combo the user names may hold a soccer
  game's Draw (`outcomeIndex: 2`), as the combo ticket on the page
  already could (phase 5a). The basket card names an unlabelled Draw leg
  "Draw".
- **Proposals.** With no legs named, the agent proposes legs by edge:
  the consensus against the pool price. The NFL's consensus is its
  provider line, as before. Every other league's is now its stored
  sportsbook line, the one its markets opened from, while the game is
  still to be played (`consensusBpsFor` in
  `lib/combos/combo-agent-read.ts`). A Draw leg's consensus is the line's
  own Draw number, so it is ranked like a team's. Before this, no other
  league's leg had a consensus, so none was ever proposed. One leg per
  game, and the user's allowed leagues, still apply.
- The tool descriptions changed, so the agent's model version is new
  again (D-183, decision 4).

## Polymarket and Kalshi for every league (D-183, phase 10)

`mantua_prediction_market_prices` now reads every league, not only the NFL. A call naming a league other than the NFL goes to `server/src/lib/schedule/venue-prices.ts`; the NFL keeps its own reader unchanged. Both the Sports Agent and the home chat take it.

- **Where the prices come from.** Polymarket's public Gamma API, by each league's series id from its `/sports` list, and Kalshi's public trade API, by each league's game series (`KXNBAGAME`, `KXEPLGAME` and so on). The table is `VENUE_SOURCES` in `venue-games.ts`, checked against both APIs on 2026-12-15. Neither needs a key or a payment. Each league's read is cached for a minute.
- **Matching.** The venues name teams their own way: Polymarket by nickname, school or club ("Cavaliers", "Kennesaw State", "Brentford FC"), Kalshi by city or club ("Sacramento", "Los Angeles L", "Manchester City"). A venue game matches a stored game only when both teams' names fit and the time agrees: Polymarket's start within three hours, or Kalshi's Eastern date. A name fits when its words are the start or the end of the stored name. Club words such as FC are ignored, and a one-letter last word stands for an initial ("Los Angeles L" is the Lakers, not the Clippers). The middle of a name never fits, so "Illinois" is not "Northern Illinois". A game whose names fit both ways round is skipped. A game no venue matches is listed as unmatched, never given a price.
- **Soccer.** Both venues list three markets for a soccer game: each team to win and the draw ("Draw (…)" on Polymarket, "Tie" on Kalshi). The row gives the favourite as before and adds `draw`, each venue's Draw beside the stored sportsbook Draw line. The card shows it as a second row under the game.
- **The book line.** This is the sportsbook line stored for the same side, pregame only. Once a game is in play there is no book to compare, and the venues' prices are shown but not compared.
- **No Mantua estimate.** No Mantua model covers these leagues, so the result says to give none. Nothing here is an executable Mantua price, and paper fills are unchanged.
- A Kalshi book wider than ten cents with no trades is a placeholder, not a price. A game with such a side is left out.

Checked live on 2026-12-15 with the real readers: NBA, NHL, men's college basketball, the Premier League, Serie A and La Liga all came back priced on both venues, and the soccer leagues carried the Draw on both. Leagues between seasons (WNBA, MLB) list no games.

## Parity audit (D-183, after phase 10)

Checked on 2026-12-15 against the spec's acceptance list (`mantua_multisport_market_parity.md`), with every user-facing place that still names the NFL alone.

**Done in every league.** The league page and the matchup page reuse the NFL's, with the same layout and controls (phases 4a and 4b). Real trades are ready behind the owner's switch (phases 1 to 4a). Paper trades, including by team name, came in phases 5a and 8. Combos and the agent's baskets, with the Draw, came in phases 5a and 9. Discover, past markets and the live glance came in phase 5b. Research and the Sports Agent came in phase 6. Alerts came in phase 7. Polymarket and Kalshi prices in the agent and the home chat came in phase 10. Settlement and positions use each market's own outcome (phases 2, 3 and 4b). Unavailable, closed and offseason games keep the existing states, since a market opens only from a sportsbook line. Per-league browser tests are in `client/e2e/parity-leagues.spec.ts`. The NFL suites pass unchanged.

**Not applicable.** Mantua's forecast, calibration, probability gaps, the Mantua score and the slate intelligence rest on the NFL model. No other league has one (D-163), so none of them is offered there. That is by design, not a gap.

**Still NFL only:** nothing on the spec's list. Game weather came in phase 13, paper trading in play in phase 12 and the Compare page in phase 11.

Social posts are NFL only as well, and the owner set social aside on 2026-11-29. Soccer settled past regular time still waits for a person (phase 3), because the 90-minute score is not stored.

## The Compare page for every league (D-183, phase 11)

The Compare page (`/api/markets/aggregate`) now covers every league. Its rows are the same Mantua, Polymarket and Kalshi rows, with price, fee, cost for a stake, book, liquidity and history.

- **Where a search looks.** A search with no league tries the NFL first, as before. If the NFL has no match, it tries every other league's games in play or due in the next three weeks (`lib/aggregator/schedule.ts`, reads in `schedule-db.ts`). A league in the request (`league=epl`) reads that league only. A market page's "Compare this game on Polymarket and Kalshi" link now appears in every league and passes its league.
- **Matching.** Games are matched to Polymarket and Kalshi by phase 10's readers: both teams' names and the game's time. An unmatched platform shows "no market found", never another game's price.
- **The Draw.** Adding "draw" to a soccer search ("Liverpool Everton draw") prices the Draw (`side=draw`).
  - Mantua's row is the Draw market (outcome 2), and the pool quotes its cost.
  - Polymarket's and Kalshi's rows are each one's own Draw market.
  - A soccer result offers "Price the Draw"; the Draw's result offers a button back to the home team.
  - A two-way game never gets a Draw.
- **History.** Off the NFL, each side's history is read by its own Polymarket token or Kalshi market ticker, kept from the listing, Draw included.
- **Opening Mantua.** Mantua's row opens the game on its own league's page, on the side shown.
- **Kalshi link.** Its listing link is named for the league ("Kalshi's Premier League games").
- **No estimate.** No Mantua estimate is shown off the NFL.
- **Agent and home chat.** `mantua_compare_platforms` takes an optional `league` and searches the same way.
- **Polymarket history, every league, the NFL included.** Polymarket retired the CLOB's `/prices-history`; it answers 410 "CLOB price history has been retired" (seen 2026-12-15). The history chart's Polymarket line had been failing on the NFL too. It now reads the API the 410 names, `data-api.polymarket.com/v2/prices-history?token_id=…&interval=max&bucket_seconds=3600`. `normalisePolymarketHistory` reads its `data: [{timestamp, price}]` shape as well as the old one. Checked live: a Premier League Draw gave 99 hourly points.

## Paper trading in play in every league (D-183, phase 12)

Off the NFL, a paper trade used to price from the stored sportsbook line. That line exists only before the game, so once a game started it could not be paper traded. Every league now falls back to Polymarket and Kalshi, under the NFL's D-182 rules (`lib/paper/paper-external.ts`).

- **Order of prices.** Unchanged: Mantua's pool, then the better of Polymarket and Kalshi, then the sportsbook line (indicative only). Because no Mantua pool is open off the NFL (`SCHEDULE_MARKET_LEAGUES` is off), a game with a matched venue market now fills at that venue before the game as well as in play. This is the same as the NFL.
- **Reading and matching.** `readPaperVenues` reads phase 10's per-league lists (`readScheduleVenues`, one-minute cache) and matches by both teams' names and the time (`matchScheduleVenueGame`). `validateExternalMatch` repeats each check as its own refusal:
  - both names must fit;
  - Polymarket's start must be within three hours, or Kalshi's Eastern date must match;
  - the venue's game state must agree with Mantua's;
  - the price must be read within two minutes.
- **Settlement.** A league other than the NFL must carry the `sport_rule` settlement: the side wins by its sport's own rule, which is the rule Mantua's paper settlement uses. For soccer that is the result after regular time, with the Draw as its own market. The NFL keeps `winner_tie_half`, and each league refuses the other's rule.
- **The Draw.** A soccer game's Draw fills at each venue's own Draw ask or bid. A venue game with no Draw market says so. A two-way game never offers a Draw.
- **Positions.** A position priced at a venue is marked and closed at that same market only, the Draw included. A position opened at the sportsbook line before this change keeps that source: it is never priced from a venue, as before.

## Game weather in every league (D-183, phase 13)

The owner chose the US-only source on 2026-12-15: the US National Weather Service, as for the NFL, with no new paid or commercial-licence source. So weather reaches a schedule league's game in its Research section, the Sports Agent and the home chat (`lib/weather/game-weather.ts`, `scheduleGameWeather`).

- **Where the game is.** The schedule feed's venue address (city, state, country) is stored on the game (migration 0076: `events.venue_city`, `venue_state`, `venue_country`; written by the schedule sync and kept once stored). Rows synced before this have none until their next sync.
- **The city's point.** It comes from the US Census Bureau's 2024 Gazetteer places file (public domain), compiled into `lib/weather/us-places-data.ts` by `src/scripts/build-us-places.ts`: about 32,000 places. State names and codes both work. "Saint" and "St." are the same place, and New York's boroughs are New York (`lib/weather/places.ts`). A city not found is "No location on file", never a guess.
- **What a game shows:**
  - basketball and hockey: always indoors;
  - a venue the feed marks indoors: indoors;
  - a game outside the United States: "Mantua's forecast source covers games in the United States only" (European and Mexican soccer, Canadian venues);
  - otherwise the forecast over the game's hours: two for soccer, three and a half for baseball and football. The NFL's fixed thresholds set the flags.
- **Roofs.** The feed gives no roof type beyond its indoor flag, so a venue is described as "not listed as indoors", never as a known roof.
- **Agent and app.** The agent relays the weather in one sentence and names any flags. Off the NFL it does not say how they bear on the result. The market page's Research shows "Weather: …". As in the NFL it is context only, never a number on the game.

Checked live on 2026-12-15: the feed's addresses parsed for college football, MLS and the Premier League, and forecasts were read for Montgomery, Alabama and Chicago.

## Final parity audit (D-183, 2026-12-15, after phase 13)

The audit checked the spec's ten acceptance criteria, every remaining NFL-only branch in the server and client code, and live data. The live checks covered production's slate for all 17 leagues, Polymarket's and Kalshi's lists for the 16 other leagues, and ESPN's venue addresses. It covers phases 1 to 13, including the open PRs #445 to #447.

**Acceptance criteria**

| Criterion                                   | State                                                                                                                                                                                                             |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Any sport shows the NFL's market experience | Yes. The same league and matchup pages (phases 4a and 4b). Production serves all 17 leagues.                                                                                                                      |
| Matchup layout and controls                 | Yes. Per-league browser tests in `parity-leagues.spec.ts`.                                                                                                                                                        |
| Real trades                                 | **Built, off.** No Mantua market exists outside the NFL until the owner sets `SCHEDULE_MARKET_LEAGUES`. Each market seeds `MARKET_SEED_USDC` of the operator's money. Not yet exercised on chain outside the NFL. |
| Paper trades                                | Yes in every league: Mantua's pool, then Polymarket or Kalshi (before and during a game), then the sportsbook line (phases 5a, 8 and 12).                                                                         |
| Combos                                      | Yes, the Draw included (phases 5a and 9).                                                                                                                                                                         |
| Other NFL features                          | Yes, except the gaps below.                                                                                                                                                                                       |
| Trades, positions and settlement            | Yes, on each market's own outcome. A soccer game that goes past regular time waits for a person, because the 90-minute score is not stored (phase 3).                                                             |
| Unavailable, closed and off-season          | Yes. Off-season and on-break leagues (WNBA, MLB, Ligue 1, Liga MX, Champions League and Europa League on 2026-12-15) show no games, and their venue lists are empty.                                              |
| NFL regression                              | Every suite passes.                                                                                                                                                                                               |
| End-to-end tests per league                 | `parity-leagues.spec.ts`, `parity-markets.spec.ts`, `compare-parity.spec.ts`.                                                                                                                                     |

**Live data on 2026-12-15**

- **Sportsbook lines.** A line, and so a market or a pregame paper price from it, exists only for games ESPN has posted odds for, which is mostly the next day or two. Upcoming games with a line: NBA 2 of 54, NHL 11 of 54, men's college basketball 26 of 373, women's college basketball 1 of 374. Soccer and college football: every listed game.
- **Venue series.** Every Polymarket series id matches Polymarket's own `/sports` list, and every Kalshi series resolves to its league.
- **Venue addresses.** ESPN gave one for every game read in every league.

**Fixed in this audit**

- **League names in the chat and on Discover.**
  - Before: only "nfl" was recognised. "show me nba games" searched Discover for a team called "nba", and "nhl markets" did nothing.
  - Now: every league's abbreviation and name ("premier league", "college football", "champions league"…) opens its league page, or filters Discover by league (`leagueNamed` in `discovery-query.ts`, `extractLeague` in `chat-intent.ts`).
- **Polymarket page cap.** Polymarket listed about 500 open college basketball games, and the reader stopped at 400, so games about a week out went unmatched. The cap is now 800 (`POLY_PAGES` in `venue-prices.ts`).

**Closed after the audit (2026-12-15).** Seven of the eight NFL-only spots the audit found now cover every league:

1. **The Sports Agent's Summary card** (`mantua_compare_markets`, `lib/sports/market-summary.ts`) takes a `league`, and looks for named teams that are not in the NFL in every other league.
   - Another league has no Mantua model, so its rows are rated **Market only**, Thin or No price, never Lean YES or Lean NO.
   - The price column is Mantua's market only. The sportsbook line goes in the rationale.
   - With no league and no team named, the card reads the NFL, as before.
2. **Armed strategies** list and run every league's markets (`lib/schedule/strategy-games.ts`).
   - Each outcome is its own market, priced from its own pool. A soccer game's Draw is never treated as the complement of another side.
   - A price that could not be read is null, so nothing fires on it.
   - Ticks freeze on final or void, or at the 12-hour backstop, as the NFL's do.
   - The close executor now sells a Draw position as the Draw: before, it would have sold outcome 1.
3. **The live push stream** (`/api/stream/live`) accepts any league and reads others from their stored schedule, with pool prices.
   - A schedule page opens the stream only once a game in view has a Mantua market, and polls every 60 seconds otherwise.
   - With `SCHEDULE_MARKET_LEAGUES` off, no extra connections open.
4. **The home chat's slate tool** (`get_sports_slate`) reads every league through the agent's own read (`lib/schedule/market-slates.ts`): the NFL's whole slate, and another league's games that have a market.
5. **A position command with only a team** ("bet on the Celtics") asks `GET /api/sports/team-league`, which reads the database only.
   - The NFL wins when it has a team of that name; otherwise the league whose team plays soonest.
   - The NFL page is still the fallback when nothing is found.
   - Naming a competition ("bet on Arsenal in the champions league") opens that competition inside the sport's page.
6. **Platform status** watches every league that has a Mantua market. A league with no market cannot halt a buy, so it is not watched.
7. **Combo playoff labels** also read other leagues' stored postseason games (`events.season_type`).

Still NFL only: **social posts**, as the owner set them aside on 2026-11-29.

**Not applicable.** Mantua's forecast, calibration, probability gaps, the Mantua score and the slate intelligence rest on the NFL model (D-163).

## Markets on, facts and odds (owner, 2026-12-15)

The owner turned the market switch on for every schedule league: `SCHEDULE_MARKET_LEAGUES=all` on production (Vercel, set 2026-12-15), college included. They accepted the seed float this needs: `MARKET_SEED_USDC` (10 USDC) a market, roughly 700 to 800 markets over the three-day window on a full December slate, about 7,000 USDC out at once and returned as games settle. The cap of `SCHEDULE_MARKETS_PER_RUN` (24) new markets a pass stays.

- **Who calls the opener.** Nothing called `GET /api/cron/schedule-markets` before. A Vercel cron now runs it daily at 10:40 UTC, after the daily schedule sync, and the `schedule-markets` workflow runs it by hand (optionally one league). One pass a day opens at most 24 markets, which is far fewer than a full slate. The cadence that keeps up is a cron-job.org job every 15 minutes, which only the owner can create (same header as the live pass: `Authorization: Bearer <CRON_SECRET>`).
- **Odds on every game.** A game with no market yet shows the sportsbook's line under its teams ("DraftKings line POR 22% DEN 78%", plus the Draw in soccer), from the stored line the slate already served (`referenceLine`). It is the book's moneyline with the vig removed, labelled by its book, not tradable, and gone once the game has a market (the market's own prices show) or is over.
- **Home chat.** `get_league_schedule` gives a game still to be played its `bookLine` (percent, with the book). The prompt lets the assistant quote it as that book's odds and the Mantua market price from `get_sports_slate`. It still never gives Mantua's own probability, a pick, a lean or an edge off the NFL.
- **Models.** The owner chose shadow first (D-163 kept): per-league forecasting models are built and recorded, not shown, until each passes a predeclared promotion test. That work is its own change.
