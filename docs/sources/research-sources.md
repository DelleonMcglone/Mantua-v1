# Research sources — Task 030

Status: **APPROVED 2026-11-23 (list version 1).** The owner approved
sources 1 and 2 (Sportradar NFL, nflverse injury reports) and the ESPN
site API "not limited to prototyping"; the owner did not approve the X
API. Research agents read only these three
(`server/src/lib/research/approved.ts`); a fetch to any other host is
refused, and there is no open-web search or scraping.

## Approved list (version 1)

| Source                                     | Tier                                   | Feeds read                                                           | Terms followed                                                                                                                                                                                                                 |
| ------------------------------------------ | -------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sportradar NFL API                         | official                               | Weekly Injuries, Daily Transactions                                  | Licensed (D-102). Key from `SPORTRADAR_API_KEY` in a header only. Stored: metadata, a 20-word excerpt and a content hash.                                                                                                      |
| nflverse injury reports and weekly rosters | official (mirror of the league report) | `injuries_{season}.csv`, `roster_weekly_{season}.csv` (id crosswalk) | Open data, already used by Task 004.                                                                                                                                                                                           |
| ESPN site API                              | established outlet                     | `/news` (headline and description only), `/injuries`                 | Owner decision 2026-11-23: approved for production use, not only prototyping. No contract, so Mantua stores and shows headlines, excerpts of at most 20 words and links, never articles; premium items keep the headline only. |

Not approved: the X API, NFL.com and team sites, Sportradar Editorial,
news aggregators. Adding a source is an owner decision and a new list
version.

## Game weather (owner decision 2026-11-29)

The owner asked for the weather to be factored into every analysis. One
source was added for it, read by its own reader
(`server/src/lib/weather/`), not by the research agents, whose list above
stays at version 1.

| Source                                         | Tier     | Feeds read                                                        | Terms followed                                                                                                                                                                       |
| ---------------------------------------------- | -------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| US National Weather Service, `api.weather.gov` | official | `/points/{lat},{lon}` and the grid's hourly forecast it points to | Public-domain data, free for any purpose, no key. Every request names the client in its User-Agent, as the service asks. Mantua does not present it as its own or imply endorsement. |

- **What is shown:** the forecast for the home stadium from kickoff to
  three and a half hours later (temperature at kickoff, the strongest
  sustained wind, the highest chance of precipitation), or that the
  stadium has a fixed roof. A retractable roof shows the forecast with
  the note that the home team decides on game day.
- **What is not covered:** games outside the United States and other
  neutral sites (the service answers only for US points), and kickoffs
  more than about six days away (the hourly forecast's reach). The
  analysis says so instead of guessing. Wind gusts are not in the hourly
  forecast and are not shown.
- **It is context, not a model input.** The probability Mantua shows is
  the market consensus (D-178), which already reflects public forecasts.
  The labels ("strong wind", "rain likely", "very cold") are fixed
  thresholds. Whether weather adds anything beyond the closing line is a
  separate, offline test.
- **Where the venue comes from:** the ESPN scoreboard's `venue` and
  `neutralSite` fields, kept on each event (migration 0058).

The local Sportradar trial key returned "Authentication Error" on
2026-11-23, so the Sportradar fixtures are built to the documented
payload shape rather than recorded; the owner's production key (or a
renewed trial) is needed before those feeds return data.

## What the agents need

Facts that move NFL win probabilities and are not yet (or not reliably) in
Mantua's structured inputs: injury and game status, inactives, QB starter
changes, lineup and depth-chart moves, suspensions, coaching changes, and
travel or weather disruptions. The most valuable events are late: QB
scratches and status changes between the final injury report and kickoff.

## Candidates compared

