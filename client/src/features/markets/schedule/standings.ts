/**
 * A schedule league's standings as the page shows them: which columns a
 * sport's table has, and what goes in each cell. Facts only.
 *
 * Pure: no React, no fetch.
 */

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
}

export interface StandingsGroup {
  name: string;
  rows: StandingsRow[];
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
