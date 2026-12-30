/**
 * The data-source registry: one entry per outside data source Mantua uses
 * or has considered, with its licence, the attribution it asks for, what
 * the repository records about commercial use, and the owner decision
 * that set Mantua's position.
 *
 * Multisport data strategy, P0 (docs/strategy/multisport-data-strategy-plan.md);
 * task 1.1 of docs/strategy/data-sovereignty-gap-analysis.md.
 *
 * Rules this file follows:
 *  - Public access is not a commercial right. A source's `commercial` is
 *    `unverified` unless a licence was read (and `licenceCheck` says where
 *    and when) or a signed decision records the terms.
 *  - Nothing here was invented to fill a column. Where the repository
 *    records no position, the entry says `unverified`, and `notes` says
 *    what is known and from where.
 *  - Changing an entry's `status` or `uses` is an owner decision, except
 *    that engineering may add a `candidate` entry and may mark a source
 *    `approved` for `ingest_store` and `model_training` only when its
 *    licence was read and permits commercial use (see `approvedBy`).
 *
 * `assertUse` is the gate: an ingestion path calls it with its source and
 * use before it fetches anything, and refuses when the registry does not
 * allow it.
 */

/** What Mantua does with a source's data. */
export type DataUse =
  /** Fetch and keep rows in Mantua's database. */
  | "ingest_store"
  /** Fit or evaluate models on it (shadow or offline; never promotion). */
  | "model_training"
  /** Show it, or a value read from it, to users. */
  | "display"
  /** Hand the data itself to a third party. */
  | "redistribute";

/**
 * What the licence or the recorded terms say about commercial use:
 *  - `permitted`: terms read, commercial use allowed without conditions
 *    beyond the plan Mantua pays for or a public-domain grant;
 *  - `permitted_with_conditions`: allowed with conditions (attribution,
 *    share-alike, a use limit), listed in `notes`;
 *  - `not_permitted`: commercial use needs permission Mantua does not hold;
 *  - `unverified`: no licence read, or none published.
 */
export type CommercialStatus =
  | "permitted"
  | "permitted_with_conditions"
  | "not_permitted"
  | "unverified";

/**
 * Where Mantua stands with the source:
 *  - `in_use`: production reads it today;
 *  - `approved`: may be used for `uses`, not yet running in production;
 *  - `candidate`: licence checked or not, nothing built, nothing approved;
 *  - `needs_owner`: blocked on an owner decision (cost, rights or a
 *    contract); see `ownerDecision` and the plan doc's decision list;
 *  - `not_planned`: considered and set aside.
 */
export type SourceStatus = "in_use" | "approved" | "candidate" | "needs_owner" | "not_planned";

export type SourceCost = "free" | "paid_existing" | "paid_needs_approval" | "unknown";

export type SourceKind =
  | "historical_dataset"
  | "sports_data_api"
  | "sportsbook_odds"
  | "prediction_market"
  | "advanced_analytics"
  | "context";

export interface DataSource {
  id: string;
  name: string;
  kind: SourceKind;
  url: string;
  /** Registry league ids (lib/schedule/registry.ts) the source covers. */
  leagues: readonly string[];
  /** SPDX id where there is one, otherwise a short description. */
  licence: string;
  /** How and when the licence was read; null when it was not. */
  licenceCheck: { on: string; how: string } | null;
  /** The credit line the licence or terms ask for, when they ask. */
  attribution: string | null;
  commercial: CommercialStatus;
  status: SourceStatus;
  /** The uses `assertUse` allows. Empty unless status is in_use or approved. */
  uses: readonly DataUse[];
  cost: SourceCost;
  /** Decision-log ids (docs/decisions/v2-open-decisions.md), or the plan
   *  doc's open decision ("OD-n") that would settle the entry. */
  ownerDecision: readonly string[];
  /** Who approved an `approved` entry that no owner decision covers. */
  approvedBy?: string;
  /** Where the data originally comes from, when the source republishes it. */
  upstream?: string;
  notes: string;
}

const SDV_ATTRIBUTION =
  "Data from SportsDataverse (sportsdataverse.org), licensed under CC BY 4.0; originally from ESPN.";
const SDV_CHECK = (repo: string) => ({
  on: "2026-12-15",
  how: `GitHub licence of sportsdataverse/${repo} (CC-BY-4.0, LICENSE file read) and the release notes of the data tag, which name ESPN as the upstream`,
});

