/**
 * SportsDataverse team box scores (hoopR NBA and men's college basketball):
 * parse one season's CSV into canonical team-game rows, and check the
 * season for completeness before anything is stored.
 *
 * Pure: no network, no database. The fetch is in fetch.ts, the writes in
 * store.ts, the command in scripts/history-ingest.ts.
 *
 * Column names are the dataset dictionary's (hoopR-nba-data and
 * hoopR-mbb-data, docs/datasets/team_box.md, read 2026-12-15). Both
 * leagues share the layout.
 */
import { createHash } from "node:crypto";

export interface TeamBoxDataset {
  /** Data-source registry id. */
  sourceId: string;
  /** League registry id. */
  leagueSlug: TeamBoxLeague;
  /** GitHub release tag in sportsdataverse/sportsdataverse-data. */
  releaseTag: string;
  /** `espn`: hoopR/wehoop layout, ESPN ids. `nhl`: fastRhockey layout,
   *  NHL ids, one row per team with no opponent columns, dates only. */
  format:
    | "espn"
    | "nhl"
    | "retrosheet"
    | "espn_cfb"
    | "openfootball"
    | "openfootball_txt"
    | "nflverse";
  /** GitHub repository of the release (default: SportsDataverse's). */
  repo?: string;
  /** Every team plays every other home and away: the expected regular
   *  season is 2 x (teams - 1) games per team (European leagues, Liga MX
   *  across Apertura and Clausura). */
  doubleRoundRobin?: boolean;
  /** A second file the parser joins to (college football: the schedule,
   *  which has the dates, season types and scores the box file lacks). */
  scheduleFile?: { releaseTag: string; fileName: (season: number) => string; repo?: string };
  /** Where the file is, when it is on the source's own site rather than a
   *  SportsDataverse GitHub release. */
  fileUrl?: (season: number) => string;
  fileName: (season: number) => string;
  /** Regular-season games per team in a season, when the league fixed
   *  one; null where it has none or the season was cut short. */
  regularSeasonGames: (season: number) => number | null;
  /** First season (ending year) whose in-season cup final is coded as a
   *  regular-season game, giving its two finalists one game more. */
  cupFinalFromSeason: number | null;
  /** Fewest league teams (MIN_LEAGUE_TEAM_GAMES or more regular-season
   *  games) a full season should have; fewer means the source's coverage
   *  is thin. Null where per-team counts already prove it. */
  minLeagueTeams: number | null;
}

/**
 * A team with fewer regular-season games than this in a file is not a
 * league team: the NBA's All-Star teams are coded as regular season
 * (team ids 1305xx in the 2025 file, read 2026-12-15), and college
 * opponents outside Division I play one or two covered games.
 */
export const MIN_LEAGUE_TEAM_GAMES = 10;

export type TeamBoxLeague =
  | "nba"
  | "ncaam"
  | "wnba"
  | "ncaaw"
  | "nhl"
  | "mlb"
  | "ncaaf"
  | SoccerLeague
  | "uel"
  | "nfl";

/** Soccer leagues profiled from openfootball, with its file code. */
const SOCCER_CODES = {
  epl: "en.1",
  laliga: "es.1",
  bundesliga: "de.1",
  seriea: "it.1",
  ligue1: "fr.1",
  ligamx: "mx.1",
  ucl: "uefa.cl",
  mls: "mls",
} as const;
type SoccerLeague = keyof typeof SOCCER_CODES;

/** WNBA regular-season games per team, by season (calendar year). */
const WNBA_GAMES: Readonly<Record<number, number>> = {
  2016: 34,
  2017: 34,
  2018: 34,
  2019: 34,
  2021: 32,
  2022: 36,
  2023: 40,
  2024: 40,
  2025: 44,
  2026: 44,
};

/** openfootball folder for a season: "2024-25" (starting year), or the
 *  calendar year for MLS. */
function soccerFolder(league: SoccerLeague, season: number): string {
  if (league === "mls") return String(season);
  return `${String(season)}-${String((season + 1) % 100).padStart(2, "0")}`;
}

const BIG_FIVE = new Set<string>(["epl", "laliga", "bundesliga", "seriea", "ligue1"]);

function soccerDatasets(): Record<SoccerLeague, TeamBoxDataset> {
  const out = {} as Record<SoccerLeague, TeamBoxDataset>;
  for (const [league, code] of Object.entries(SOCCER_CODES) as [SoccerLeague, string][]) {
    out[league] = {
      // OD-12 approved the big five only; the rest are a separate candidate.
      sourceId: BIG_FIVE.has(league) ? "openfootball" : "openfootball-other",
      leagueSlug: league,
      releaseTag: `openfootball_${code}`,
      format: "openfootball",
      fileName: (s) => `${soccerFolder(league, s)}/${code}.json`,
      fileUrl: (s) =>
        `https://raw.githubusercontent.com/openfootball/football.json/master/${soccerFolder(league, s)}/${code}.json`,
      // MLS 2023 on: 34 games each. The Champions League has no fixed count.
      regularSeasonGames: (s) => (league === "mls" && s >= 2023 ? 34 : null),
      doubleRoundRobin: league !== "mls" && league !== "ucl",
      cupFinalFromSeason: null,
      minLeagueTeams: null,
    };
  }
  return out;
}

