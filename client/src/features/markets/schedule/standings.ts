/**
 * A schedule league's standings as the page shows them: which columns a
 * sport's table has, and what goes in each cell. Facts only.
 *
 * Pure: no React, no fetch.
 */
import { normalize } from "./team-filter.ts";

/** One team's line, as `GET /api/sports/standings` returns it. */
export interface StandingsRow {
  rank: number;
  team: string;
  abbreviation: string;
  record: string | null;
  played: number | null;
  wins: number | null;
  losses: number | null;
  ties: number | null;
  otLosses: number | null;
  points: number | null;
  pct: string | null;
  gamesBehind: string | null;
  diff: string | null;
  streak: string | null;
  /** The team's division, in a league whose conferences have divisions. */
  division?: string;
  /** Games behind the division's leader. */
  divisionGamesBehind?: string | null;
  /** In a poll: the team's place in the poll before; null when it was
   *  not ranked then. */
  previousRank?: number | null;
}

export interface StandingsGroup {
  name: string;
  rows: StandingsRow[];
  /** `ranking`: a national poll (college), listed before the conference
   *  tables. */
  kind?: "ranking";
}

export interface Standings {
  season: string;
  /** ISO 8601 UTC. */
  updatedAt: string;
  groups: StandingsGroup[];
}

export interface Column {
  key: string;
  /** The short header. */
  label: string;
  /** The header read out in full. */
  title: string;
  cell: (row: StandingsRow) => string;
  /** Left out on a narrow screen. */
  wide?: boolean;
  /** The figure the table is ranked by. */
  strong?: boolean;
}

const n = (v: number | null): string => (v === null ? "" : String(v));
const s = (v: string | null): string => v ?? "";

const PLAYED: Column = { key: "played", label: "P", title: "Played", cell: (r) => n(r.played) };
const WINS: Column = { key: "wins", label: "W", title: "Wins", cell: (r) => n(r.wins) };
const LOSSES: Column = { key: "losses", label: "L", title: "Losses", cell: (r) => n(r.losses) };
const POINTS: Column = {
  key: "points",
  label: "Pts",
  title: "Points",
  cell: (r) => n(r.points),
  strong: true,
};

/** A sport's columns, after the place and the team. */
export function columnsFor(sportId: string): Column[] {
  if (sportId === "soccer") {
    return [
      PLAYED,
      WINS,
      { key: "draws", label: "D", title: "Draws", cell: (r) => n(r.ties) },
      LOSSES,
      { key: "diff", label: "GD", title: "Goal difference", cell: (r) => s(r.diff), wide: true },
      POINTS,
    ];
  }
  if (sportId === "hockey") {
    return [
      { ...PLAYED, label: "GP", title: "Games played" },
      WINS,
      LOSSES,
      { key: "otl", label: "OTL", title: "Overtime losses", cell: (r) => n(r.otLosses) },
      POINTS,
    ];
  }
  return [
    WINS,
    LOSSES,
    { key: "pct", label: "Pct", title: "Share of games won", cell: (r) => s(r.pct), strong: true },
    { key: "gb", label: "GB", title: "Games behind", cell: (r) => s(r.gamesBehind) },
    { key: "streak", label: "Strk", title: "Streak", cell: (r) => s(r.streak), wide: true },
  ];
}

/**
 * Each ranked team's place in the league's national poll, by normalized
 * full name, for marking it in its conference table. Empty when the
 * league has no poll. A name the poll lists twice is left out.
 */
export function pollPlaces(groups: readonly StandingsGroup[]): Map<string, number> {
  const out = new Map<string, number>();
  const twice = new Set<string>();
  for (const row of groups.find((g) => g.kind === "ranking")?.rows ?? []) {
    const name = normalize(row.team);
    if (out.has(name)) twice.add(name);
    out.set(name, row.rank);
  }
  for (const name of twice) out.delete(name);
  return out;
}

/** What the "Last" column says for a team that was not in the poll before. */
export const NOT_RANKED = "NR";