export const DATA_SOURCES: readonly DataSource[] = [
  // ── In production today ───────────────────────────────────────────────
  {
    id: "espn-site-api",
    name: "ESPN site API",
    kind: "sports_data_api",
    url: "https://site.api.espn.com/apis/site/v2/sports/",
    leagues: [
      "nfl",
      "nba",
      "wnba",
      "mlb",
      "nhl",
      "ncaaf",
      "ncaam",
      "ncaaw",
      "mls",
      "epl",
      "laliga",
      "bundesliga",
      "seriea",
      "ligue1",
      "ligamx",
      "ucl",
      "uel",
    ],
    licence: "none published; no contract",
    licenceCheck: null,
    attribution: null,
    commercial: "unverified",
    status: "in_use",
    uses: ["ingest_store", "display"],
    cost: "free",
    ownerDecision: ["D-102", "D-168"],
    notes:
      "Every non-NFL schedule, score and standings table, and one book's line per game. The owner approved production use on 2026-11-23 (D-168) without a contract; unofficial endpoints, no SLA. The only source for sixteen leagues.",
  },
  {
    id: "the-odds-api",
    name: "The Odds API",
    kind: "sportsbook_odds",
    url: "https://the-odds-api.com/",
    leagues: ["nfl"],
    licence: "commercial terms of the paid plan",
    licenceCheck: { on: "2026-11-15", how: "docs/audits/2026-11-15-historical-odds-providers.md" },
    attribution: null,
    commercial: "permitted",
    status: "in_use",
    uses: ["ingest_store", "display", "model_training"],
    cost: "paid_existing",
    ownerDecision: ["D-152", "D-204"],
    notes:
      "Historical and hourly NFL moneylines, US and eu regions; the terms permit indefinite storage and training (D-152). Showing it in the app and derived values are allowed by the terms (D-204); resale as a feed is not. Transfer is not recorded. Other leagues need more credits (OD-3).",
  },
  {
    id: "nflverse",
    name: "nflverse data releases",
    kind: "historical_dataset",
    url: "https://github.com/nflverse/nflverse-data",
    leagues: ["nfl"],
    licence: "CC-BY-4.0 (repository); some datasets carry their own terms",
    licenceCheck: {
      on: "2026-12-15",
      how: "GitHub licence of nflverse/nflverse-data (CC-BY-4.0); per-dataset exceptions such as FTN charting not reviewed",
    },
    attribution: "Data from nflverse (nflverse.com), licensed under CC BY 4.0.",
    commercial: "permitted_with_conditions",
    status: "in_use",
    uses: ["ingest_store", "display", "model_training"],
    cost: "free",
    ownerDecision: ["D-129", "D-152", "OD-1", "D-204"],
    notes:
      "Schedule spine, closing lines and every NFL model's inputs. D-129 recorded the licence as unverified (internal evaluation only until the owner confirms); the repository licence is CC BY 4.0 as of 2026-12-15. The owner confirmed commercial use (D-204), with the attribution shown. The per-file exceptions are not all read.",
  },
  {
    id: "sportradar-nfl",
    name: "Sportradar NFL API",
    kind: "sports_data_api",
    url: "https://developer.sportradar.com/",
    leagues: ["nfl"],
    licence: "commercial agreement (signed, per the owner 2026-12-16)",
    licenceCheck: null,
    attribution: null,
    commercial: "permitted",
    status: "in_use",
    uses: ["ingest_store", "display", "model_training"],
    cost: "paid_existing",
    ownerDecision: ["D-102", "D-185"],
    notes:
      "The licensed NFL primary (D-102), served whenever SPORTRADAR_API_KEY is set, ESPN behind it. Cleared 2026-12-16 (D-185): the owner states the agreement is signed and the plan is paid, and approved storing (games, scores, finals read for settlement), display and model training. Redistribution is not approved. The agreement text is not in the repository; its terms were not read here.",
  },
  {
    id: "polymarket-intl",
    name: "Polymarket (international)",
    kind: "prediction_market",
    url: "https://docs.polymarket.com/",
    leagues: [
      "nfl",
      "nba",
      "wnba",
      "mlb",
      "nhl",
      "ncaaf",
      "ncaam",
      "ncaaw",
      "mls",
      "epl",
      "laliga",
      "bundesliga",
      "seriea",
      "ligue1",
      "ligamx",
      "ucl",
      "uel",
    ],
    licence: "Polymarket terms of use",
    licenceCheck: { on: "2026-11-05", how: "docs/audits/2026-11-05-polymarket-terms-reading.md" },
    attribution: null,
    commercial: "permitted_with_conditions",
    status: "in_use",
    uses: ["ingest_store", "display"],
    cost: "free",
    ownerDecision: ["D-139", "D-164", "D-166", "D-182", "D-204"],
    notes:
      "Prices in chat, the Compare page and paper fills. Recorded books (venue_*) are switched off behind VENUE_DATA_ENABLED; storing was authorized with the rest of the source (D-204).",
  },
  {
    id: "kalshi",
    name: "Kalshi",
    kind: "prediction_market",
    url: "https://docs.kalshi.com/",
    leagues: [
      "nfl",
      "nba",
      "wnba",
      "mlb",
      "nhl",
      "ncaaf",
      "ncaam",
      "ncaaw",
      "mls",
      "epl",
      "laliga",
      "bundesliga",
      "seriea",
      "ligue1",
      "ligamx",
      "ucl",
      "uel",
    ],
    licence: "Kalshi terms; no written data authorization",
    licenceCheck: null,
    attribution: null,
    commercial: "not_permitted",
    status: "in_use",
    uses: ["display"],
    cost: "free",
    ownerDecision: ["D-139", "D-164", "D-182"],
    notes:
      "No storing, caching or benchmarking without written authorization (D-164); D-182 allows one stored price per paper fill, which is the only thing kept.",
  },
  {
    id: "nws",
    name: "US National Weather Service",
    kind: "context",
    url: "https://api.weather.gov/",
    leagues: ["nfl", "nba", "wnba", "mlb", "nhl", "ncaaf", "ncaam", "ncaaw", "mls"],
    licence: "US government work, public domain",
    licenceCheck: { on: "2026-11-29", how: "docs/sources/research-sources.md" },
    attribution: null,
    commercial: "permitted",
    status: "in_use",
    uses: ["display"],
    cost: "free",
    ownerDecision: [],
    notes:
      "Stadium weather (owner decision 2026-11-29). The User-Agent names the client, as the service asks.",
  },

  // ── Called by code, no register position yet ──────────────────────────
  // Found by the data and model ownership gap analysis (2026-12-18,
  // docs/strategy/data-model-ownership/gap-analysis.md §2.1). Code reads
  // them today; none goes through the gate. Their position is the owner's.
  {
    id: "x-api",
    name: "X API (recent search)",
    kind: "context",
    url: "https://api.x.com/2/tweets/search/recent",
    leagues: [],
    licence: "X developer terms; not read",
    licenceCheck: null,
    attribution: null,
    commercial: "unverified",
    status: "needs_owner",
    uses: [],
    cost: "unknown",
    ownerDecision: [],
    notes:
      "lib/social/x.ts: posts about a game shown in chat, request-only with an in-memory cache, nothing stored. The owner paused social on 2026-11-29.",
  },
  {
    id: "reddit-api",
    name: "Reddit API",
    kind: "context",
    url: "https://oauth.reddit.com/",
    leagues: [],
    licence: "Reddit data API terms; not read here",
    licenceCheck: null,
    attribution: null,
    commercial: "unverified",
    status: "needs_owner",
    uses: [],
    cost: "unknown",
    ownerDecision: [],
    notes:
      "lib/social/reddit.ts: posts shown in chat, request-only, nothing stored. docs/sources/research-sources.md records that commercial use needs Reddit's written approval. The owner paused social on 2026-11-29.",
  },
  {
    id: "defillama",
    name: "DefiLlama (coins, yields, api)",
    kind: "context",
    url: "https://api.llama.fi/",
    leagues: [],
    licence: "not read",
    licenceCheck: null,
    attribution: null,
    commercial: "unverified",
    status: "needs_owner",
    uses: [],
    cost: "free",
    ownerDecision: [],
    notes:
      "lib/defillama.ts, usd-pricing.ts, price-history.ts: token prices for the wallet and portfolio pages (CoinGecko ids through coins.llama.fi), request-only or cached. Not sports data.",
  },
  {
    id: "pyth-hermes",
    name: "Pyth Hermes price service",
    kind: "context",
    url: "https://hermes.pyth.network",
    leagues: [],
    licence: "not read",
    licenceCheck: null,
    attribution: null,
    commercial: "unverified",
    status: "needs_owner",
    uses: [],
    cost: "free",
    ownerDecision: [],
    notes: "PYTH_HERMES_URL (env.ts): token price reads. Not sports data.",
  },
  {
    id: "us-census-gazetteer",
    name: "US Census Bureau Gazetteer places file",
    kind: "context",
    url: "https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/",
    leagues: [],
    licence: "US government work (public domain, as the build script states); not read here",
    licenceCheck: null,
    attribution: null,
    commercial: "unverified",
    status: "needs_owner",
    uses: [],
    cost: "free",
    ownerDecision: [],
    notes:
      "scripts/build-us-places.ts turned it once into lib/weather/us-places-data.ts (place name and point), committed to Git, so the weather reader can find a game's city.",
  },

  // ── Approved here: licence read, permits commercial use ───────────────
  {
    id: "sdv-hoopr-nba",
    name: "SportsDataverse hoopR NBA data",
    kind: "historical_dataset",
    url: "https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_nba_team_boxscores",
    leagues: ["nba"],
    licence: "CC-BY-4.0",
    licenceCheck: SDV_CHECK("hoopR-nba-data"),
    attribution: SDV_ATTRIBUTION,
    commercial: "permitted_with_conditions",
    status: "approved",
    uses: ["ingest_store", "model_training"],
    cost: "free",
    ownerDecision: ["D-168", "OD-4"],
    approvedBy:
      "engineering, 2026-12-15, under the multisport data strategy brief: CC BY 4.0 permits commercial use with attribution, and the upstream (ESPN) is the source D-168 approved for production",
    upstream: "ESPN NBA API",
    notes:
      "Team box scores, one row per team per game, 2002 onward (season = ending year). Condition: attribution wherever the data or anything derived from it is shown. Display and redistribution are not approved; the facts come from ESPN, whose own terms are unread.",
  },
  {
    id: "sdv-hoopr-mbb",
    name: "SportsDataverse hoopR men's college basketball data",
    kind: "historical_dataset",
    url: "https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_mens_college_basketball_team_boxscores",
    leagues: ["ncaam"],
    licence: "CC-BY-4.0",
    licenceCheck: SDV_CHECK("hoopR-mbb-data"),
    attribution: SDV_ATTRIBUTION,
    commercial: "permitted_with_conditions",
    status: "approved",
    uses: ["ingest_store", "model_training"],
    cost: "free",
    ownerDecision: ["D-168", "OD-4"],
    approvedBy:
      "engineering, 2026-12-15, under the multisport data strategy brief: CC BY 4.0 permits commercial use with attribution, and the upstream (ESPN) is the source D-168 approved for production",
    upstream: "ESPN men's college basketball API",
    notes:
      "Team box scores, one row per team per game, 2003 onward, every game ESPN covers (Division I and some opponents outside it). Same conditions as the NBA entry.",
  },

  // ── Candidates: licence read, nothing built ───────────────────────────
  {
    id: "sdv-wehoop-wnba",
    name: "SportsDataverse wehoop WNBA data",
    kind: "historical_dataset",
    url: "https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_wnba_team_boxscores",
    leagues: ["wnba"],
    licence: "CC-BY-4.0",
    licenceCheck: SDV_CHECK("wehoop-wnba-data"),
    attribution: SDV_ATTRIBUTION,
    commercial: "permitted_with_conditions",
    status: "approved",
    uses: ["ingest_store", "model_training"],
    cost: "free",
    ownerDecision: ["D-168", "OD-4"],
    approvedBy:
      "engineering, 2026-12-15, on the hoopR basis at the user's request to dry-run WNBA: CC BY 4.0 permits commercial use with attribution, and the upstream (ESPN) is the source D-168 approved for production",
    upstream: "ESPN WNBA API",
    notes:
      "Team box scores, one row per team per game, 2011 onward (season = calendar year). Same layout as hoopR without lead_changes. Same conditions as the NBA entry.",
  },
  {
    id: "sdv-wehoop-wbb",
    name: "SportsDataverse wehoop women's college basketball data",
    kind: "historical_dataset",
    url: "https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_womens_college_basketball_team_boxscores",
    leagues: ["ncaaw"],
    licence: "CC-BY-4.0",
    licenceCheck: SDV_CHECK("wehoop-wbb-data"),
    attribution: SDV_ATTRIBUTION,
    commercial: "permitted_with_conditions",
    status: "approved",
    uses: ["ingest_store", "model_training"],
    cost: "free",
    ownerDecision: ["D-168", "OD-4"],
    approvedBy:
      "engineering, 2026-12-15, on the hoopR basis at the user's request to dry-run NCAAW: CC BY 4.0 permits commercial use with attribution, and the upstream (ESPN) is the source D-168 approved for production",
    upstream: "ESPN women's college basketball API",
    notes:
      "Team box scores, one row per team per game (season = ending year). Coverage is thin before 2017 (about a third of the rows). Same conditions as the NBA entry.",
  },
  {
    id: "sdv-fastrhockey",
    name: "SportsDataverse fastRhockey NHL data",
    kind: "historical_dataset",
    url: "https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/nhl_team_boxscores",
    leagues: ["nhl"],
    licence: "CC-BY-4.0",
    licenceCheck: {
      on: "2026-12-16",
      how: "GitHub licence of sportsdataverse/fastRhockey-nhl-data (2026-12-15); NHL.com terms of service, last updated 2025-10-29, read 2026-12-16",
    },
    attribution: "Data from SportsDataverse (sportsdataverse.org), licensed under CC BY 4.0.",
    commercial: "permitted_with_conditions",
    status: "approved",
    uses: ["ingest_store", "model_training"],
    cost: "free",
    ownerDecision: ["OD-10"],
    approvedBy:
      "owner, 2026-12-16 (OD-10), confirmed after the NHL.com terms were read and their limits put to the owner: store anyway. The terms risk is the owner's accepted risk; display and redistribution are not approved",
    upstream: "NHL API (not ESPN), under the NHL.com terms of service",
    notes:
      "Team and player box scores, shots, play-by-play, 2010 onward (season = ending year). The NHL.com terms (section 7) allow only non-commercial, informational, personal use and forbid copying NHL Content or entering it into a database without written permission; they do not name statistics or the API. The owner approved OD-10 on 2026-12-16 and, with these terms put to them, confirmed storing the same day. NHL ids, not ESPN's; dates only, no start times.",
  },
  {
    id: "sdv-cfbfastr-espn",
    name: "SportsDataverse cfbfastR college football ESPN team box and schedules",
    kind: "historical_dataset",
    url: "https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_cfb_team_box",
    leagues: ["ncaaf"],
    licence: "CC-BY-4.0",
    licenceCheck: { on: "2026-12-15", how: "GitHub licence of sportsdataverse/cfbfastR-cfb-data" },
    attribution: SDV_ATTRIBUTION,
    commercial: "permitted_with_conditions",
    status: "approved",
    uses: ["ingest_store", "model_training"],
    cost: "free",
    ownerDecision: ["D-168", "OD-4"],
    approvedBy:
      "engineering, 2026-12-15, on the hoopR basis at the user's request to dry-run college football: CC BY 4.0 permits commercial use with attribution, and both releases (espn_cfb_team_box, espn_cfb_schedules) name ESPN as their only upstream, the source D-168 approved for production",
    upstream: "ESPN college football API (site.api and core.api)",
    notes:
      "Team box (stats only) joined to the schedule (date, season type, scores) on the ESPN game id; season = starting year (2024 = the 2024-25 bowl cycle), 2004 onward. Same conditions as the NBA entry.",
  },
  {
    id: "sdv-cfbfastr",
    name: "SportsDataverse cfbfastR college football data",
    kind: "historical_dataset",
    url: "https://github.com/sportsdataverse/cfbfastR-cfb-data",
    leagues: ["ncaaf"],
    licence: "CC-BY-4.0",
    licenceCheck: { on: "2026-12-15", how: "GitHub licence of sportsdataverse/cfbfastR-cfb-data" },
    attribution: "Data from SportsDataverse (sportsdataverse.org), licensed under CC BY 4.0.",
    commercial: "permitted_with_conditions",
    status: "candidate",
    uses: [],
    cost: "free",
    ownerDecision: [],
    upstream: "CollegeFootballData and ESPN; upstream terms unread",
    notes:
      "Play-by-play with EPA. Upstream mix needs reading before approval. The ESPN-only team box and schedule releases are the separate sdv-cfbfastr-espn entry.",
  },

  // ── Needing the owner: cost or rights ─────────────────────────────────
  {
    id: "collegefootballdata",
    name: "CollegeFootballData API",
    kind: "sports_data_api",
    url: "https://collegefootballdata.com/",
    leagues: ["ncaaf"],
    licence: "API terms; not read",
    licenceCheck: null,
    attribution: null,
    commercial: "unverified",
    status: "needs_owner",
    uses: [],
    cost: "paid_needs_approval",
    ownerDecision: ["OD-5"],
    notes:
      "Free tier is small; the strategy's quota needs a paid tier. Commercial and redistribution terms unread.",
  },
  {
    id: "collegebasketballdata",
    name: "CollegeBasketballData API",
    kind: "sports_data_api",
    url: "https://collegebasketballdata.com/",
    leagues: ["ncaam"],
    licence: "API terms; not read",
    licenceCheck: null,
    attribution: null,
    commercial: "unverified",
    status: "needs_owner",
    uses: [],
    cost: "paid_needs_approval",
    ownerDecision: ["OD-5"],
    notes:
      "Shared subscription with CollegeFootballData in the strategy's budget ($5 a month estimated, unverified).",
  },
  {
    id: "the-odds-api-multisport",
    name: "The Odds API, leagues beyond the NFL",
    kind: "sportsbook_odds",
    url: "https://the-odds-api.com/",
    leagues: [
      "nba",
      "wnba",
      "mlb",
      "nhl",
      "ncaaf",
      "ncaam",
      "mls",
      "epl",
      "laliga",
      "bundesliga",
      "seriea",
      "ligue1",
      "ucl",
      "uel",
    ],
    licence: "commercial terms of the paid plan",
    licenceCheck: { on: "2026-11-15", how: "docs/audits/2026-11-15-historical-odds-providers.md" },
    attribution: null,
    commercial: "permitted",
    status: "needs_owner",
    uses: [],
    cost: "paid_needs_approval",
    ownerDecision: ["D-152", "OD-3"],
    notes:
      "Same terms as the NFL feed; every extra league spends credits the current plan was not sized for. The ESPN line on each game (migration 0075) is the free alternative already stored.",
  },
  {
    id: "api-football",
    name: "API-Football",
    kind: "sports_data_api",
    url: "https://www.api-football.com/",
    leagues: ["mls", "epl", "laliga", "bundesliga", "seriea", "ligue1", "ligamx", "ucl", "uel"],
    licence: "API terms; not read",
    licenceCheck: null,
    attribution: null,
    commercial: "unverified",
    status: "needs_owner",
    uses: [],
    cost: "paid_needs_approval",
    ownerDecision: ["OD-6"],
    notes:
      "Candidate for lineups and statistics across soccer; quotas, rights and price unverified.",
  },
  {
    id: "moneypuck",
    name: "MoneyPuck",
    kind: "advanced_analytics",
    url: "https://moneypuck.com/data.htm",
    leagues: ["nhl"],
    licence: "site terms restrict free commercial use",
    licenceCheck: null,
    attribution: null,
    commercial: "not_permitted",
    status: "needs_owner",
    uses: [],
    cost: "unknown",
    ownerDecision: ["OD-7"],
    notes: "The owner's strategy says to obtain commercial permission first. Not re-read here.",
  },
  {
    id: "natural-stat-trick",
    name: "Natural Stat Trick",
    kind: "advanced_analytics",
    url: "https://naturalstattrick.com/",
    leagues: ["nhl"],
    licence: "not published",
    licenceCheck: null,
    attribution: null,
    commercial: "unverified",
    status: "needs_owner",
    uses: [],
    cost: "unknown",
    ownerDecision: ["OD-7"],
    notes: "No data licence found by the strategy; needs a licensing conversation.",
  },
  {
    id: "american-soccer-analysis",
    name: "American Soccer Analysis API",
    kind: "advanced_analytics",
    url: "https://app.americansocceranalysis.com/api/v1/__docs__/",
    leagues: ["mls"],
    licence: "CC-BY-SA-4.0 (as the owner's strategy states; not re-read)",
    licenceCheck: null,
    attribution: "American Soccer Analysis (americansocceranalysis.com), CC BY-SA 4.0.",
    commercial: "unverified",
    status: "needs_owner",
    uses: [],
    cost: "free",
    ownerDecision: ["OD-7"],
    notes:
      "If the licence is CC BY-SA 4.0 as stated, commercial use is allowed with share-alike: data and adaptations shared must carry the same licence. Whether model outputs or features count as adaptations is a legal question for the owner.",
  },
  {
    id: "statsbomb-open-data",
    name: "StatsBomb Open Data",
    kind: "historical_dataset",
    url: "https://github.com/statsbomb/open-data",
    leagues: ["epl", "laliga", "bundesliga", "seriea", "ligue1", "ucl"],
    licence: "custom StatsBomb licence (LICENSE.pdf); not an SPDX licence",
    licenceCheck: {
      on: "2026-12-15",
      how: "GitHub reports NOASSERTION for statsbomb/open-data; the repository carries LICENSE.pdf, not read",
    },
    attribution: "StatsBomb, as its licence requires",
    commercial: "unverified",
    status: "needs_owner",
    uses: [],
    cost: "free",
    ownerDecision: ["OD-7"],
    notes:
      "Selected competitions and seasons only. The PDF licence needs a reading before any use.",
  },
  {
    id: "football-data-co-uk",
    name: "Football-Data.co.uk",
    kind: "historical_dataset",
    url: "https://www.football-data.co.uk/data.php",
    leagues: ["epl", "laliga", "bundesliga", "seriea", "ligue1"],
    licence:
      'data page notice: "intended for private individuals only, NOT commerical or data training products using automated bots/scrapers/AI"; no separate data licence',
    licenceCheck: {
      on: "2026-12-18",
      how: "Read football-data.co.uk/data.php and disclaimer.php (open-source integration Phase 0, docs/audits/2026-12-18-open-source-integration-phase-0.md)",
    },
    attribution: null,
    commercial: "not_permitted",
    status: "candidate",
    uses: [],
    cost: "free",
    ownerDecision: [],
    notes:
      "Historical European results with closing bookmaker odds. The data page limits use to private individuals and league match prediction, and excludes commercial and data-training products and automated bots or scrapers. It names its own upstreams (Oddsportal, BBC, Xscores and others) without their terms. Reached by the penaltyblog and sports-betting loaders; neither may be pointed at it. Commercial use would need the site's written permission.",
  },
  {
    id: "football-data-org",
    name: "football-data.org",
    kind: "sports_data_api",
    url: "https://www.football-data.org/",
    leagues: ["epl", "laliga", "bundesliga", "seriea", "ligue1", "ucl"],
    licence: "API terms; not read",
    licenceCheck: null,
    attribution: null,
    commercial: "unverified",
    status: "candidate",
    uses: [],
    cost: "unknown",
    ownerDecision: [],
    notes:
      "Free tier needs a key; would be an independent fallback for soccer fixtures and results.",
  },
  {
    id: "clubelo",
    name: "ClubElo",
    kind: "advanced_analytics",
    url: "http://clubelo.com/",
    leagues: ["epl", "laliga", "bundesliga", "seriea", "ligue1", "ucl", "uel"],
    licence: "not published",
    licenceCheck: null,
    attribution: null,
    commercial: "unverified",
    status: "candidate",
    uses: [],
    cost: "free",
    ownerDecision: [],
    notes: "European club strength benchmark; access and commercial permission unverified.",
  },
  {
    id: "sportsgameodds",
    name: "SportsGameOdds",
    kind: "sportsbook_odds",
    url: "https://sportsgameodds.com/",
    leagues: ["nba", "wnba", "mlb", "nhl", "ncaaf", "ncaam", "mls", "epl"],
    licence: "API terms; not read",
    licenceCheck: null,
    attribution: null,
    commercial: "unverified",
    status: "needs_owner",
    uses: [],
    cost: "paid_needs_approval",
    ownerDecision: ["OD-3"],
    notes: "Alternative odds provider; only relevant if The Odds API's multisport cost is refused.",
  },
  {
    id: "kenpom",
    name: "KenPom",
    kind: "advanced_analytics",
    url: "https://kenpom.com/",
    leagues: ["ncaam"],
    licence: "subscription terms; not read",
    licenceCheck: null,
    attribution: null,
    commercial: "unverified",
    status: "not_planned",
    uses: [],
    cost: "paid_needs_approval",
    ownerDecision: [],
    notes:
      "Subscription site; adjusted efficiency can be computed from the stored box scores instead.",
  },
  {
    id: "bart-torvik",
    name: "Bart Torvik (T-Rank)",
    kind: "advanced_analytics",
    url: "https://barttorvik.com/",
    leagues: ["ncaam"],
    licence: "not published",
    licenceCheck: null,
    attribution: null,
    commercial: "unverified",
    status: "candidate",
    uses: [],
    cost: "free",
    ownerDecision: [],
    notes: "Useful as a benchmark only; terms unverified.",
  },
  {
    id: "nba-stats",
    name: "NBA Stats (nba_api)",
    kind: "sports_data_api",
    url: "https://www.nba.com/stats",
    leagues: ["nba"],
    licence:
      "NBA.com terms of use: personal, non-commercial use; reproducing Basketball Content, statistics included, needs written permission",
    licenceCheck: {
      on: "2026-12-18",
      how: "Read nba.com/termsofuse (sections 1 and 9; last updated 2026-07-13 per the page); section 9 from a summary of the page's back half, to re-read before a decision relies on it",
    },
    attribution: "NBA.com, prominently, wherever its statistics are shown (terms section 9)",
    commercial: "not_permitted",
    status: "candidate",
    uses: [],
    cost: "free",
    ownerDecision: [],
    notes:
      "nba_api is a client, not a licence. Lineups and tracking data would come from here. The terms allow downloads for personal, non-commercial use only, forbid reproducing, distributing or displaying Basketball Content (statistics included) without written permission, and bar using NBA statistics in a regularly updated statistics database or in gambling products without prior consent. Use needs an NBA data licence; team box scores are already covered by sdv-hoopr-nba.",
  },
  {
    id: "fangraphs",
    name: "FanGraphs",
    kind: "advanced_analytics",
    url: "https://www.fangraphs.com/",
    leagues: ["mlb"],
    licence:
      "FanGraphs terms of service: personal, non-transferable licence; no commercial exploitation; no access except through the interface",
    licenceCheck: {
      on: "2026-12-18",
      how: "Read fangraphs.com/about/terms-of-service (section 6 verbatim; sections 11, 12 and 17 from a summary of the page's back half, to re-read before a decision relies on them)",
    },
    attribution: null,
    commercial: "not_permitted",
    status: "candidate",
    uses: [],
    cost: "free",
    ownerDecision: [],
    upstream: "Sports Info Solutions, MLB, TangoTiger and Retrosheet, as the site credits them",
    notes:
      "Reached by pybaseball. Unauthorized reproduction, further distribution or public exhibition is prohibited, and access other than through the site's interface is barred. Registered so an adapter fails closed with a reason; Retrosheet covers MLB history.",
  },
  {
    id: "sports-reference",
    name: "Sports Reference sites (Baseball/Basketball/Hockey/Pro Football/College Reference, FBref)",
    kind: "historical_dataset",
    url: "https://www.sports-reference.com/",
    leagues: [
      "nfl",
      "nba",
      "wnba",
      "mlb",
      "nhl",
      "ncaaf",
      "ncaam",
      "ncaaw",
      "mls",
      "epl",
      "laliga",
      "bundesliga",
      "seriea",
      "ligue1",
      "ligamx",
      "ucl",
      "uel",
    ],
    licence:
      "Sports Reference terms of use (last updated 2023-05-19): no automated access without written permission, no competing database, no use to train or prompt AI models",
    licenceCheck: {
      on: "2026-12-18",
      how: "Read sports-reference.com/termsofuse.html (section 5) and sports-reference.com/data_use.html; fbref.com returned 403 and is covered by the terms' definition of Site",
    },
    attribution: null,
    commercial: "not_permitted",
    status: "candidate",
    uses: [],
    cost: "paid_needs_approval",
    ownerDecision: [],
    notes:
      "Reached by pybaseball (Baseball Reference) and penaltyblog (FBref). Sharing data from individual pages with credit is allowed, but automated access, a database that substitutes for theirs, and AI training or prompting are not. Some datasets may not be redistributed at all. Custom datasets are sold from $5,000 (data_use.html). Not permitted for anything Mantua would do with it without a written agreement.",
  },
  {
    id: "understat",
    name: "Understat",
    kind: "advanced_analytics",
    url: "https://understat.com/",
    leagues: ["epl", "laliga", "bundesliga", "seriea", "ligue1"],
    licence: "not read: the site returned a placeholder page on 2026-12-18",
    licenceCheck: null,
    attribution: null,
    commercial: "unverified",
    status: "candidate",
    uses: [],
    cost: "free",
    ownerDecision: [],
    notes:
      "Expected-goals data reached by penaltyblog's scraper. Terms unread, so every use is refused.",
  },
  {
    id: "mlb-stats-api",
    name: "MLB Stats API and Baseball Savant",
    kind: "sports_data_api",
    url: "https://statsapi.mlb.com/api/v1/sports",
    leagues: ["mlb"],
    licence:
      "MLB Advanced Media notice (gdx.mlb.com/components/copyright.txt): only individual, non-commercial, non-bulk use without MLBAM's written authorization",
    licenceCheck: {
      on: "2026-12-15",
      how: "Read the notice every Stats API response links to",
    },
    attribution: null,
    commercial: "not_permitted",
    status: "candidate",
    uses: [],
    cost: "free",
    ownerDecision: ["OD-11"],
    notes:
      "Statcast and pitcher data. Commercial or bulk use needs MLBAM's written authorization. Re-publications (SportsDataverse's mlb_schedules release, baseballr) carry the same upstream limit whatever their own licence says. Retrosheet is the historical alternative.",
  },
  {
    id: "openfootball",
    name: "openfootball football.json: the big five leagues",
    kind: "historical_dataset",
    url: "https://github.com/openfootball/football.json",
    leagues: ["epl", "laliga", "bundesliga", "seriea", "ligue1"],
    licence: 'CC0-1.0 (public domain: "use as you please with no restrictions whatsoever")',
    licenceCheck: {
      on: "2026-12-15",
      how: "GitHub licences (CC0-1.0) of openfootball/football.json and openfootball/champions-league, and the football.json README",
    },
    attribution: null,
    commercial: "permitted",
    status: "approved",
    uses: ["ingest_store", "model_training"],
    cost: "free",
    ownerDecision: ["OD-12"],
    approvedBy:
      "owner, 2026-12-16 (OD-12): storing and research for the big five leagues, where every finished season checks complete. CC0, no conditions",
    notes:
      "Community-maintained fixtures and results, one file per league-season: date, local kick-off time with no zone, team names (no ids), half-time, full-time, extra-time and penalty scores; no stats. Big five from 2010-2014 on. No accuracy guarantee. Liga MX, the Champions League, the Europa League and MLS are the separate entry openfootball-other, not approved.",
  },
  {
    id: "openfootball-other",
    name: "openfootball: Liga MX, Champions League, Europa League and MLS",
    kind: "historical_dataset",
    url: "https://github.com/openfootball/football.json",
    leagues: ["ligamx", "ucl", "uel", "mls"],
    licence: 'CC0-1.0 (public domain: "use as you please with no restrictions whatsoever")',
    licenceCheck: {
      on: "2026-12-15",
      how: "GitHub licences (CC0-1.0) of openfootball/football.json and openfootball/champions-league, and the football.json README",
    },
    attribution: null,
    commercial: "permitted",
    status: "approved",
    uses: ["ingest_store", "model_training"],
    cost: "free",
    ownerDecision: ["OD-12"],
    approvedBy:
      "owner, 2026-12-16 (OD-12, extended): storing and research for Liga MX, the Champions League, the Europa League and MLS too, knowing the coverage is patchy. CC0, no conditions",
    notes:
      "The same licence as the big five, left out of the OD-12 approval (2026-12-16) because the coverage is patchy: Liga MX, Champions League and MLS have unscored or missing matches (MLS 2025 mostly unscored; a 2024-25 Champions League shootout is recorded 4-4), and the Europa League (champions-league repo, Football.TXT) starts in 2020-21. The owner extended OD-12 to these on 2026-12-16; only scored matches are stored, and a season with unscored matches is marked incomplete.",
  },
  {
    id: "retrosheet",
    name: "Retrosheet game logs",
    kind: "historical_dataset",
    url: "https://www.retrosheet.org/gamelogs/index.html",
    leagues: ["mlb"],
    licence:
      "Retrosheet notice: any use, including selling or a commercial product, provided its statement appears prominently",
    licenceCheck: { on: "2026-12-15", how: "Read https://www.retrosheet.org/notice.txt" },
    attribution:
      'The information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at "www.retrosheet.org".',
    commercial: "permitted_with_conditions",
    status: "approved",
    uses: ["ingest_store", "model_training"],
    cost: "free",
    ownerDecision: ["OD-11"],
    approvedBy:
      "owner, 2026-12-16 (OD-11): storing and research, on the condition that Retrosheet's statement (attribution) appears prominently wherever the data or a product built on it is shown",
    notes:
      "One line per regular-season game, 1871 onward, with both teams' batting, pitching and fielding totals and each team's game number. Retrosheet team codes (NYA), not ESPN ids; dates and a day/night flag, no start times. Storing approved by the owner 2026-12-16 (OD-11); display needs the statement shown prominently. No guarantee of accuracy; corrections are published.",
  },
  {
    id: "nhl-web-api",
    name: "NHL Web API",
    kind: "sports_data_api",
    url: "https://api-web.nhle.com/v1/standings/now",
    leagues: ["nhl"],
    licence: "not published",
    licenceCheck: null,
    attribution: null,
    commercial: "unverified",
    status: "candidate",
    uses: [],
    cost: "free",
    ownerDecision: [],
    notes: "Unofficial; shot locations for a proprietary xG model if MoneyPuck is refused.",
  },
];