export const TEAM_BOX_DATASETS: Readonly<Record<TeamBoxLeague, TeamBoxDataset>> = {
  nba: {
    sourceId: "sdv-hoopr-nba",
    leagueSlug: "nba",
    releaseTag: "espn_nba_team_boxscores",
    format: "espn",
    fileName: (s) => `team_box_${String(s)}.csv`,
    // Not checked: 1999 and 2012 lockouts, 2020 and 2021 pandemic seasons.
    regularSeasonGames: (s) => ([1999, 2012, 2020, 2021].includes(s) ? null : 82),
    // The NBA Cup (In-Season Tournament) final, first played December 2023:
    // ESPN codes it as a regular-season game that standings do not count.
    cupFinalFromSeason: 2024,
    minLeagueTeams: null,
  },
  ncaam: {
    sourceId: "sdv-hoopr-mbb",
    leagueSlug: "ncaam",
    releaseTag: "espn_mens_college_basketball_team_boxscores",
    format: "espn",
    fileName: (s) => `team_box_${String(s)}.csv`,
    regularSeasonGames: () => null,
    cupFinalFromSeason: null,
    // Division I had 348 to 365 teams in 2016 to 2025 (dry runs, 2026-12-15).
    minLeagueTeams: 300,
  },
  wnba: {
    sourceId: "sdv-wehoop-wnba",
    leagueSlug: "wnba",
    releaseTag: "espn_wnba_team_boxscores",
    format: "espn",
    fileName: (s) => `team_box_${String(s)}.csv`,
    // 2020 (the 22-game bubble) and seasons not listed are not checked.
    regularSeasonGames: (s) => WNBA_GAMES[s] ?? null,
    // The Commissioner's Cup final, first played 2021, is coded as a
    // regular-season game (its finalists show one extra game in the 2021
    // to 2026 files, read 2026-12-15).
    cupFinalFromSeason: 2021,
    minLeagueTeams: null,
  },
  ncaaw: {
    sourceId: "sdv-wehoop-wbb",
    leagueSlug: "ncaaw",
    releaseTag: "espn_womens_college_basketball_team_boxscores",
    format: "espn",
    fileName: (s) => `team_box_${String(s)}.csv`,
    regularSeasonGames: () => null,
    cupFinalFromSeason: null,
    // Division I women's basketball also has well over 300 teams.
    minLeagueTeams: 300,
  },
  nhl: {
    sourceId: "sdv-fastrhockey",
    leagueSlug: "nhl",
    releaseTag: "nhl_team_boxscores",
    format: "nhl",
    fileName: (s) => `team_box_${String(s)}.csv`,
    // Not checked: 2013 lockout (48), 2020 cut short, 2021 (56).
    regularSeasonGames: (s) => ([2013, 2020, 2021].includes(s) ? null : 82),
    cupFinalFromSeason: null,
    minLeagueTeams: null,
  },
  ncaaf: {
    sourceId: "sdv-cfbfastr-espn",
    leagueSlug: "ncaaf",
    releaseTag: "espn_cfb_team_box",
    format: "espn_cfb",
    fileName: (s) => `team_box_${String(s)}.csv`,
    scheduleFile: {
      releaseTag: "espn_cfb_schedules",
      fileName: (s) => `cfb_schedule_${String(s)}.csv`,
    },
    // No fixed count (12 games plus conference finals and bowls).
    regularSeasonGames: () => null,
    cupFinalFromSeason: null,
    // FBS has had 117 to 136 teams since 2004; fewer means thin coverage.
    minLeagueTeams: 110,
  },
  ...soccerDatasets(),
  // The Europa League is only in openfootball's text format (2020-21 on).
  uel: {
    sourceId: "openfootball-other",
    leagueSlug: "uel",
    releaseTag: "openfootball_el",
    format: "openfootball_txt",
    fileName: (s) => `${soccerFolder("ucl", s)}/el.txt`,
    fileUrl: (s) =>
      `https://raw.githubusercontent.com/openfootball/champions-league/master/${soccerFolder("ucl", s)}/el.txt`,
    regularSeasonGames: () => null,
    cupFinalFromSeason: null,
    minLeagueTeams: null,
  },
  nfl: {
    sourceId: "nflverse",
    leagueSlug: "nfl",
    releaseTag: "stats_team",
    repo: "nflverse/nflverse-data",
    format: "nflverse",
    fileName: (s) => `stats_team_week_${String(s)}.csv`,
    // One file for every season (games.csv); cached per run by the script.
    scheduleFile: {
      releaseTag: "schedules",
      fileName: () => "games.csv",
      repo: "nflverse/nflverse-data",
    },
    regularSeasonGames: (s) => (s <= 2020 ? 16 : 17),
    cupFinalFromSeason: null,
    minLeagueTeams: null,
  },
  mlb: {
    sourceId: "retrosheet",
    leagueSlug: "mlb",
    releaseTag: "retrosheet_gamelogs",
    format: "retrosheet",
    fileName: (s) => `gl${String(s)}.zip`,
    fileUrl: (s) => `https://www.retrosheet.org/gamelogs/gl${String(s)}.zip`,
    // Not a fixed count: ties, unplayed rainouts and tiebreakers move it.
    // Each team's game numbers are checked for gaps instead.
    regularSeasonGames: () => null,
    cupFinalFromSeason: null,
    minLeagueTeams: null,
  },
};

/** Columns a row must carry to be kept. */
export const REQUIRED_COLUMNS = [
  "game_id",
  "season",
  "season_type",
  "game_date_time",
  "team_id",
  "team_home_away",
  "team_score",
  "opponent_team_id",
  "opponent_team_score",
] as const;

/** Box-score totals kept in `stats`, by their dictionary names. */
export const STAT_COLUMNS = [
  "field_goals_made",
  "field_goals_attempted",
  "three_point_field_goals_made",
  "three_point_field_goals_attempted",
  "free_throws_made",
  "free_throws_attempted",
  "offensive_rebounds",
  "defensive_rebounds",
  "total_rebounds",
  "assists",
  "steals",
  "blocks",
  "turnovers",
  "team_turnovers",
  "total_turnovers",
  "fouls",
  "technical_fouls",
  "flagrant_fouls",
  "fast_break_points",
  "points_in_paint",
  "turnover_points",
  "largest_lead",
  "lead_changes",
] as const;

export type SeasonType = "preseason" | "regular" | "postseason" | "other";

export interface TeamGameRow {
  season: number;
  seasonType: SeasonType;
  providerGameId: string;
  providerTeamId: string;
  providerOpponentId: string;
  teamAbbreviation: string | null;
  isHome: boolean;
  teamScore: number;
  opponentScore: number;
  stats: Record<string, number | null>;
  /** The game's start; for a source with dates only (NHL), the game's
   *  date at 00:00 -05:00 with `startTimeKnown` false. */
  gameStartsAt: Date;
  startTimeKnown: boolean;
  contentHash: string;
}

export interface RejectedRow {
  line: number;
  reason: string;
}

export interface ParseResult {
  rows: TeamGameRow[];
  rejected: RejectedRow[];
  rowsRead: number;
  /** Left out on purpose, not faults: college football box rows of
   *  cancelled or postponed games; openfootball matches with no score. */
  skipped?: number;
}

/** One CSV record into fields. Handles quotes and doubled quotes. */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}

/** ESPN's season type codes: 1 preseason, 2 regular, 3 postseason. */
export function seasonTypeOf(code: string): SeasonType {
  switch (code.trim()) {
    case "1":
      return "preseason";
    case "2":
      return "regular";
    case "3":
      return "postseason";
    default:
      return "other";
  }
}

const isBlank = (v: string | undefined): boolean =>
  v === undefined || v === "" || v === "NA" || v === "null";

function intOf(v: string | undefined): number | null {
  if (isBlank(v)) return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}

