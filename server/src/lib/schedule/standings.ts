/**
 * Standings for the schedule leagues: the feed's table, cut down to the
 * few columns a reader looks for, stored once a day and served from the
 * database. Facts only. Nothing here is a price, a forecast or a
 * probability, and the feed's own playoff odds are deliberately dropped.
 *
 * The feed nests groups (league, conference, sometimes division); the
 * tables are the nodes that carry entries. Each entry's stats are a flat
 * list in which college feeds repeat names for home, road and conference
 * splits after the overall block, so a stat is always read at its FIRST
 * occurrence.
 */
import { ResilientJson } from "../sports/resilience.ts";
import { sanitizeProviderString } from "../sports/public-slate.ts";
import { SCHEDULE_LEAGUES, type RegistryLeague } from "./registry.ts";

export interface StandingsRow {
  /** 1-based place in its group. */
  rank: number;
  team: string;
  abbreviation: string;
  /** The feed's own summary, e.g. "21-5" or "10-4-1". */
  record: string | null;
  played: number | null;
  wins: number | null;
  losses: number | null;
  /** Draws (soccer) or ties. */
  ties: number | null;
  /** Hockey: overtime and shootout losses. */
  otLosses: number | null;
  /** League points, for hockey and soccer only. */
  points: number | null;
  /** Win percentage as the feed prints it, e.g. ".808". */
  pct: string | null;
  gamesBehind: string | null;
  /** Point, run or goal difference, signed, e.g. "+63". */
  diff: string | null;
  streak: string | null;
  /** The team's division, in a league whose conferences have divisions. */
  division?: string;
  /** Games behind the division's leader, where the sport counts them. */
  divisionGamesBehind?: string | null;
  /** In a ranking: the team's place in the poll before this one; null
   *  when it was not ranked then. */
  previousRank?: number | null;
}

export interface StandingsGroup {
  name: string;
  rows: StandingsRow[];
  /** `ranking`: a national poll (college), not a table of results. It is
   *  listed first and never read as a team's place in its conference. */
  kind?: "ranking";
}

export interface LeagueStandings {
  leagueId: string;
  season: string;
  groups: StandingsGroup[];
  /** ms epoch. */
  fetchedAt: number;
}

/** No table is longer than this; a feed that says otherwise is cut. */
const MAX_ROWS = 64;
const MAX_GROUPS = 48;