const BY_ID = new Map(DATA_SOURCES.map((s) => [s.id, s] as const));

export function getDataSource(id: string): DataSource | undefined {
  return BY_ID.get(id);
}

export class DataUseRefused extends Error {
  readonly sourceId: string;
  readonly use: DataUse;
  constructor(sourceId: string, use: DataUse, reason: string) {
    super(`data source ${sourceId}: ${use} refused (${reason})`);
    this.sourceId = sourceId;
    this.use = use;
    this.name = "DataUseRefused";
  }
}

/**
 * The rights gate. Returns the source when the registry allows `use`,
 * throws `DataUseRefused` otherwise. Call it before fetching.
 */
export function assertUse(sourceId: string, use: DataUse): DataSource {
  const source = BY_ID.get(sourceId);
  if (!source) throw new DataUseRefused(sourceId, use, "not in the data-source registry");
  if (source.status !== "in_use" && source.status !== "approved") {
    throw new DataUseRefused(sourceId, use, `status is ${source.status}`);
  }
  if (!source.uses.includes(use)) {
    throw new DataUseRefused(sourceId, use, `allowed uses are ${source.uses.join(", ") || "none"}`);
  }
  return source;
}

/**
 * The gate for a dry run: fetching a file to profile it, storing nothing.
 * The source must be registered, not set aside or blocked on the owner,
 * and have a licence that was read and does not forbid commercial use.
 * Storing still needs `assertUse(source, "ingest_store")`.
 */
export function assertProfile(sourceId: string): DataSource {
  const source = BY_ID.get(sourceId);
  if (!source)
    throw new DataUseRefused(sourceId, "ingest_store", "not in the data-source registry");
  if (source.status === "needs_owner" || source.status === "not_planned") {
    throw new DataUseRefused(sourceId, "ingest_store", `status is ${source.status}`);
  }
  if (source.licenceCheck === null) {
    throw new DataUseRefused(sourceId, "ingest_store", "licence not read");
  }
  if (source.commercial === "not_permitted") {
    throw new DataUseRefused(sourceId, "ingest_store", "commercial use not permitted");
  }
  return source;
}