/** A stat value: integers as given; the dictionary types a few as strings. */
function statOf(v: string | undefined): number | null {
  if (isBlank(v)) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * The game's start. The dictionary types `game_date_time` as a datetime in
 * America/New_York; the CSV writes it with an offset or as UTC ("Z").
 * A value without a zone is refused rather than guessed.
 */
export function parseStart(v: string): Date | null {
  const m =
    /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2})(?:\.(\d+))?)?\s*(Z|UTC|[+-]\d{2}:?\d{2})$/.exec(
      v.trim(),
    );
  if (!m) return null;
  const [, date = "", hm = "", sec = "00", frac = "", zone = ""] = m;
  const ms = frac.padEnd(3, "0").slice(0, 3);
  const tz = zone === "Z" || zone === "UTC" ? "Z" : `${zone.slice(0, 3)}:${zone.slice(-2)}`;
  const d = new Date(`${date}T${hm}:${sec}.${ms}${tz}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function hashRow(r: Omit<TeamGameRow, "contentHash">): string {
  const stable = {
    ...r,
    gameStartsAt: r.gameStartsAt.toISOString(),
    stats: Object.fromEntries(Object.entries(r.stats).sort(([a], [b]) => a.localeCompare(b))),
  };
  return createHash("sha256").update(JSON.stringify(stable)).digest("hex");
}

/** NHL box-score totals kept in `stats`, by the file's column names. */
export const NHL_STAT_COLUMNS = [
  "shots_on_goal",
  "pim",
  "hits",
  "blocked_shots",
  "giveaways",
  "takeaways",
  "power_play_goals",
  "faceoff_win_pctg",
  "saves",
  "save_pctg",
  // The goalie's goals against (shots on goal minus saves): leaves out
  // empty-net goals and the shootout goal, so it is a stat, not the score.
  "goals_against",
] as const;

const NHL_REQUIRED = ["game_id", "season", "game_date", "team_id", "home_away", "goals"] as const;

/** The NHL game id's type digits (positions 5 and 6 of 2024020001). */
export function nhlSeasonTypeOf(gameId: string): SeasonType {
  switch (gameId.slice(4, 6)) {
    case "01":
      return "preseason";
    case "02":
      return "regular";
    case "03":
      return "postseason";
    default:
      return "other";
  }
}

/**
 * fastRhockey's NHL team box file (columns read from the 2025 file,
 * 2026-12-15): one row per team per game, no opponent columns, a date and
 * no time. The opponent, and the opponent's score, come from the other row
 * of the same game (`goals_against` is the goalie's figure and misses
 * empty-net and shootout goals: 332 of 1,398 games in 2025). A game without
 * exactly two rows is rejected whole.
 */
export function parseNhlTeamBoxCsv(text: string, expectedSeason: number): ParseResult {
  const records = csvRecords(text);
  const header = (records.at(0)?.fields ?? []).map((h) => h.trim());
  const col = new Map(header.map((h, i) => [h, i] as const));
  const missing = NHL_REQUIRED.filter((c) => !col.has(c));
  if (missing.length > 0)
    throw new Error(`NHL team box file is missing columns: ${missing.join(", ")}`);
  const rejected: RejectedRow[] = [];
  let rowsRead = 0;
  type Half = { line: number; f: string[] };
  const byGame = new Map<string, Half[]>();
  const get = (f: string[], name: string): string | undefined => {
    const idx = col.get(name);
    return idx === undefined ? undefined : f[idx];
  };
  for (const { line, fields } of records.slice(1)) {
    rowsRead += 1;
    const gameId = get(fields, "game_id")?.trim();
    if (!gameId || !get(fields, "team_id")?.trim()) {
      rejected.push({ line, reason: "missing game or team id" });
      continue;
    }
    const list = byGame.get(gameId) ?? [];
    list.push({ line, f: fields });
    byGame.set(gameId, list);
  }
  const rows: TeamGameRow[] = [];
  for (const [gameId, halves] of byGame) {
    const rejectAll = (reason: string): void => {
      for (const h of halves) rejected.push({ line: h.line, reason });
    };
    if (halves.length !== 2) {
      rejectAll(`game has ${String(halves.length)} rows, not 2`);
      continue;
    }
    const built: TeamGameRow[] = [];
    for (const [i, h] of halves.entries()) {
      const other = halves.at(1 - i);
      if (other === undefined) break;
      const seasonRaw = get(h.f, "season")?.trim() ?? "";
      const season = /^\d{8}$/.test(seasonRaw) ? Number(seasonRaw.slice(4)) : intOf(seasonRaw);
      if (season !== expectedSeason) {
        rejectAll(`season ${seasonRaw} is not the file's ${String(expectedSeason)}`);
        break;
      }
      const homeAway = get(h.f, "home_away")?.trim().toLowerCase();
      if (homeAway !== "home" && homeAway !== "away") {
        rejectAll(`home/away is ${String(homeAway)}`);
        break;
      }
      const goals = intOf(get(h.f, "goals"));
      const against = intOf(get(other.f, "goals"));
      if (goals === null || against === null || goals < 0 || against < 0) {
        rejectAll("score missing or not a whole number");
        break;
      }
      const date = get(h.f, "game_date")?.trim() ?? "";
      const start = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00-05:00`) : null;
      if (!start || Number.isNaN(start.getTime())) {
        rejectAll("game date missing");
        break;
      }
      const stats: Record<string, number | null> = {};
      for (const c of NHL_STAT_COLUMNS) stats[c] = statOf(get(h.f, c));
      const abbr = get(h.f, "team_abbrev")?.trim();
      const base = {
        season,
        seasonType: nhlSeasonTypeOf(gameId),
        providerGameId: gameId,
        providerTeamId: (get(h.f, "team_id") ?? "").trim(),
        providerOpponentId: (get(other.f, "team_id") ?? "").trim(),
        teamAbbreviation: abbr ? abbr : null,
        isHome: homeAway === "home",
        teamScore: goals,
        opponentScore: against,
        stats,
        gameStartsAt: start,
        startTimeKnown: false,
      };
      built.push({ ...base, contentHash: hashRow(base) });
    }
    if (built.length === 2) rows.push(...built);
  }
  return { rows, rejected, rowsRead };
}

/**
 * Retrosheet game-log team totals, in the file's order (fields 22-49 for
 * the visitors, 50-77 for the home team; glfields.txt, read 2026-12-15).
 */
export const RETROSHEET_TEAM_STATS = [
  "at_bats",
  "hits",
  "doubles",
  "triples",
  "home_runs",
  "rbi",
  "sacrifice_hits",
  "sacrifice_flies",
  "hit_by_pitch",
  "walks",
  "intentional_walks",
  "strikeouts",
  "stolen_bases",
  "caught_stealing",
  "grounded_into_double_plays",
  "catcher_interference",
  "left_on_base",
  "pitchers_used",
  "individual_earned_runs",
  "team_earned_runs",
  "wild_pitches",
  "balks",
  "putouts",
  "assists",
  "errors",
  "passed_balls",
  "double_plays",
  "triple_plays",
] as const;

const RS_VISITOR_STATS = 21; // 0-based index of field 22
const RS_HOME_STATS = 49; // field 50
const RS_FIELDS = 77; // through the home team's triple plays

/**
 * Retrosheet's game logs: one line per regular-season game, no header, both
 * teams on the line. Each line becomes two rows, visitors then home. The
 * game id is Retrosheet's own (home team, date, game number: NYA202404040);
 * team ids are Retrosheet codes. The date has no time (`startTimeKnown`
 * false). `team_game_number` is kept so gaps in a team's games can be found.
 */
export function parseRetrosheetGameLog(text: string, expectedSeason: number): ParseResult {
  const rejected: RejectedRow[] = [];
  const rows: TeamGameRow[] = [];
  let rowsRead = 0;
  for (const { line, fields } of csvRecords(text)) {
    if (fields.length === 1 && (fields[0] ?? "").trim() === "") continue;
    rowsRead += 1;
    if (fields.length < RS_FIELDS) {
      rejected.push({
        line,
        reason: `${String(fields.length)} fields, expected at least ${String(RS_FIELDS)}`,
      });
      continue;
    }
    const f = (i: number): string => (fields[i] ?? "").trim();
    const date = f(0);
    if (!/^\d{8}$/.test(date) || Number(date.slice(0, 4)) !== expectedSeason) {
      rejected.push({ line, reason: `date ${date} is not in ${String(expectedSeason)}` });
      continue;
    }
    const visitor = f(3);
    const home = f(6);
    const vs = intOf(f(9));
    const hs = intOf(f(10));
    if (!visitor || !home || visitor === home) {
      rejected.push({ line, reason: "teams missing or the same" });
      continue;
    }
    if (vs === null || hs === null || vs < 0 || hs < 0) {
      rejected.push({ line, reason: "score missing or not a whole number" });
      continue;
    }
    const start = new Date(
      `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T00:00:00-05:00`,
    );
    const gameId = `${home}${date}${f(1) || "0"}`;
    const game = { outs: statOf(f(11)), attendance: statOf(f(17)), minutes: statOf(f(18)) };
    const side = (isHome: boolean): TeamGameRow => {
      const at = isHome ? RS_HOME_STATS : RS_VISITOR_STATS;
      const stats: Record<string, number | null> = {
        team_game_number: intOf(f(isHome ? 8 : 5)),
        ...game,
      };
      for (const [k, name] of RETROSHEET_TEAM_STATS.entries()) stats[name] = statOf(f(at + k));
      const base = {
        season: expectedSeason,
        seasonType: "regular" as const,
        providerGameId: gameId,
        providerTeamId: isHome ? home : visitor,
        providerOpponentId: isHome ? visitor : home,
        teamAbbreviation: isHome ? home : visitor,
        isHome,
        teamScore: isHome ? hs : vs,
        opponentScore: isHome ? vs : hs,
        stats,
        gameStartsAt: start,
        startTimeKnown: false,
      };
      return { ...base, contentHash: hashRow(base) };
    };
    rows.push(side(false), side(true));
  }
  return { rows, rejected, rowsRead };
}

/** College football team box columns kept as numbers, file name -> stat. */
const CFB_NUMBER_STATS: Record<string, string> = {
  firstDowns: "first_downs",
  totalYards: "total_yards",
  netPassingYards: "net_passing_yards",
  yardsPerPass: "yards_per_pass",
  rushingYards: "rushing_yards",
  rushingAttempts: "rushing_attempts",
  yardsPerRushAttempt: "yards_per_rush_attempt",
  turnovers: "turnovers",
  fumblesLost: "fumbles_lost",
  interceptions: "interceptions_thrown",
};
/** "made-attempted" columns, split into two stats. */
const CFB_PAIR_STATS: Record<string, [string, string, RegExp]> = {
  thirdDownEff: ["third_down_conversions", "third_down_attempts", /^(\d+)-(\d+)$/],
  fourthDownEff: ["fourth_down_conversions", "fourth_down_attempts", /^(\d+)-(\d+)$/],
  completionAttempts: ["completions", "pass_attempts", /^(\d+)[/-](\d+)$/],
  totalPenaltiesYards: ["penalties", "penalty_yards", /^(\d+)-(-?\d+)$/],
};

function cfbStats(get: (c: string) => string | undefined): Record<string, number | null> {
  const stats: Record<string, number | null> = {};
  for (const [col, name] of Object.entries(CFB_NUMBER_STATS)) stats[name] = statOf(get(col));
  for (const [col, [a, b, re]] of Object.entries(CFB_PAIR_STATS)) {
    const m = re.exec((get(col) ?? "").trim());
    stats[a] = m ? Number(m[1]) : null;
    stats[b] = m ? Number(m[2]) : null;
  }
  const t = /^(\d+):(\d{2})$/.exec((get("possessionTime") ?? "").trim());
  stats["possession_seconds"] = t ? Number(t[1]) * 60 + Number(t[2]) : null;
  return stats;
}

/**
 * cfbfastR's ESPN college football files (columns read from the 2024 files,
 * 2026-12-15). The team box has stats, team, home/away and game id only;
 * the schedule (one row per game) has the start, season type, both team
 * ids, scores and status. Each box row is joined to its game's schedule
 * row; a box row whose game is missing from the schedule, not final, or
 * whose team is not the schedule's team on that side is rejected.
 */
export function parseCfbTeamBoxCsv(
  boxText: string,
  scheduleText: string,
  expectedSeason: number,
): ParseResult {
  const sched = csvRecords(scheduleText);
  const sh = (sched.at(0)?.fields ?? []).map((h) => h.trim());
  const sc = new Map(sh.map((h, i) => [h, i] as const));
  const need = [
    "game_id",
    "season",
    "season_type",
    "game_date",
    "home_id",
    "away_id",
    "home_score",
    "away_score",
    "status",
  ];
  const sMissing = need.filter((c) => !sc.has(c));
  if (sMissing.length > 0)
    throw new Error(`schedule file is missing columns: ${sMissing.join(", ")}`);
  const sget = (f: string[], c: string): string => (f[sc.get(c) ?? -1] ?? "").trim();
  const games = new Map<string, string[]>();
  for (const { fields } of sched.slice(1)) {
    const id = sget(fields, "game_id");
    if (id) games.set(id, fields);
  }

  const box = csvRecords(boxText);
  const bh = (box.at(0)?.fields ?? []).map((h) => h.trim());
  const bc = new Map(bh.map((h, i) => [h, i] as const));
  const bMissing = ["game_id", "team_id", "home_away"].filter((c) => !bc.has(c));
  if (bMissing.length > 0)
    throw new Error(`team box file is missing columns: ${bMissing.join(", ")}`);
  const rows: TeamGameRow[] = [];
  const rejected: RejectedRow[] = [];
  let rowsRead = 0;
  let skipped = 0;
  for (const { line, fields } of box.slice(1)) {
    rowsRead += 1;
    const get = (c: string): string | undefined => {
      const i = bc.get(c);
      return i === undefined ? undefined : fields[i];
    };
    const gameId = (get("game_id") ?? "").trim();
    const teamId = (get("team_id") ?? "").trim();
    const side = (get("home_away") ?? "").trim().toLowerCase();
    if (!gameId || !teamId) {
      rejected.push({ line, reason: "missing game or team id" });
      continue;
    }
    const g = games.get(gameId);
    if (!g) {
      rejected.push({ line, reason: `game ${gameId} is not in the schedule` });
      continue;
    }
    if (intOf(sget(g, "season")) !== expectedSeason) {
      rejected.push({
        line,
        reason: `season ${sget(g, "season")} is not the file's ${String(expectedSeason)}`,
      });
      continue;
    }
    const status = sget(g, "status");
    if (status === "STATUS_CANCELED" || status === "STATUS_POSTPONED") {
      skipped += 1;
      continue;
    }
    if (status !== "STATUS_FINAL") {
      rejected.push({ line, reason: `game status is ${sget(g, "status") || "missing"}` });
      continue;
    }
    if (side !== "home" && side !== "away") {
      rejected.push({ line, reason: `home/away is ${side}` });
      continue;
    }
    const isHome = side === "home";
    if (teamId !== sget(g, isHome ? "home_id" : "away_id")) {
      rejected.push({ line, reason: `team ${teamId} is not the schedule's ${side} team` });
      continue;
    }
    const own = intOf(sget(g, isHome ? "home_score" : "away_score"));
    const opp = intOf(sget(g, isHome ? "away_score" : "home_score"));
    const start = parseStart(sget(g, "game_date"));
    if (own === null || opp === null || own < 0 || opp < 0) {
      rejected.push({ line, reason: "score missing or not a whole number" });
      continue;
    }
    if (!start) {
      rejected.push({
        line,
        reason: `start ${sget(g, "game_date")} has no time zone or is not a time`,
      });
      continue;
    }
    const abbr = (get("team_abbreviation") ?? "").trim();
    const base = {
      season: expectedSeason,
      seasonType: seasonTypeOf(sget(g, "season_type")),
      providerGameId: gameId,
      providerTeamId: teamId,
      providerOpponentId: sget(g, isHome ? "away_id" : "home_id"),
      teamAbbreviation: abbr ? abbr : null,
      isHome,
      teamScore: own,
      opponentScore: opp,
      stats: cfbStats(get),
      gameStartsAt: start,
      startTimeKnown: true,
    };
    rows.push({ ...base, contentHash: hashRow(base) });
  }
  return { rows, rejected, rowsRead: rowsRead - skipped, skipped };
}