| #   | Source                                                                                              | What it gives                                                                                                                   | Timeliness                                                              | Cost                                                                                                         | Terms (storing and showing)                                                                       | Tier                                                         |
| --- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 1   | **Sportradar NFL API** (Weekly Injuries, Daily Transactions, Weekly Depth Charts, Daily Change Log) | Structured status, practice status, estimated return, signings, IR moves, suspensions, depth charts, with Sportradar player ids | Minutes (production TTL 15 min for injuries)                            | Already integrated on a **trial key** (1 QPS, 1,000 requests per 30 days); a production key is a sales quote | Licensed data; we already store it (D-102)                                                        | official                                                     |
| 2   | **nflverse injury reports**                                                                         | Final weekly report status per player, filing time through 2024                                                                 | Weekly, published after the fact                                        | Free, open licence                                                                                           | Already used by Task 004                                                                          | official (mirror of the league report)                       |
| 3   | NFL.com / team-site injury pages and press releases                                                 | The league's own report and team announcements                                                                                  | Fast                                                                    | Free                                                                                                         | NFL terms prohibit systematic retrieval of content to build a database: **would be scraping**     | —                                                            |
| 4   | **X API, pay-per-use**, allowlisted accounts only                                                   | Posts from the 32 official team accounts and named national reporters                                                           | Seconds to minutes: late scratches and QB news usually break here first | About $0.005 per post read, credits bought upfront, 3M reads/month cap                                       | Store post id, author, time and a short excerpt; honour deletions (which map to retractions)      | team accounts: official; named reporters: established outlet |
| 5   | **Licensed player-news feed**: RotoWire API, or SportsDataIO (Rotoworld / RotoBaller Premium News)  | Short written player notes with time, player id and the original reporter credited                                              | Minutes                                                                 | Quote only, priced by use case                                                                               | Licensed for display under contract; terms to be read before signing                              | established outlet                                           |
| 6   | Sportradar Editorial (News, Analysis; AP content)                                                   | Full articles                                                                                                                   | Minutes                                                                 | Quote                                                                                                        | Docs state use is **prohibited for betting clients**; Mantua trades prediction markets            | —                                                            |
| 7   | AP Content API (direct, or via Stats Perform)                                                       | Wire articles                                                                                                                   | Minutes                                                                 | Enterprise quote                                                                                             | Licensed; full-article licence is more than we may store                                          | established outlet                                           |
| 8   | NewsAPI.org, GNews, Mediastack                                                                      | Headlines and links from many outlets                                                                                           | Variable                                                                | NewsAPI commercial use from $449/month                                                                       | Headlines and URLs only below Enterprise, which pushes towards fetching article bodies (scraping) | other                                                        |
| 9   | ESPN site API                                                                                       | Injuries, news                                                                                                                  | Fast                                                                    | Free                                                                                                         | Undocumented, no contract (D-102 keeps it prototyping-only)                                       | —                                                            |

## Recommendation (as proposed; the owner's decisions above supersede it)

Approve a small first list, enough to build and evaluate the agents:

1. **Sportradar NFL API** (official): Weekly Injuries, Daily Transactions,
   Weekly Depth Charts, Daily Change Log. Already licensed and integrated.
   The trial quota (about 33 requests a day) supports the build and fixture
   recording but not continuous monitoring in Task 031; that needs a
   production key, which is the owner's purchase decision.
2. **nflverse injury reports** (official mirror), for replays and the
   timeliness evaluation only. Already used by Task 004.
3. **X API, pay-per-use, allowlisted accounts only**. The owner approves
   the account list: the 32 official team accounts and the league's
   football-operations account (official), plus a short list of named
   national reporters (established outlet). No search outside the list,
   no replies or quote-posts of unlisted accounts. The owner buys the
   credits and adds the keys; expected cost is a few dollars a week
   during the season.
4. **Optional, after a quote**: one licensed player-news feed (RotoWire,
   or SportsDataIO's Rotoworld feed). It adds well-linked player notes
   with the original reporter credited. Not needed to start.

Not recommended: NFL.com and team sites (terms forbid systematic
retrieval), Sportradar Editorial (forbidden for betting clients), news
aggregators (headlines only, and they push towards fetching article
bodies), and ESPN (no contract).

## Reliability tiers

- **official**: the league, a team's own account or release, or a
  licensed official-data distributor (Sportradar).
- **established outlet**: a named national reporter or a licensed
  newsroom feed.
- **other**: anything else on the approved list. None is proposed now.

## Content rules for every source

- Store and show the claim in our own words, a link, and an excerpt well
  under 25 words. Never store or show a full article or full post thread.
- Honour deletions: a deleted post becomes a retraction of its findings.
- Players' public professional status only; no personal information.
- Everything fetched is untrusted data, passed through
  `server/src/lib/agent/untrusted.ts`.

## Owner decisions (2026-11-23)

1. Sources 1 and 2 approved; the X API not approved.
2. ESPN's site API approved for production use, not limited to
   prototyping.
3. A licensed player-news feed and a Sportradar production key: not
   decided.

## References

- Sportradar NFL reference: <https://developer.sportradar.com/football/reference/nfl-overview>
- Sportradar Weekly Injuries: <https://developer.sportradar.com/football/reference/nfl-weekly-injuries>
- Sportradar Daily Transactions: <https://developer.sportradar.com/football/reference/nfl-daily-transactions>
- Sportradar Editorial overview (betting-client restriction): <https://developer.sportradar.com/images-and-editorials/reference/editorial-overview>
- X API pricing: <https://docs.x.com/x-api/getting-started/pricing>
- NFL.com terms: <https://www.nfl.com/legal/terms/>
- RotoWire API quick start: <https://rotowire.readme.io/docs/quick-start>
- SportsDataIO licensing: <https://sportsdata.io/help/data-rights-and-licensing-questions>
- NewsAPI pricing: <https://newsapi.org/pricing>
