/**
 * The league registry: every competition Mantua lists, in or out of season.
 *
 * One entry per competition says where its schedule comes from, how its
 * page is navigated and whether Mantua runs markets on it. The schedule
 * sync, the slate read and the `/api/sports/leagues` route all read this
 * list, so a competition added here gets a schedule everywhere.
 *
 * Two things this list does NOT do:
 *  - It opens no market. `marketsEnabled` describes the present (NFL only,
 *    owner decision 2026-09-20). The market crons keep their own
 *    `["nfl"]` lists and never read this file, so a schedule league cannot
 *    reach market creation, settlement or trading from here.
 *  - It does not widen `LeagueSlug` (lib/sports/provider.ts). That file is
 *    in the frozen forecast closure, so the ids here are their own type.
 *
 * A soccer competition is its own league with its own schedule and season;
 * men's and women's college basketball are two leagues. `group` only says
 * which header entry a league sits under.
 */

/**
 * `leagues.coverage` for a league that has a schedule and nothing else. The
 * agent's tools and the paper quote skip leagues marked with it, so their
 * games are not analysed, forecast or paper traded until the league is
 * covered on purpose.
 */
export const SCHEDULE_COVERAGE = "schedule";

/** Where a league sits in its year. See season-state.ts for the rules. */
export type SeasonStatus =
  | "ACTIVE"
  | "PRESEASON"
  | "POSTSEASON"
  | "OFFSEASON"
  | "SEASON_BREAK"
  | "SCHEDULE_PENDING"
  | "DATA_UNAVAILABLE";

/** How a league's page steps through its schedule. */
export type NavigationType = "week" | "date" | "round";

/**
 * How the sync asks the feed for a league's games:
 *  - `month`: one call per calendar month (the feed returns the whole month);
 *  - `day`: one call per day, for leagues whose month exceeds the feed's
 *    1,000 game cap (Division I basketball plays about 100 games a day);
 *  - `week`: one call per week of the feed's own week calendar;
 *  - `none`: the calendar only. The league's games are stored by another
 *    pipeline (NFL: the slate sync and season-schedule.ts).
 */
export type FetchMode = "month" | "day" | "week" | "none";

export type SportSlug = "football" | "basketball" | "baseball" | "hockey" | "soccer";

export type ScheduleLeagueId =
  | "nfl"
  | "nba"
  | "wnba"
  | "mlb"
  | "nhl"
  | "ncaaf"
  | "ncaam"
  | "ncaaw"
  | "mls"
  | "epl"
  | "laliga"
  | "bundesliga"
  | "seriea"
  | "ligue1"
  | "ligamx"
  | "ucl"
  | "uel";

export interface RegistryLeague {
  leagueId: ScheduleLeagueId;
  sportId: SportSlug;
  sportName: string;
  displayName: string;
  /** The header entry the league sits under when it is not its own:
   *  `soccer` for the competitions, `ncaab` for the two basketball leagues. */
  group?: "soccer" | "ncaab";
  navigationType: NavigationType;
  /** Who supplies the schedule. NFL's slate is Sportradar with ESPN behind
   *  it (active-provider.ts); everything else here is ESPN. */
  dataProvider: "espn" | "sportradar+espn";
  /** The feed's path for the league, e.g. `basketball/nba`. */
  providerKey: string;
  fetch: FetchMode;
  /** Extra scoreboard parameters. College feeds default to a featured
   *  subset; `groups` asks for the whole division. */
  params?: Readonly<Record<string, string>>;
  /** How a team's key is built. Abbreviations are unique in the US pro
   *  leagues; college and club abbreviations are not guaranteed to be, so
   *  those teams are keyed by the feed's team id. */
  teamKeyBy: "abbreviation" | "providerId";
  /** Days without a game, mid-season, before the league counts as on a
   *  break (an all-star week, an international window). */
  breakDays: number;
  /** For feeds whose season type is free text (soccer): the season is in
   *  its postseason when the type's name matches this. */
  postseasonPattern?: RegExp;
  /** Whether Mantua runs markets on this league today. Descriptive only. */
  marketsEnabled: boolean;
}

const SOCCER = { sportId: "soccer", sportName: "Soccer", group: "soccer" } as const;