/** Up to 32 characters (the id columns' width): longer names keep their
 *  first 23 characters and an 8-character hash. */
function shortId(name: string): string {
  if (name.length <= 32) return name;
  return `${name.slice(0, 23)}~${createHash("sha256").update(name).digest("hex").slice(0, 8)}`;
}

/** A round that is a knockout: playoffs, finals, round of 16 and so on. */
function soccerSeasonType(round: string): SeasonType {
  return /playoff|final|round of|knockout/i.test(round) ? "postseason" : "regular";
}

type ScorePair = [number, number];
function pairOf(v: unknown): ScorePair | null {
  return Array.isArray(v) &&
    v.length === 2 &&
    v.every((n) => typeof n === "number" && Number.isInteger(n) && n >= 0)
    ? [v[0] as number, v[1] as number]
    : null;
}

/**
 * openfootball's football.json (read 2026-12-15): `{ name, matches: [{
 * round, date, time, team1, team2, score: { ht, ft, et, p } }] }`. team1 is
 * the home side. The full-time (90-minute) score is the score; extra time
 * and penalties are kept as stats. A match with no score is unplayed and
 * skipped; a bare pair is the full-time score; anything else without a
 * full-time pair is rejected. Team ids
 * are the names (shortened past 32 characters); the game id is the date
 * and a hash of both names. Dates only: the time is local with no zone,
 * kept as `local_kickoff_minutes`.
 */