function rec(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function text(v: unknown, max = 64): string {
  return typeof v === "string" ? sanitizeProviderString(v).slice(0, max) : "";
}

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/** An entry's stats by name, each at its first occurrence. */
function statsOf(entry: Record<string, unknown>): Map<string, Record<string, unknown>> {
  const out = new Map<string, Record<string, unknown>>();
  const stats = entry["stats"];
  for (const raw of Array.isArray(stats) ? stats : []) {
    const s = rec(raw);
    const name = typeof s?.["name"] === "string" ? s["name"] : "";
    if (s && name !== "" && !out.has(name)) out.set(name, s);
  }
  return out;
}

const whole = (s: Record<string, unknown> | undefined): number | null => {
  const n = num(s?.["value"]) ?? num(s?.["displayValue"]);
  return n === null ? null : Math.round(n);
};
const shown = (s: Record<string, unknown> | undefined): string | null => {
  const t = text(s?.["displayValue"], 16);
  return t === "" ? null : t;
};

type Unranked = Omit<StandingsRow, "rank"> & { seed: number | null };

function parseEntry(raw: unknown, league: RegistryLeague): Unranked | null {
  const entry = rec(raw);
  const team = rec(entry?.["team"]);
  if (!entry || !team) return null;
  const name = text(team["displayName"]) || text(team["name"]) || text(team["location"]);
  if (name === "") return null;
  const stats = statsOf(entry);
  const record = shown(stats.get("overall"));
  // College football's feed gives wins and no losses; the record has both.
  // Only a plain "W-L" or "W-L-T" is read this way (soccer's is W-D-L and
  // hockey's carries points, and both have their own stats).
  const fromRecord =
    league.sportId === "soccer" || league.sportId === "hockey"
      ? null
      : /^(\d+)-(\d+)(?:-(\d+))?$/.exec(record ?? "");
  const wins = whole(stats.get("wins")) ?? num(fromRecord?.[1]);
  const losses = whole(stats.get("losses")) ?? num(fromRecord?.[2]);
  const ties = whole(stats.get("ties")) ?? num(fromRecord?.[3]);
  const otLosses = whole(stats.get("otLosses"));
  const counted = [wins, losses, ties, otLosses].filter((n): n is number => n !== null);
  // The feed's "points" means league points only where a table is ranked
  // by them; elsewhere it is an unrelated figure.
  const byPoints = league.sportId === "soccer" || league.sportId === "hockey";
  return {
    team: name,
    abbreviation: (text(team["abbreviation"], 8) || name.slice(0, 4)).toUpperCase(),
    record,
    played:
      whole(stats.get("gamesPlayed")) ??
      (counted.length > 0 ? counted.reduce((a, b) => a + b, 0) : null),
    wins,
    losses,
    ties,
    otLosses,
    points: byPoints ? whole(stats.get("points")) : null,
    pct: shown(stats.get("winPercent")),
    gamesBehind: shown(stats.get("gamesBehind")),
    diff: shown(stats.get("pointDifferential")),
    streak: shown(stats.get("streak")),
    seed: whole(stats.get("rank")) ?? whole(stats.get("playoffSeed")),
  };
}

const share = (r: Unranked): number =>
  r.wins === null || r.played === null || r.played === 0 ? -1 : r.wins / r.played;
const signed = (s: string | null): number => num(s?.replace("+", "") ?? null) ?? 0;

/**
 * A group's rows in order. The feed's own place decides when every team
 * has a different one; college feeds give every team the same seed, so
 * there the table is ordered by points, else by share of games won.
 */
function ranked(rows: Unranked[]): StandingsRow[] {
  const seeds = rows.map((r) => r.seed);
  const distinct =
    seeds.every((s): s is number => s !== null) && new Set(seeds).size === rows.length;
  const sorted = [...rows].sort((a, b) =>
    distinct
      ? (a.seed ?? 0) - (b.seed ?? 0)
      : (b.points ?? -1) - (a.points ?? -1) ||
        share(b) - share(a) ||
        (b.wins ?? 0) - (a.wins ?? 0) ||
        signed(b.diff) - signed(a.diff) ||
        a.team.localeCompare(b.team),
  );
  return sorted.map(({ seed: _seed, ...row }, i) => ({ rank: i + 1, ...row }));
}

/** The feed's standings payload as a league's tables; null when it has none. */
export function parseStandings(
  payload: unknown,
  league: RegistryLeague,
  fetchedAt: number,
): LeagueStandings | null {
  const groups: StandingsGroup[] = [];
  let season = "";
  const walk = (node: Record<string, unknown>, depth: number): void => {
    if (depth > 4 || groups.length >= MAX_GROUPS) return;
    const standings = rec(node["standings"]);
    const entries = standings?.["entries"];
    if (Array.isArray(entries) && entries.length > 0) {
      const rows = entries
        .slice(0, MAX_ROWS)
        .map((e) => parseEntry(e, league))
        .filter((r): r is Unranked => r !== null);
      if (rows.length > 0) {
        season ||= text(standings?.["seasonDisplayName"], 96);
        groups.push({ name: text(node["name"], 96) || league.displayName, rows: ranked(rows) });
      }
    }
    const children = node["children"];
    for (const child of Array.isArray(children) ? children : []) {
      const c = rec(child);
      if (c) walk(c, depth + 1);
    }
  };
  const root = rec(payload);
  if (!root) return null;
  walk(root, 0);
  if (groups.length === 0) return null;
  season ||= text(rec(root["season"])?.["displayName"], 96);
  return { leagueId: league.leagueId, season, groups, fetchedAt };
}

/** The feed's standings path for a league. */
export function standingsPath(league: RegistryLeague): string {
  return `/apis/v2/sports/${league.providerKey}/standings`;
}

/** Leagues whose conferences are split into divisions. */
const DIVISION_LEAGUES: ReadonlySet<string> = new Set(["nba", "nhl", "mlb"]);
export const hasDivisions = (league: RegistryLeague): boolean =>
  DIVISION_LEAGUES.has(league.leagueId);

/** The same feed one level down: a table per division. */
export function divisionsPath(league: RegistryLeague): string {
  return `${standingsPath(league)}?level=3`;
}

export interface TeamDivision {
  division: string;
  gamesBehind: string | null;
}

/**
 * The division-level payload as each team's division, by team name. A
 * division is a table that sits under a conference, so a table directly
 * under the league (a conference with no divisions) names none.
 */
export function parseDivisions(payload: unknown): Map<string, TeamDivision> {
  const out = new Map<string, TeamDivision>();
  const walk = (node: Record<string, unknown>, depth: number): void => {
    if (depth > 4) return;
    const entries = rec(node["standings"])?.["entries"];
    const division = text(node["name"], 96);
    if (depth >= 2 && division !== "" && Array.isArray(entries)) {
      for (const raw of entries.slice(0, MAX_ROWS)) {
        const entry = rec(raw);
        const team = rec(entry?.["team"]);
        const name = team
          ? text(team["displayName"]) || text(team["name"]) || text(team["location"])
          : "";
        if (!entry || name === "" || out.has(name)) continue;
        out.set(name, { division, gamesBehind: shown(statsOf(entry).get("gamesBehind")) });
      }
    }
    const children = node["children"];
    for (const child of Array.isArray(children) ? children : []) {
      const c = rec(child);
      if (c) walk(c, depth + 1);
    }
  };
  const root = rec(payload);
  if (root) walk(root, 0);
  return out;
}

/**
 * `standings` with each team's division on its row. All or nothing: the
 * divisions are added only when every team has one and every conference
 * holds at least two, so a page never shows half a set of division tables.
 */
export function withDivisions(
  standings: LeagueStandings,
  divisions: ReadonlyMap<string, TeamDivision>,
): LeagueStandings {
  const complete = standings.groups.every(
    (g) =>
      g.rows.every((r) => divisions.has(r.team)) &&
      new Set(g.rows.map((r) => divisions.get(r.team)?.division)).size >= 2,
  );
  if (!complete) return standings;
  return {
    ...standings,
    groups: standings.groups.map((g) => ({
      ...g,
      rows: g.rows.map((r) => {
        const d = divisions.get(r.team);
        return d ? { ...r, division: d.division, divisionGamesBehind: d.gamesBehind } : r;
      }),
    })),
  };
}

/** Leagues with a national poll. */
export const hasRanking = (league: RegistryLeague): boolean => league.leagueId.startsWith("ncaa");

/** The feed's polls for a college league. */
export function rankingPath(league: RegistryLeague): string {
  return `/apis/site/v2/sports/${league.providerKey}/rankings`;
}

/** The most places a poll has. */
const MAX_POLL = 25;

/**
 * The feed's first poll as a table: the one it leads with (the AP Top 25
 * for basketball; for football the playoff committee's ranking once it is
 * published, the AP poll before). Named with its week, e.g. "AP Top 25
 * (Week 6)". Only places 1 to 25 are kept, in order; teams tied on a place both stay. Null when the feed
 * has no poll.
 */
export function parseRanking(payload: unknown): StandingsGroup | null {
  const polls = rec(payload)?.["rankings"];
  for (const raw of Array.isArray(polls) ? polls : []) {
    const poll = rec(raw);
    const ranks = poll?.["ranks"];
    if (!poll || !Array.isArray(ranks)) continue;
    // Two teams can share a place (a tie in the voting); a team is listed once.
    const seen = new Set<string>();
    const rows: StandingsRow[] = [];
    for (const r of ranks) {
      const entry = rec(r);
      const team = rec(entry?.["team"]);
      const place = num(entry?.["current"]);
      if (!entry || !team || place === null || !Number.isInteger(place)) continue;
      if (place < 1 || place > MAX_POLL) continue;
      const name =
        text(team["displayName"]) ||
        [text(team["location"]), text(team["name"])].filter(Boolean).join(" ");
      if (name === "" || seen.has(name)) continue;
      seen.add(name);
      const record = text(entry["recordSummary"], 16) || null;
      const parts = /^(\d+)-(\d+)$/.exec(record ?? "");
      const wins = num(parts?.[1]);
      const losses = num(parts?.[2]);
      const before = num(entry["previous"]);
      rows.push({
        rank: place,
        team: name,
        abbreviation: (text(team["abbreviation"], 8) || name.slice(0, 4)).toUpperCase(),
        record,
        played: wins !== null && losses !== null ? wins + losses : null,
        wins,
        losses,
        ties: null,
        otLosses: null,
        points: null,
        pct: null,
        gamesBehind: null,
        diff: null,
        streak: null,
        previousRank: before !== null && before >= 1 && before <= MAX_POLL ? before : null,
      });
    }
    if (rows.length === 0) continue;
    const pollName = text(poll["name"], 64) || text(poll["shortName"], 64) || "Rankings";
    const week = text(rec(poll["occurrence"])?.["displayValue"], 24);
    return {
      name: week === "" ? pollName : `${pollName} (${week})`,
      rows: rows.sort((a, b) => a.rank - b.rank),
      kind: "ranking",
    };
  }
  return null;
}

/**
 * `standings` with the poll as its first table, replacing any earlier one.
 * The poll gives each team's record on the day it was published, which can
 * be a game or two old; a ranked team found in exactly one conference
 * table, by its full name, takes that table's record instead, so the two
 * tables agree. A team not found keeps the poll's record.
 */
export function withRanking(standings: LeagueStandings, ranking: StandingsGroup): LeagueStandings {
  const tables = standings.groups.filter((g) => g.kind !== "ranking");
  const current = new Map<string, StandingsRow[]>();
  for (const table of tables) {
    for (const row of table.rows) {
      const key = plain(row.team);
      current.set(key, [...(current.get(key) ?? []), row]);
    }
  }
  const rows = ranking.rows.map((row) => {
    const found = current.get(plain(row.team));
    const own = found?.length === 1 ? found[0] : undefined;
    if (!own || own.wins === null || own.losses === null) return row;
    return {
      ...row,
      record: own.record,
      played: own.played,
      wins: own.wins,
      losses: own.losses,
    };
  });
  return { ...standings, groups: [{ ...ranking, rows }, ...tables] };
}

/** What the standings pass needs from a feed and a store; tests pass fakes. */
export interface StandingsFeed {
  read(league: RegistryLeague): Promise<LeagueStandings | null>;
}
export interface StandingsStore {
  save(standings: LeagueStandings): Promise<void>;
}

const ESPN_HOSTS = ["https://site.api.espn.com", "https://site.web.api.espn.com"] as const;
/** Asked once a run; this only collapses a retry. */
const STANDINGS_TTL_MS = 60_000;

export class EspnStandingsFeed implements StandingsFeed {
  private readonly http: ResilientJson;

  constructor(fetchImpl: typeof fetch = fetch) {
    this.http = new ResilientJson(ESPN_HOSTS, fetchImpl);
  }

  async read(league: RegistryLeague): Promise<LeagueStandings | null> {
    const path = standingsPath(league);
    const res = await this.http.get<unknown>(path, path, STANDINGS_TTL_MS);
    // An old copy served on failure is not written over a stored table.
    if (res.delayed) throw new Error("standings feed is delayed");
    const standings = parseStandings(res.value, league, res.fetchedAt);
    if (standings && hasRanking(league)) {
      // A second call for the national poll. When it fails the conference
      // tables are still stored, without it, and the next run adds it back.
      try {
        const polls = rankingPath(league);
        const poll = await this.http.get<unknown>(polls, polls, STANDINGS_TTL_MS);
        const ranking = poll.delayed ? null : parseRanking(poll.value);
        return ranking ? withRanking(standings, ranking) : standings;
      } catch {
        return standings;
      }
    }
    if (!standings || !hasDivisions(league)) return standings;
    // A second call for the divisions. When it fails the conference tables
    // are still stored, without divisions, and the next run adds them back.
    try {
      const below = divisionsPath(league);
      const div = await this.http.get<unknown>(below, below, STANDINGS_TTL_MS);
      return div.delayed ? standings : withDivisions(standings, parseDivisions(div.value));
    } catch {
      return standings;
    }
  }
}

export interface StandingsRun {
  mode: "standings";
  /** League id to the number of teams stored. */
  stored: Record<string, number>;
  /** Leagues whose feed had no table (stored table left as it was). */
  empty: string[];
  /** Leagues with divisions whose table was stored without them this run. */
  noDivisions: string[];
  /** College leagues whose tables were stored without the poll this run. */
  noRanking: string[];
  errors: Record<string, string>;
}

/**
 * Read and store every schedule league's standings, one feed call each.
 * A league that fails or has no table leaves its stored table untouched
 * and never stops the others.
 */
export async function runStandingsSync(
  feed: StandingsFeed,
  store: StandingsStore,
  only?: string,
): Promise<StandingsRun> {
  const run: StandingsRun = {
    mode: "standings",
    stored: {},
    empty: [],
    noDivisions: [],
    noRanking: [],
    errors: {},
  };
  for (const league of SCHEDULE_LEAGUES) {
    if (league.fetch === "none" || (only !== undefined && league.leagueId !== only)) continue;
    try {
      const standings = await feed.read(league);
      if (!standings) {
        run.empty.push(league.leagueId);
        continue;
      }
      await store.save(standings);
      if (hasDivisions(league) && !standings.groups.some((g) => g.rows.some((r) => r.division))) {
        run.noDivisions.push(league.leagueId);
      }
      if (hasRanking(league) && !standings.groups.some((g) => g.kind === "ranking")) {
        run.noRanking.push(league.leagueId);
      }
      run.stored[league.leagueId] = standings.groups.reduce((n, g) => n + g.rows.length, 0);
    } catch (err) {
      run.errors[league.leagueId] = err instanceof Error ? err.message : String(err);
    }
  }
  return run;
}

/** A team's line in its league's stored table, for a game's facts card. */
export interface TeamStanding {
  /** Place in its table; null where the stored order is not the league's
   *  official one (college conferences, see `ranked`). */
  place: number | null;
  /** Teams in that table. */
  of: number;
  /** The table's name; null when the league has a single table. */
  group: string | null;
  record: string | null;
  points: number | null;
  /** The season the table is for, as the feed names it. */
  season: string;
  /** ms epoch: when the table was read from the feed. */
  updatedAt: number;
  /** College: the team's place in the stored national poll and the
   *  poll's name ("AP Top 25 (Week 6)"). Absent for an unranked team. */
  ranking?: { place: number; poll: string };
}

/** A stored table older than this is not quoted on a card. */
export const STANDING_MAX_AGE_MS = 3 * 86_400_000;

const plain = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * `team`'s line in `standings`, found by its full name, or by its
 * abbreviation when exactly one team in the league has it (college
 * abbreviations repeat). Null when it is not in the table.
 */
export function teamStanding(
  standings: LeagueStandings,
  team: { name: string; abbreviation: string | null },
): TeamStanding | null {
  const name = plain(team.name);
  const abbreviation = plain(team.abbreviation ?? "");
  // A poll is not a conference table: a ranked team's line is its
  // conference's, and the poll never makes a team count twice.
  const tables = standings.groups.filter((g) => g.kind !== "ranking");
  const hits = (match: (r: StandingsRow) => boolean) =>
    tables.flatMap((g) => g.rows.filter(match).map((row) => ({ g, row })));
  let found = hits((r) => plain(r.team) === name);
  if (found.length !== 1 && abbreviation !== "") {
    found = hits((r) => plain(r.abbreviation) === abbreviation);
  }
  const hit = found.length === 1 ? found[0] : undefined;
  if (!hit) return null;
  // Its place in the national poll, by its full name only: the poll and
  // the conference tables name a team the same way.
  const poll = standings.groups.find((g) => g.kind === "ranking");
  const ranked = poll?.rows.filter((r) => plain(r.team) === plain(hit.row.team));
  const ranking =
    poll && ranked?.length === 1 && ranked[0]
      ? { place: ranked[0].rank, poll: poll.name }
      : undefined;
  return {
    place: standings.leagueId.startsWith("ncaa") ? null : hit.row.rank,
    of: hit.g.rows.length,
    group: tables.length > 1 ? hit.g.name : null,
    record: hit.row.record,
    points: hit.row.points,
    season: standings.season,
    updatedAt: standings.fetchedAt,
    ...(ranking ? { ranking } : {}),
  };
}

/**
 * Whether a stored table may be quoted on `game`'s card: the game is not
 * over, the table is recent, it is for the season the league's row
 * describes, and the game falls inside that season. Between seasons the
 * stored table is last season's, so a card for next season's opener
 * shows none.
 */
export function standingApplies(
  standings: Pick<LeagueStandings, "season" | "fetchedAt">,
  game: { startsAt: number; status: string },
  season: { label: string; startsAt: number | null; endsAt: number | null } | null,
  now: number,
): boolean {
  if (game.status === "final" || season === null) return false;
  if (now - standings.fetchedAt > STANDING_MAX_AGE_MS) return false;
  if (plain(standings.season) !== plain(season.label)) return false;
  if (season.startsAt === null || season.endsAt === null) return false;
  return game.startsAt >= season.startsAt && game.startsAt <= season.endsAt;
}
