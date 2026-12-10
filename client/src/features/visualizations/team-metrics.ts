/**
 * Task 116 — the paired team metrics a record supports: win rate, points
 * scored per game and points allowed per game. Yards, third-down and
 * red-zone figures are in no tool result, so they are not drawn. Each side
 * says how many games its value rests on. Pure.
 */
import { count, rec, str } from "./guards.ts";
import type { ComparisonMetric, TeamComparison } from "./visualization-types.ts";

/** One team's record, as far as a tool result stated it. */
export interface TeamLine {
  name: string;
  season: string;
  seasonType: string;
  wins: number;
  losses: number;
  ties: number;
  pointsFor: number | null;
  pointsAgainst: number | null;
  asOf: string | null;
  source: string;
}

/**
 * A record block (`wins`, `losses`, `ties`, optional points) as a TeamLine.
 * @param name the team's display name
 * @param raw the record object from a tool result
 * @param fallback season, as-of and source when the block does not carry them
 * @returns null when the block is not a record with at least one game
 */
export function teamLine(
  name: string | null,
  raw: unknown,
  fallback: { season?: string | null; asOf?: string | null; source: string; points?: unknown },
): TeamLine | null {
  const r = rec(raw);
  const wins = count(r?.["wins"]);
  const losses = count(r?.["losses"]);
  const season = str(r?.["season"]) ?? fallback.season ?? null;
  if (!name || !r || wins === null || losses === null || season === null) return null;
  const ties = count(r["ties"]) ?? 0;
  if (wins + losses + ties === 0) return null;
  const points = rec(fallback.points) ?? r;
  return {
    name,
    season,
    seasonType: str(r["seasonType"]) ?? "regular",
    wins,
    losses,
    ties,
    pointsFor: count(points["pointsFor"]),
    pointsAgainst: count(points["pointsAgainst"]),
    asOf: str(r["asOf"]) ?? str(r["updatedAt"]) ?? fallback.asOf ?? null,
    source: fallback.source,
  };
}

const games = (t: TeamLine): number => t.wins + t.losses + t.ties;
const recordText = (t: TeamLine): string =>
  `${String(t.wins)}-${String(t.losses)}${t.ties ? `-${String(t.ties)}` : ""}, ${String(games(t))} games`;
const perGame = (total: number | null, t: TeamLine): number | null =>
  total === null ? null : Math.round((total / games(t)) * 10) / 10;

/**
 * @param left the first team's record
 * @param right the second team's record, of the same season
 * @returns the comparison, or null when the seasons differ or no metric has both sides
 */
export function recordComparison(left: TeamLine, right: TeamLine): TeamComparison | null {
  if (left.season !== right.season || left.seasonType !== right.seasonType) return null;
  if (left.name === right.name) return null;
  const metric = (
    key: string,
    label: string,
    unit: string,
    decimals: number,
    lowerIsBetter: boolean,
    of: (t: TeamLine) => number | null,
  ): ComparisonMetric => ({
    key,
    label,
    unit,
    decimals,
    lowerIsBetter,
    left: of(left),
    right: of(right),
    leftNote: recordText(left),
    rightNote: recordText(right),
  });
  const metrics = [
    metric("winRate", "Win rate", "%", 0, false, (t) =>
      Math.round(((t.wins + t.ties / 2) / games(t)) * 100),
    ),
    metric("pointsFor", "Points scored per game", "pts", 1, false, (t) => perGame(t.pointsFor, t)),
    metric("pointsAgainst", "Points allowed per game", "pts", 1, true, (t) =>
      perGame(t.pointsAgainst, t),
    ),
  ].filter((m) => m.left !== null && m.right !== null);
  if (metrics.length === 0) return null;
  const asOf = [left.asOf, right.asOf].filter((x): x is string => x !== null).sort()[0] ?? null;
  return {
    kind: "team_comparison",
    id: `team_comparison:record:${[left.name, right.name].sort().join("|")}`,
    title: `${left.name} and ${right.name}, ${left.season} ${left.seasonType} season`,
    left: left.name,
    right: right.name,
    source: left.source === right.source ? left.source : `${left.source}; ${right.source}`,
    asOf,
    notes: [],
    metrics,
  };
}