export function parseOpenfootballJson(text: string, expectedSeason: number): ParseResult {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new Error("openfootball file is not JSON");
  }
  const matches = (doc as { matches?: unknown } | null)?.matches;
  if (!Array.isArray(matches)) throw new Error("openfootball file has no matches list");
  const rows: TeamGameRow[] = [];
  const rejected: RejectedRow[] = [];
  let skipped = 0;
  for (const [idx, raw] of matches.entries()) {
    const line = idx + 1;
    const m = raw as Record<string, unknown>;
    const t1 = typeof m["team1"] === "string" ? m["team1"].trim() : "";
    const t2 = typeof m["team2"] === "string" ? m["team2"].trim() : "";
    const date = typeof m["date"] === "string" ? m["date"] : "";
    const round = typeof m["round"] === "string" ? m["round"] : "";
    const score = m["score"];
    if (
      score === undefined ||
      score === null ||
      (typeof score === "object" && !Array.isArray(score) && Object.keys(score).length === 0)
    ) {
      skipped += 1;
      continue;
    }
    if (!t1 || !t2 || t1 === t2) {
      rejected.push({ line, reason: "teams missing or the same" });
      continue;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      rejected.push({ line, reason: `date ${date} is not a date` });
      continue;
    }
    // Recent files write some results as a bare pair (seen only as [0, 0],
    // goalless draws): the full-time score with no half-time.
    const sc: Record<string, unknown> = Array.isArray(score)
      ? { ft: score }
      : typeof score === "object"
        ? (score as Record<string, unknown>)
        : {};
    const ft = pairOf(sc["ft"]);
    if (!ft) {
      rejected.push({ line, reason: "full-time score missing or not two whole numbers" });
      continue;
    }
    const ht = pairOf(sc["ht"]);
    const et = pairOf(sc["et"]);
    const pens = pairOf(sc["p"]);
    const time = typeof m["time"] === "string" ? /^(\d{1,2}):(\d{2})$/.exec(m["time"]) : null;
    const kickoff = time ? Number(time[1]) * 60 + Number(time[2]) : null;
    const start = new Date(`${date}T00:00:00-05:00`);
    const gameId = `${date}-${createHash("sha256").update(`${t1}|${t2}`).digest("hex").slice(0, 12)}`;
    for (const isHome of [true, false]) {
      const k = isHome ? 0 : 1;
      const o = 1 - k;
      const stats: Record<string, number | null> = {
        half_time_for: ht ? ht[k] : null,
        half_time_against: ht ? ht[o] : null,
        extra_time_for: et ? et[k] : null,
        extra_time_against: et ? et[o] : null,
        penalties_for: pens ? pens[k] : null,
        penalties_against: pens ? pens[o] : null,
        local_kickoff_minutes: kickoff,
      };
      const base = {
        season: expectedSeason,
        seasonType: soccerSeasonType(round),
        providerGameId: gameId,
        providerTeamId: shortId(isHome ? t1 : t2),
        providerOpponentId: shortId(isHome ? t2 : t1),
        teamAbbreviation: null,
        isHome,
        teamScore: ft[k],
        opponentScore: ft[o],
        stats,
        gameStartsAt: start,
        startTimeKnown: false,
      };
      rows.push({ ...base, contentHash: hashRow(base) });
    }
  }
  return { rows, rejected, rowsRead: matches.length - skipped, skipped };
}

const TXT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const TXT_PAIR = /^(\d+)-(\d+)$/;

/**
 * openfootball's Football.TXT (champions-league repo, el.txt; read
 * 2026-12-15): a header with `# Matches N`, round headings ("▪ Round of
 * 16"), date lines ("Thu Sep 26", the year given on the first and carried
 * forward), and match lines `[HH:MM] Team1 v Team2  score`, the time
 * carried forward too. Scores, as found in every file: `F`, `F (H)`,
 * `E a.e.t. (F, H)`, `P pen. E a.e.t. (F, H)`, `F [awarded]`, and
 * `[cancelled]` (skipped). Rows are built as for football.json; the
 * header's match count is returned so a missing match is caught.
 */