export const LEAGUE_REGISTRY: readonly RegistryLeague[] = [
  {
    leagueId: "nfl",
    sportId: "football",
    sportName: "Football",
    displayName: "NFL",
    navigationType: "week",
    dataProvider: "sportradar+espn",
    providerKey: "football/nfl",
    fetch: "none",
    teamKeyBy: "abbreviation",
    breakDays: 16,
    marketsEnabled: true,
  },
  {
    leagueId: "nba",
    sportId: "basketball",
    sportName: "Basketball",
    displayName: "NBA",
    navigationType: "date",
    dataProvider: "espn",
    providerKey: "basketball/nba",
    fetch: "month",
    teamKeyBy: "abbreviation",
    breakDays: 4,
    marketsEnabled: false,
  },
  {
    leagueId: "wnba",
    sportId: "basketball",
    sportName: "Basketball",
    displayName: "WNBA",
    navigationType: "date",
    dataProvider: "espn",
    providerKey: "basketball/wnba",
    fetch: "month",
    teamKeyBy: "abbreviation",
    breakDays: 5,
    marketsEnabled: false,
  },
  {
    leagueId: "mlb",
    sportId: "baseball",
    sportName: "Baseball",
    displayName: "MLB",
    navigationType: "date",
    dataProvider: "espn",
    providerKey: "baseball/mlb",
    fetch: "month",
    teamKeyBy: "abbreviation",
    breakDays: 4,
    marketsEnabled: false,
  },
  {
    leagueId: "nhl",
    sportId: "hockey",
    sportName: "Hockey",
    displayName: "NHL",
    navigationType: "date",
    dataProvider: "espn",
    providerKey: "hockey/nhl",
    fetch: "month",
    teamKeyBy: "abbreviation",
    breakDays: 4,
    marketsEnabled: false,
  },
  {
    leagueId: "ncaaf",
    sportId: "football",
    sportName: "Football",
    displayName: "NCAAF",
    navigationType: "week",
    dataProvider: "espn",
    providerKey: "football/college-football",
    fetch: "week",
    // 80 is the Football Bowl Subdivision. This feed answers a limit above
    // about 500 with 25 games (measured 2026-12-14: 58 games in a week at
    // 300 to 500, 25 at 700 and up), so it asks for 400.
    params: { groups: "80", limit: "400" },
    teamKeyBy: "providerId",
    breakDays: 16,
    marketsEnabled: false,
  },
  {
    leagueId: "ncaam",
    sportId: "basketball",
    sportName: "Basketball",
    displayName: "NCAA Men's Basketball",
    group: "ncaab",
    navigationType: "date",
    dataProvider: "espn",
    providerKey: "basketball/mens-college-basketball",
    fetch: "day",
    // 50 is all of Division I; without it the feed returns a featured few.
    params: { groups: "50" },
    teamKeyBy: "providerId",
    breakDays: 6,
    marketsEnabled: false,
  },
  {
    leagueId: "ncaaw",
    sportId: "basketball",
    sportName: "Basketball",
    displayName: "NCAA Women's Basketball",
    group: "ncaab",
    navigationType: "date",
    dataProvider: "espn",
    providerKey: "basketball/womens-college-basketball",
    fetch: "day",
    params: { groups: "50" },
    teamKeyBy: "providerId",
    breakDays: 6,
    marketsEnabled: false,
  },
  {
    ...SOCCER,
    leagueId: "mls",
    displayName: "MLS",
    navigationType: "date",
    dataProvider: "espn",
    providerKey: "soccer/usa.1",
    fetch: "month",
    teamKeyBy: "providerId",
    breakDays: 12,
    postseasonPattern: /playoff|mls cup|conference (semi)?final|round one/i,
    marketsEnabled: false,
  },
  {
    ...SOCCER,
    leagueId: "epl",
    displayName: "Premier League",
    navigationType: "date",
    dataProvider: "espn",
    providerKey: "soccer/eng.1",
    fetch: "month",
    teamKeyBy: "providerId",
    breakDays: 12,
    marketsEnabled: false,
  },
  {
    ...SOCCER,
    leagueId: "laliga",
    displayName: "La Liga",
    navigationType: "date",
    dataProvider: "espn",
    providerKey: "soccer/esp.1",
    fetch: "month",
    teamKeyBy: "providerId",
    breakDays: 12,
    marketsEnabled: false,
  },
  {
    ...SOCCER,
    leagueId: "bundesliga",
    displayName: "Bundesliga",
    navigationType: "date",
    dataProvider: "espn",
    providerKey: "soccer/ger.1",
    fetch: "month",
    teamKeyBy: "providerId",
    breakDays: 12,
    marketsEnabled: false,
  },
  {
    ...SOCCER,
    leagueId: "seriea",
    displayName: "Serie A",
    navigationType: "date",
    dataProvider: "espn",
    providerKey: "soccer/ita.1",
    fetch: "month",
    teamKeyBy: "providerId",
    breakDays: 12,
    marketsEnabled: false,
  },
  {
    ...SOCCER,
    leagueId: "ligue1",
    displayName: "Ligue 1",
    navigationType: "date",
    dataProvider: "espn",
    providerKey: "soccer/fra.1",
    fetch: "month",
    teamKeyBy: "providerId",
    breakDays: 12,
    marketsEnabled: false,
  },
  {
    ...SOCCER,
    leagueId: "ligamx",
    displayName: "Liga MX",
    navigationType: "date",
    dataProvider: "espn",
    providerKey: "soccer/mex.1",
    fetch: "month",
    teamKeyBy: "providerId",
    breakDays: 12,
    postseasonPattern: /final|play-?in|quarterfinal|semifinal|liguilla/i,
    marketsEnabled: false,
  },
  {
    ...SOCCER,
    leagueId: "ucl",
    displayName: "Champions League",
    navigationType: "round",
    dataProvider: "espn",
    providerKey: "soccer/uefa.champions",
    fetch: "month",
    teamKeyBy: "providerId",
    breakDays: 12,
    marketsEnabled: false,
  },
  {
    ...SOCCER,
    leagueId: "uel",
    displayName: "Europa League",
    navigationType: "round",
    dataProvider: "espn",
    providerKey: "soccer/uefa.europa",
    fetch: "month",
    teamKeyBy: "providerId",
    breakDays: 12,
    marketsEnabled: false,
  },
];

const BY_ID = new Map<string, RegistryLeague>(LEAGUE_REGISTRY.map((l) => [l.leagueId, l]));

export function registryLeague(id: string): RegistryLeague | undefined {
  return BY_ID.get(id);
}

/**
 * The leagues whose games the schedule sync stores: every registry league
 * except those another pipeline owns (NFL). These are schedule-only: no
 * market, no price, no settlement.
 */
export const SCHEDULE_LEAGUES: readonly RegistryLeague[] = LEAGUE_REGISTRY.filter(
  (l) => l.fetch !== "none",
);

export function isScheduleLeagueId(value: unknown): value is ScheduleLeagueId {
  return typeof value === "string" && SCHEDULE_LEAGUES.some((l) => l.leagueId === value);
}
