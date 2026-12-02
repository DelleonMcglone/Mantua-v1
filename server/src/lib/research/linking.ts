/**
 * Task 030 — entity linking: a record's source ids and names to Mantua's
 * canonical ids (Task 004 GSIS player ids, `nfl:XX` team keys, Task 001
 * game ids). The crosswalk is nflverse's weekly roster, which carries
 * each player's GSIS, ESPN and Sportradar ids. An id always links. A name
 * links only when exactly one rostered player has it on a team the record
 * names; otherwise (a common name, or no team) the name is left
 * unconfirmed and the finding is not linked to anyone by it.
 */

import { readCsv, str } from "../adjust/csv.ts";
import { teamCode } from "../adjust/teams.ts";
import type { CanonicalGame } from "../odds/schedule.ts";
import type { Entities, SourceRecord } from "./types.ts";

export interface RosterPlayer {
  gsisId: string;
  name: string;
  team: string;
  position: string;
}
export interface Crosswalk {
  byEspn: Map<string, RosterPlayer>;
  bySportradar: Map<string, RosterPlayer>;
  byGsis: Map<string, RosterPlayer>;
  byName: Map<string, RosterPlayer[]>;
}

export const normName = (s: string): string =>
  s
    .toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, "")
    .replace(/[^a-z ]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/**
 * @param csv an nflverse `roster_weekly_{season}.csv`; the latest week per player wins
 */
export function parseCrosswalk(csv: string): Crosswalk {
  const latest = new Map<string, { week: number; row: Record<string, string> }>();
  for (const r of readCsv(csv)) {
    const id = str(r["gsis_id"]);
    const week = Number(r["week"]);
    if (!id) continue;
    const prev = latest.get(id);
    if (!prev || week >= prev.week) latest.set(id, { week, row: r });
  }
  const cw: Crosswalk = {
    byEspn: new Map(),
    bySportradar: new Map(),
    byGsis: new Map(),
    byName: new Map(),
  };
  for (const [gsisId, { row }] of latest) {
    const p: RosterPlayer = {
      gsisId,
      name: row["full_name"] ?? "",
      team: teamCode(row["team"] ?? ""),
      position: row["position"] ?? "",
    };
    cw.byGsis.set(gsisId, p);
    const espn = str(row["espn_id"]);
    const sr = str(row["sportradar_id"]);
    if (espn) cw.byEspn.set(espn, p);
    if (sr) cw.bySportradar.set(sr, p);
    const n = normName(p.name);
    cw.byName.set(n, [...(cw.byName.get(n) ?? []), p]);
  }
  return cw;
}

export interface Linked {
  entities: Entities;
  /** Names that could not be tied to one player. */
  unconfirmed: string[];
}

/** A team's game a record is about: the first kickoff no earlier than 6 h before publication, within 10 days. */
export function gameFor(
  team: string,
  publishedMs: number,
  games: readonly CanonicalGame[],
): string | null {
  const key = `nfl:${team}`;
  const next = games
    .filter((g) => g.homeTeamKey === key || g.awayTeamKey === key)
    .filter((g) => g.kickoffMs >= publishedMs - 6 * 3_600_000)
    .filter((g) => g.kickoffMs <= publishedMs + 10 * 86_400_000)
    .sort((a, b) => a.kickoffMs - b.kickoffMs)
    .at(0);
  return next?.gameId ?? null;
}

/**
 * @param r a source record
 * @param cw the roster crosswalk
 * @param games the canonical schedule
 * @returns canonical entities and the names left unconfirmed
 */
export function link(r: SourceRecord, cw: Crosswalk, games: readonly CanonicalGame[]): Linked {
  const players = new Map<string, RosterPlayer>();
  const add = (p: RosterPlayer | undefined) => p && players.set(p.gsisId, p);
  r.hints.gsisIds.forEach((id) => add(cw.byGsis.get(id)));
  r.hints.espnAthleteIds.forEach((id) => add(cw.byEspn.get(id)));
  r.hints.sportradarPlayerIds.forEach((id) => add(cw.bySportradar.get(id)));
  // Each name a source gives comes with that player's id; when every id linked, the names
  // are those players (a nickname such as "Dax" for "Daxton" included).
  const ids =
    r.hints.gsisIds.length + r.hints.espnAthleteIds.length + r.hints.sportradarPlayerIds.length;
  const allIdsLinked = ids > 0 && players.size === ids && r.hints.names.length <= ids;
  const unconfirmed: string[] = [];
  for (const name of allIdsLinked ? [] : r.hints.names) {
    const n = normName(name);
    if ([...players.values()].some((p) => normName(p.name) === n)) continue;
    const onTeam = (cw.byName.get(n) ?? []).filter((p) => r.hints.teams.includes(p.team));
    if (onTeam.length === 1) add(onTeam[0]);
    else unconfirmed.push(name);
  }
  const teams = [
    ...new Set([...r.hints.teams, ...[...players.values()].map((p) => p.team)]),
  ].filter(Boolean);
  const gameIds = [
    ...new Set(
      teams.map((t) => gameFor(t, r.publishedMs, games)).filter((g): g is string => g !== null),
    ),
  ];
  return {
    entities: {
      gameIds,
      teamKeys: teams.map((t) => `nfl:${t}`),
      playerIds: [...players.keys()],
    },
    unconfirmed,
  };
}