export function parseFootballTxt(
  text: string,
  expectedSeason: number,
): ParseResult & { declaredMatches: number | null } {
  const rows: TeamGameRow[] = [];
  const rejected: RejectedRow[] = [];
  let skipped = 0;
  let seen = 0;
  let declaredMatches: number | null = null;
  let round = "";
  let date: string | null = null;
  let kickoff: number | null = null;
  for (const [idx, raw] of text.split(/\r?\n/).entries()) {
    const line = idx + 1;
    const t = raw.trim();
    if (!t) continue;
    const declared = /^#\s*Matches\s+(\d+)/.exec(t);
    if (declared) {
      declaredMatches = Number(declared[1]);
      continue;
    }
    if (t.startsWith("#") || t.startsWith("=")) continue;
    if (t.startsWith("▪")) {
      round = t.slice(1).trim();
      continue;
    }
    const d = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) ([A-Z][a-z]{2}) (\d{1,2})(?: (\d{4}))?$/.exec(t);
    if (d) {
      // Group sections each restart their dates, so the year is not carried
      // forward: a stated year is used, else July to December is the
      // season's first year and January to June its second.
      const mo = TXT_MONTHS.indexOf(d[1]);
      const year = d[3] ? Number(d[3]) : mo >= 6 ? expectedSeason : expectedSeason + 1;
      date =
        mo < 0
          ? null
          : `${String(year)}-${String(mo + 1).padStart(2, "0")}-${d[2].padStart(2, "0")}`;
      continue;
    }
    const m = /^(?:(\d{1,2}):(\d{2})\s+)?(.+?)\s+v\s+(.+?)\s+(\[cancelled\]|\d+-\d+.*)$/.exec(t);
    if (!m) {
      rejected.push({ line, reason: "not a heading, date or match line" });
      continue;
    }
    seen += 1;
    // The time group is absent when the line carries the previous time.
    if (m[1]) kickoff = Number(m[1]) * 60 + Number(m[2]);
    const t1 = m[3].trim();
    const t2 = m[4].trim();
    const tail = m[5].trim();
    if (tail === "[cancelled]") {
      skipped += 1;
      continue;
    }
    if (!date) {
      rejected.push({ line, reason: "match before any dated line" });
      continue;
    }
    const sm =
      /^(\d+-\d+)(?:\s+pen\.\s+(\d+-\d+))?(\s+a\.e\.t\.)?(?:\s+\((\d+-\d+)(?:,\s*(\d+-\d+))?\))?(\s+\[awarded\])?$/.exec(
        tail,
      );
    if (!sm) {
      rejected.push({ line, reason: `score "${tail}" is not a form seen in these files` });
      continue;
    }
    const pairOfText = (v: string | undefined): ScorePair | null => {
      const p = v === undefined ? null : TXT_PAIR.exec(v);
      return p ? [Number(p[1]), Number(p[2])] : null;
    };
    const first = pairOfText(sm[1]);
    const pens = sm[2] ? pairOfText(sm[1]) : null;
    // With "pen.", the first pair is the shootout and the second the score
    // after extra time; with "a.e.t." the bracket holds full and half time.
    const afterEt = sm[2] ? pairOfText(sm[2]) : sm[3] ? first : null;
    const ft = sm[3] ? pairOfText(sm[4]) : first;
    const ht = sm[3] ? pairOfText(sm[5]) : pairOfText(sm[4]);
    if (!ft) {
      rejected.push({ line, reason: "full-time score missing" });
      continue;
    }
    if (
      date.slice(0, 4) !== String(expectedSeason) &&
      date.slice(0, 4) !== String(expectedSeason + 1)
    ) {
      rejected.push({
        line,
        reason: `date ${date} is outside the ${String(expectedSeason)} season`,
      });
      continue;
    }
    const start = new Date(`${date}T00:00:00-05:00`);
    const gameId = `${date}-${createHash("sha256").update(`${t1}|${t2}`).digest("hex").slice(0, 12)}`;
    for (const isHome of [true, false]) {
      const k = isHome ? 0 : 1;
      const o = 1 - k;
      const stats: Record<string, number | null> = {
        half_time_for: ht ? ht[k] : null,
        half_time_against: ht ? ht[o] : null,
        extra_time_for: afterEt ? afterEt[k] : null,
        extra_time_against: afterEt ? afterEt[o] : null,
        penalties_for: pens ? pens[k] : null,
        penalties_against: pens ? pens[o] : null,
        local_kickoff_minutes: kickoff,
        awarded: sm[6] ? 1 : 0,
      };
      const base = {
        season: expectedSeason,
        seasonType: soccerSeasonType(round),
        providerGameId: gameId,
        providerTeamId: shortId(isHome ? t1 : t2),
        providerOpponentId: shortId(isHome ? t2 : t1),
        teamAbbreviation: null,
        isHome,
        teamScore: ft[k],
        opponentScore: ft[o],
        stats,
        gameStartsAt: start,
        startTimeKnown: false,
      };
      rows.push({ ...base, contentHash: hashRow(base) });
    }
  }
  if (declaredMatches !== null && declaredMatches !== seen) {
    rejected.push({
      line: 0,
      reason: `header lists ${String(declaredMatches)} matches, the file has ${String(seen)}`,
    });
  }
  return { rows, rejected, rowsRead: seen - skipped, skipped, declaredMatches };
}

/** Minutes east of UTC in New York at an instant (-240 or -300). */
function newYorkOffsetMinutes(at: Date): number {
  const part = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    timeZoneName: "longOffset",
  })
    .formatToParts(at)
    .find((p) => p.type === "timeZoneName")?.value;
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(part ?? "");
  if (!m) return -300;
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

/** A New York wall-clock date and time ("2024-09-08", "13:00") in UTC. */
export function easternToUtc(date: string, time: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!d || !t) return null;
  const wall = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]));
  // The offset at the instant itself: first guess Eastern Standard Time.
  const offset = newYorkOffsetMinutes(new Date(wall + 300 * 60_000));
  return new Date(wall - offset * 60_000);
}

/** Relocated franchises: the code of the day to the current one. */
const NFL_FRANCHISE: Record<string, string> = { OAK: "LV", SD: "LAC", STL: "LA" };
const nflFranchise = (code: string): string => NFL_FRANCHISE[code] ?? code;

const NFL_ID_COLUMNS = new Set([
  "season",
  "week",
  "team",
  "season_type",
  "game_id",
  "opponent_team",
]);

/**
 * nflverse team stats by game (`stats_team_week_{season}.csv`, read
 * 2026-12-15): one row per team per game with about 140 stats, joined on
 * the nflverse game id to the schedule (`games.csv`) for the score, the
 * start (New York time, converted to UTC) and the game type. Ids are
 * nflverse's (game `2024_01_ARI_BUF`, team `ARI`). A row whose game is not
 * in the schedule, or whose team and opponent are not the game's two
 * teams (relocated franchises compared by their current code), is
 * rejected; a game with no score yet is skipped.
 */
export function parseNflverseTeamWeek(
  weekText: string,
  gamesText: string,
  expectedSeason: number,
): ParseResult {
  const sched = csvRecords(gamesText);
  const sh = (sched.at(0)?.fields ?? []).map((h) => h.trim());
  const sc = new Map(sh.map((h, i) => [h, i] as const));
  const need = [
    "game_id",
    "season",
    "game_type",
    "gameday",
    "gametime",
    "home_team",
    "away_team",
    "home_score",
    "away_score",
  ];
  const sMissing = need.filter((c) => !sc.has(c));
  if (sMissing.length > 0) throw new Error(`games file is missing columns: ${sMissing.join(", ")}`);
  const sget = (f: string[], c: string): string => (f[sc.get(c) ?? -1] ?? "").trim();
  const games = new Map<string, string[]>();
  for (const { fields } of sched.slice(1)) {
    const id = sget(fields, "game_id");
    if (id) games.set(id, fields);
  }

  const week = csvRecords(weekText);
  const header = (week.at(0)?.fields ?? []).map((h) => h.trim());
  const wMissing = ["season", "team", "game_id", "opponent_team"].filter(
    (c) => !header.includes(c),
  );
  if (wMissing.length > 0)
    throw new Error(`team stats file is missing columns: ${wMissing.join(", ")}`);
  const statCols = header
    .map((h, i) => [h, i] as const)
    .filter(([h]) => !NFL_ID_COLUMNS.has(h) && !h.endsWith("_list") && !h.endsWith("_distance"));
  const col = new Map(header.map((h, i) => [h, i] as const));
  const rows: TeamGameRow[] = [];
  const rejected: RejectedRow[] = [];
  let rowsRead = 0;
  let skipped = 0;
  for (const { line, fields } of week.slice(1)) {
    rowsRead += 1;
    const get = (c: string): string => (fields[col.get(c) ?? -1] ?? "").trim();
    const gameId = get("game_id");
    const team = get("team");
    const opp = get("opponent_team");
    const g = games.get(gameId);
    if (!g) {
      rejected.push({ line, reason: `game ${gameId || "(none)"} is not in the schedule` });
      continue;
    }
    if (intOf(get("season")) !== expectedSeason || intOf(sget(g, "season")) !== expectedSeason) {
      rejected.push({ line, reason: `season is not the file's ${String(expectedSeason)}` });
      continue;
    }
    // The schedule keeps the code of the day (OAK, SD, STL); the stats use
    // the franchise's current one, which is kept as the id.
    const home = nflFranchise(sget(g, "home_team"));
    const away = nflFranchise(sget(g, "away_team"));
    if (!((team === home && opp === away) || (team === away && opp === home))) {
      rejected.push({ line, reason: `${team} v ${opp} is not the schedule's ${away} at ${home}` });
      continue;
    }
    const isHome = team === home;
    const hs = intOf(sget(g, "home_score"));
    const as = intOf(sget(g, "away_score"));
    if (hs === null || as === null) {
      skipped += 1;
      continue;
    }
    const exact = easternToUtc(sget(g, "gameday"), sget(g, "gametime"));
    const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(sget(g, "gameday"))
      ? new Date(`${sget(g, "gameday")}T00:00:00-05:00`)
      : null;
    const start = exact ?? dateOnly;
    if (!start) {
      rejected.push({ line, reason: `game day ${sget(g, "gameday")} is not a date` });
      continue;
    }
    const stats: Record<string, number | null> = {};
    for (const [h, i] of statCols) stats[h] = statOf(fields[i]);
    const base = {
      season: expectedSeason,
      seasonType: sget(g, "game_type") === "REG" ? ("regular" as const) : ("postseason" as const),
      providerGameId: gameId,
      providerTeamId: team,
      providerOpponentId: opp,
      teamAbbreviation: team,
      isHome,
      teamScore: isHome ? hs : as,
      opponentScore: isHome ? as : hs,
      stats,
      gameStartsAt: start,
      startTimeKnown: exact !== null,
    };
    rows.push({ ...base, contentHash: hashRow(base) });
  }
  return { rows, rejected, rowsRead: rowsRead - skipped, skipped };
}