/**
 * A poll's columns: the record, then the place the team held in the poll
 * before ("NR" when it was not ranked). A poll stored before that place
 * was kept has no such column.
 */
export function rankingColumns(group: StandingsGroup): Column[] {
  const known = group.rows.some((r) => r.previousRank !== undefined);
  const last: Column = {
    key: "last",
    label: "Last",
    title: "Place in the poll before",
    cell: (r) => (r.previousRank == null ? NOT_RANKED : String(r.previousRank)),
  };
  return filledColumns(known ? [WINS, LOSSES, last] : [WINS, LOSSES], [group]);
}

/** Columns that have a value in at least one row: college football's feed
 *  has no win share, so its table does not show an empty column. */
export function filledColumns(
  columns: readonly Column[],
  groups: readonly StandingsGroup[],
): Column[] {
  return columns.filter((c) => groups.some((g) => g.rows.some((r) => c.cell(r) !== "")));
}

/** A league with more tables than this shows one at a time, picked from a list. */
export const GROUPS_SHOWN_AT_ONCE = 3;

/** "Updated Dec 13". */
export function updatedLine(updatedAt: string, locale?: string): string {
  const t = Date.parse(updatedAt);
  if (!Number.isFinite(t)) return "";
  return `Updated ${new Date(t).toLocaleDateString(locale, { month: "short", day: "numeric" })}`;
}

/** A league with at least this many teams gets the search box. */
export const SEARCH_MIN_TEAMS = 20;
/** The most teams one search lists. */
export const SEARCH_MAX_TEAMS = 25;

/**
 * The teams a search finds, across every table, each still under its own
 * table's name and with its own place. Every word typed must start a word
 * of the team's name or be the start of its abbreviation, like the search
 * on a day's games. `more` says the list was cut. An empty search finds
 * nothing: the page shows its tables as usual.
 */
export function findTeams(
  groups: readonly StandingsGroup[],
  query: string,
): { groups: StandingsGroup[]; count: number; more: boolean } {
  const words = normalize(query).split(" ").filter(Boolean);
  if (words.length === 0) return { groups: [], count: 0, more: false };
  const out: StandingsGroup[] = [];
  let count = 0;
  let more = false;
  for (const group of groups) {
    const rows = group.rows.filter((row) => {
      const nameWords = normalize(row.team).split(" ");
      const abbreviation = normalize(row.abbreviation);
      return words.every(
        (w) => nameWords.some((n) => n.startsWith(w)) || abbreviation.startsWith(w),
      );
    });
    const room = SEARCH_MAX_TEAMS - count;
    if (rows.length > room) more = true;
    const kept = rows.slice(0, Math.max(room, 0));
    // A found table stays what it was: a poll keeps its own columns.
    if (kept.length > 0) out.push({ ...group, rows: kept });
    count += kept.length;
  }
  return { groups: out, count, more };
}

/** Whether the stored tables can also be shown by division: every team
 *  has one. */
export function hasDivisions(groups: readonly StandingsGroup[]): boolean {
  return groups.length > 0 && groups.every((g) => g.rows.every((r) => r.division !== undefined));
}

/**
 * The same teams as one table per division. Conferences stay in their
 * order and each one's divisions follow by name. A division's order is
 * its teams' order in the conference table, numbered from 1, and games
 * behind are counted from the division's leader.
 */
export function divisionGroups(groups: readonly StandingsGroup[]): StandingsGroup[] {
  const out: StandingsGroup[] = [];
  for (const group of groups) {
    const names = [...new Set(group.rows.map((r) => r.division ?? ""))]
      .filter((d) => d !== "")
      .sort((a, b) => a.localeCompare(b));
    for (const name of names) {
      const rows = group.rows
        .filter((r) => r.division === name)
        .map((r, i) => ({ ...r, rank: i + 1, gamesBehind: r.divisionGamesBehind ?? null }));
      out.push({ name, rows });
    }
  }
  return out;
}
