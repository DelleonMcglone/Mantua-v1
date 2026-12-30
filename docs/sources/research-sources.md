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

| Source                                         | Tier     | Feeds read                                                        | Terms followed                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------- | -------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| US National Weather Service, `api.weather.gov` | official | `/points/{lat},{lon}` and the grid's hourly forecast it points to | Public-domain data, free for any purpose, no key. Every request names the client in its User-Agent, as the service asks. Mantua does not present it as its own or imply endorsement. Since 2026-12-29 the home chat sends its forecast to the model (D-203); the licence text is recorded in `rights-registry.ts`. |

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

## Social posts (owner decision 2026-11-29)

The owner asked for X and Reddit to be searched up to two hours before
each game, with the highest-rated posts quoted in the analysis and linked
to the original. This reverses, for this one use, the 2026-11-23 decision
not to approve the X API. The research agents still do not read either
service: their list above stays at version 1, and posts are never a
finding or an input to a probability.

| Source                        | What is read                                                                         | Cost and access                                                                                                                                                            | Terms followed                                                                                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| X API v2, recent search       | Posts naming both teams, 25+ likes, no reposts or replies; one page of 10 per search | Pay per use: $0.005 per post returned and $0.010 per author, so at most about $0.15 a search. The owner buys credits and sets a spending limit in the X developer console. | Text unmodified; author name and handle shown and linked; the time and "View on X" link to the post; nothing stored; no model training on the content. |
| Reddit Data API, r/nfl search | The week's top posts naming both teams (title, author, score, link)                  | **Needs Reddit's written approval for commercial use before any read**, then an app's client id and secret. Reddit publishes no price.                                     | Title unmodified; username cited; the post linked and marked as from Reddit; nothing stored, so a deleted post disappears with the next read.          |

- **Window.** Scheduled NFL games only. Posts published in the 72 hours
  up to two hours before kickoff; inside the last two hours the same
  cutoff holds, and nothing is read once the game starts.
- **"Highest rated".** Likes on X, score on Reddit; the top three per
  source are kept.
- **Cost control.** One search per source per game per 30 minutes
  (cached in the process). X bills a post once per day however often it
  is returned. The X console's spending limit is the hard cap.
- **Safety.** Post text is written by anyone. It reaches the chat model
  only through the untrusted-data boundary (`agent/untrusted.ts`), which
  flags instruction-like text, and the card links only to `x.com` and
  `www.reddit.com`.
- **Off until connected.** Without `X_API_BEARER_TOKEN`, or the three
  `REDDIT_*` settings, a source is "not connected"; with neither, the chat
  is not offered the tool. Setting them is the owner's step.
- **Not shown.** X's display rules also ask for the author's avatar and
  X's logo; the card shows the name, handle and an "𝕏" mark but no avatar.
  X's rules strongly prefer its own embed; that is the fallback if X asks.

The local Sportradar trial key returned "Authentication Error" on
2026-11-23, so the Sportradar fixtures are built to the documented
payload shape rather than recorded; the owner's production key (or a
renewed trial) is needed before those feeds return data.

## Quarterbacks, head-to-head and the line over time (owner, 2026-11-29)

The owner read "quarterback status is not carried by the feed", "no
recorded head-to-head history" and "no line-movement history" in an
analysis and said these should always be known. No new source was added:
all three come from sources already on the approved list, read by
`server/src/lib/sports/known-facts.ts`.

| Fact                 | Read from                                                                                                                                                                                                             |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Starting quarterback | ESPN's team depth chart (`/apis/site/v2/sports/football/nfl/teams/{team}/depthcharts`), the same public feed as the scoreboard; the team's leading passer in the stored roster when the chart cannot be read.         |
| Head-to-head         | nflverse `games.csv`, every game from 1999 through the 2025 season, compiled into `server/src/lib/sports/h2h-data.ts` by `server/src/scripts/build-h2h.ts`; this season's meetings from Mantua's own finished events. |
| Line over time       | Mantua's own record of the sportsbook line (`market_observations`, kept since 2026-11-02): the first recorded line, the latest, and the line at the time each injury was reported.                                    |

- **Relocated franchises keep one history.** The Raiders' record includes
  their seasons in Oakland, the Chargers' theirs in San Diego and the
  Rams' theirs in St. Louis, and the text says so.
- **What "since the report" means.** For each injury reported while the
  line was on record, the brief states how far the line has moved for
  that player's team since. That is a description. A move after a report
  is not proof the report caused it, and the brief says so.
- **What it is not.** None of these is an input to the probability or a
  claim of an edge. The estimator keeps its own inputs.
- **Limits.** The head-to-head file starts in 1999. The line history
  starts when Mantua first recorded a line for the game, which is not the
  sportsbook's true opener. The depth chart is ESPN's and can lag a
  late change.
- **Refresh.** Re-run `build-h2h.ts` with the new season once a season,
  playoffs included, is complete.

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