/** The dataset's parser. */
export function parseDatasetCsv(
  dataset: TeamBoxDataset,
  text: string,
  season: number,
  scheduleText?: string,
): ParseResult {
  if (dataset.format === "espn_cfb" || dataset.format === "nflverse") {
    if (scheduleText === undefined)
      throw new Error(`${dataset.leagueSlug} needs its schedule file`);
    return dataset.format === "nflverse"
      ? parseNflverseTeamWeek(text, scheduleText, season)
      : parseCfbTeamBoxCsv(text, scheduleText, season);
  }
  if (dataset.format === "openfootball") return parseOpenfootballJson(text, season);
  if (dataset.format === "openfootball_txt") return parseFootballTxt(text, season);
  if (dataset.format === "nhl") return parseNhlTeamBoxCsv(text, season);
  if (dataset.format === "retrosheet") return parseRetrosheetGameLog(text, season);
  return parseTeamBoxCsv(text, season);
}

/**
 * Teams whose game numbers (`team_game_number`, Retrosheet) skip: a
 * number missing between 1 and the team's highest is a game missing from
 * the file. Returns "TEAM: n, m" labels, at most three numbers each.
 */
export function gameNumberGaps(rows: readonly TeamGameRow[]): string[] {
  const byTeam = new Map<string, Set<number>>();
  for (const r of rows) {
    const n = r.stats["team_game_number"];
    if (typeof n !== "number") continue;
    const set = byTeam.get(r.providerTeamId) ?? new Set<number>();
    set.add(n);
    byTeam.set(r.providerTeamId, set);
  }
  const out: string[] = [];
  for (const [team, set] of [...byTeam].sort(([a], [b]) => a.localeCompare(b))) {
    const missing: number[] = [];
    const max = Math.max(...set);
    for (let i = 1; i <= max; i += 1) if (!set.has(i)) missing.push(i);
    if (missing.length > 0) {
      out.push(
        `${team}: ${missing.slice(0, 3).join(", ")}${missing.length > 3 ? ` (+${String(missing.length - 3)})` : ""}`,
      );
    }
  }
  return out;
}

/**
 * The file's records, each with the line it starts on. A quoted field may
 * hold a line break (the NBA 2006 file has some), so records are not lines.
 */
export function csvRecords(text: string): { line: number; fields: string[] }[] {
  const out: { line: number; fields: string[] }[] = [];
  let fields: string[] = [];
  let cur = "";
  let quoted = false;
  let line = 1;
  let start = 1;
  const end = (): void => {
    fields.push(cur);
    if (!(fields.length === 1 && fields[0]?.trim() === "")) out.push({ line: start, fields });
    fields = [];
    cur = "";
  };
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else {
        if (c === "\n") line += 1;
        cur += c;
      }
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      fields.push(cur);
      cur = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i += 1;
      end();
      line += 1;
      start = line;
    } else cur += c;
  }
  if (cur !== "" || fields.length > 0) end();
  return out;
}

export function parseTeamBoxCsv(text: string, expectedSeason: number): ParseResult {
  const records = csvRecords(text);
  const header = (records.at(0)?.fields ?? []).map((h) => h.trim());
  const col = new Map(header.map((h, i) => [h, i] as const));
  const missing = REQUIRED_COLUMNS.filter((c) => !col.has(c));
  if (missing.length > 0) {
    throw new Error(`team box file is missing columns: ${missing.join(", ")}`);
  }
  const rows: TeamGameRow[] = [];
  const rejected: RejectedRow[] = [];
  let rowsRead = 0;
  for (const { line, fields: f } of records.slice(1)) {
    rowsRead += 1;
    const get = (name: string): string | undefined => {
      const idx = col.get(name);
      return idx === undefined ? undefined : f[idx];
    };
    const reject = (reason: string): void => {
      rejected.push({ line, reason });
    };
    const gameId = get("game_id")?.trim();
    const teamId = get("team_id")?.trim();
    const oppId = get("opponent_team_id")?.trim();
    if (!gameId || !teamId || !oppId) {
      reject("missing game or team id");
      continue;
    }
    const season = intOf(get("season"));
    if (season !== expectedSeason) {
      reject(`season ${String(season)} is not the file's ${String(expectedSeason)}`);
      continue;
    }
    const homeAway = get("team_home_away")?.trim().toLowerCase();
    if (homeAway !== "home" && homeAway !== "away") {
      reject(`home/away is ${String(homeAway)}`);
      continue;
    }
    const teamScore = intOf(get("team_score"));
    const opponentScore = intOf(get("opponent_team_score"));
    if (teamScore === null || opponentScore === null || teamScore < 0 || opponentScore < 0) {
      reject("score missing or not a whole number");
      continue;
    }
    const start = parseStart(get("game_date_time") ?? "");
    if (!start) {
      reject("game start missing or without a time zone");
      continue;
    }
    const stats: Record<string, number | null> = {};
    for (const c of STAT_COLUMNS) stats[c] = statOf(get(c));
    const abbr = get("team_abbreviation")?.trim();
    const base = {
      season,
      seasonType: seasonTypeOf(get("season_type") ?? ""),
      providerGameId: gameId,
      providerTeamId: teamId,
      providerOpponentId: oppId,
      teamAbbreviation: abbr ? abbr : null,
      isHome: homeAway === "home",
      teamScore,
      opponentScore,
      stats,
      gameStartsAt: start,
      startTimeKnown: true,
    };
    rows.push({ ...base, contentHash: hashRow(base) });
  }
  return { rows, rejected, rowsRead };
}

export interface Completeness {
  status: "complete" | "incomplete";
  games: number;
  pairedGames: number;
  /** Games with only one side's row. */
  unpairedGames: number;
  /** Games whose two rows disagree (scores, home/away, opponent, start). */
  inconsistentGames: number;
  duplicateRows: number;
  rejectedRows: number;
  bySeasonType: Record<SeasonType, number>;
  /** Regular-season games per league team: fewest and most. */
  regularGamesPerTeam: { min: number; max: number; teams: number } | null;
  /** Teams with fewer than MIN_LEAGUE_TEAM_GAMES regular-season games
   *  (All-Star teams, opponents outside the league), left out above. */
  exhibitionTeams: number;
  firstGame: string | null;
  lastGame: string | null;
  findings: string[];
}

/**
 * The season's completeness: every game should have exactly two rows that
 * agree with each other, and (where the league fixes it) every team should
 * have played its full regular season. A season still in play is reported
 * as incomplete with that reason, not as a fault.
 *
 * `now` decides whether the season can still be in play: a season whose
 * last game is within 30 days is treated as possibly ongoing.
 */
export function checkCompleteness(
  rows: readonly TeamGameRow[],
  rejectedRows: number,
  dataset: TeamBoxDataset,
  season: number,
  now: Date,
  /** Matches the parser left out as unplayed (openfootball: no score). */
  unscored = 0,
): Completeness {
  const byGame = new Map<string, TeamGameRow[]>();
  let duplicateRows = 0;
  const seen = new Set<string>();
  for (const r of rows) {
    const key = `${r.providerGameId}:${r.providerTeamId}`;
    if (seen.has(key)) {
      duplicateRows += 1;
      continue;
    }
    seen.add(key);
    const list = byGame.get(r.providerGameId) ?? [];
    list.push(r);
    byGame.set(r.providerGameId, list);
  }
  let paired = 0;
  let unpaired = 0;
  let inconsistent = 0;
  const bySeasonType: Record<SeasonType, number> = {
    preseason: 0,
    regular: 0,
    postseason: 0,
    other: 0,
  };
  const regularByTeam = new Map<string, number>();
  for (const list of byGame.values()) {
    const first = list.at(0);
    if (first === undefined) continue;
    bySeasonType[first.seasonType] += 1;
    if (list.length !== 2) {
      unpaired += 1;
      continue;
    }
    const [a, b] = list as [TeamGameRow, TeamGameRow];
    const agrees =
      a.providerOpponentId === b.providerTeamId &&
      b.providerOpponentId === a.providerTeamId &&
      a.teamScore === b.opponentScore &&
      b.teamScore === a.opponentScore &&
      a.isHome !== b.isHome &&
      a.gameStartsAt.getTime() === b.gameStartsAt.getTime();
    if (!agrees) {
      inconsistent += 1;
      continue;
    }
    paired += 1;
    if (a.seasonType === "regular") {
      for (const r of list)
        regularByTeam.set(r.providerTeamId, (regularByTeam.get(r.providerTeamId) ?? 0) + 1);
    }
  }
  const allCounts = [...regularByTeam.values()];
  const counts = allCounts.filter((c) => c >= MIN_LEAGUE_TEAM_GAMES);
  const exhibitionTeams = allCounts.length - counts.length;
  const regularGamesPerTeam =
    counts.length > 0
      ? { min: Math.min(...counts), max: Math.max(...counts), teams: counts.length }
      : null;
  const starts = rows.map((r) => r.gameStartsAt.getTime());
  const last = starts.length > 0 ? Math.max(...starts) : null;
  const first = starts.length > 0 ? Math.min(...starts) : null;

  const findings: string[] = [];
  if (rows.length === 0) findings.push("no rows");
  if (rejectedRows > 0) findings.push(`${String(rejectedRows)} rows rejected`);
  if (duplicateRows > 0) findings.push(`${String(duplicateRows)} duplicate rows`);
  if (inconsistent > 0) findings.push(`${String(inconsistent)} games whose two rows disagree`);
  // College opponents outside the covered division can appear once; that is
  // reported for the NBA only, where every opponent is a league team.
  if (unpaired > 0 && dataset.leagueSlug === "nba")
    findings.push(`${String(unpaired)} games with one row`);
  const ongoing = last !== null && now.getTime() - last < 30 * 24 * 60 * 60 * 1000;
  if (ongoing) findings.push("season may still be in play (last game within 30 days)");
  const want =
    dataset.doubleRoundRobin && regularGamesPerTeam
      ? 2 * (regularGamesPerTeam.teams - 1)
      : dataset.regularSeasonGames(season);
  if (want !== null && regularGamesPerTeam && !ongoing) {
    // The cup final adds one game for exactly its two finalists.
    const cup = dataset.cupFinalFromSeason !== null && season >= dataset.cupFinalFromSeason;
    const over = counts.filter((c) => c > want).length;
    const ok =
      regularGamesPerTeam.min === want &&
      (regularGamesPerTeam.max === want ||
        (cup && regularGamesPerTeam.max === want + 1 && over === 2));
    if (!ok) {
      findings.push(
        `regular-season games per team ${String(regularGamesPerTeam.min)} to ${String(regularGamesPerTeam.max)}, expected ${String(want)}${cup ? ` (${String(want + 1)} for the two cup finalists)` : ""}`,
      );
    }
  }
  // A soccer file lists the whole fixture list: a match with no score is
  // one not yet played (or missing), so the season is not complete.
  if (
    (dataset.format === "openfootball" || dataset.format === "openfootball_txt") &&
    unscored > 0
  ) {
    findings.push(`${String(unscored)} matches without a score (not yet played, or missing)`);
  }
  if (dataset.format === "retrosheet") {
    const gaps = gameNumberGaps(rows);
    if (gaps.length > 0) {
      findings.push(
        `${String(gaps.length)} teams missing games by game number (${gaps.slice(0, 4).join("; ")})`,
      );
    }
  }
  if (
    dataset.minLeagueTeams !== null &&
    !ongoing &&
    rows.length > 0 &&
    (regularGamesPerTeam?.teams ?? 0) < dataset.minLeagueTeams
  ) {
    findings.push(
      `only ${String(regularGamesPerTeam?.teams ?? 0)} teams with ${String(MIN_LEAGUE_TEAM_GAMES)} or more regular-season games, expected at least ${String(dataset.minLeagueTeams)}: coverage is thin`,
    );
  }
  return {
    status: findings.length === 0 ? "complete" : "incomplete",
    games: byGame.size,
    pairedGames: paired,
    unpairedGames: unpaired,
    inconsistentGames: inconsistent,
    duplicateRows,
    rejectedRows,
    bySeasonType,
    regularGamesPerTeam,
    exhibitionTeams,
    firstGame: first === null ? null : new Date(first).toISOString(),
    lastGame: last === null ? null : new Date(last).toISOString(),
    findings,
  };
}

/**
 * Which parsed rows to insert, given the hashes already stored for the
 * same keys: new keys are inserted; a stored key with the same hash is
 * unchanged; a stored key with a different hash is revised: the first
 * copy is not overwritten (rows are insert-only) and the corrected copy is
 * stored in `team_game_stat_revisions`. `stored` holds each key's latest
 * copy, so a correction already stored counts as unchanged.
 */
export function planInsert(
  rows: readonly TeamGameRow[],
  stored: ReadonlyMap<string, string>,
): { insert: TeamGameRow[]; unchanged: number; revised: TeamGameRow[] } {
  const insert: TeamGameRow[] = [];
  const revised: TeamGameRow[] = [];
  let unchanged = 0;
  const seen = new Set<string>();
  for (const r of rows) {
    const key = `${r.providerGameId}:${r.providerTeamId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const hash = stored.get(key);
    if (hash === undefined) insert.push(r);
    else if (hash === r.contentHash) unchanged += 1;
    else revised.push(r);
  }
  return { insert, unchanged, revised };
}

/**
 * Faults that stop a season from being stored: duplicates, games whose two
 * rows disagree, no rows, or more than 1% of rows rejected. A season still
 * in play, or one-sided college games, are stored and reported.
 */
export function blockingFaults(c: Completeness, rowsRead: number): string[] {
  const out: string[] = [];
  if (c.games === 0) out.push("no rows");
  if (c.duplicateRows > 0) out.push("duplicate rows");
  if (c.inconsistentGames > 0) out.push("games whose two rows disagree");
  if (rowsRead > 0 && c.rejectedRows / rowsRead > 0.01) out.push("more than 1% of rows rejected");
  return out;
}
