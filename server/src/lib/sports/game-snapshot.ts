/**
 * One source of truth per game (owner's report, 2026-12-07).
 *
 * The quick brief said Dallas had the better margin while the dossier
 * showed Seattle +45 against Dallas +24, counted an August preseason game
 * as a meeting, and called a drop in Seattle's price a move toward
 * Seattle. Each output had worked its facts out for itself. Here they are
 * worked out once: the brief, the slate and the dossier read this
 * snapshot, and nothing else states a record, a differential, a meeting,
 * a line direction, an injured player or a starting quarterback.
 *
 * The rules, in one place:
 *  1. Season type. Preseason games count for nothing. A game the feed gave
 *     no season type is placed by the NFL calendar (the stored August
 *     games have none), never assumed to be regular season.
 *  2. Record and point differential come from the official standings row
 *     of the game's own season: one row, so the same games for both.
 *  3. Head-to-head and form use regular-season and postseason games
 *     played before this game; postseason ones are labelled. A game stored
 *     twice is one game.
 *  4. The direction of a line move is computed from the numbers
 *     (known-facts.ts, movementDirection).
 *  5. Every named player is checked against the team's current roster. One
 *     who is not on it is dropped and reported, never shown.
 *  6. Two outputs for one game must agree on the structured facts below,
 *     or neither is published (publishConsistent).
 *
 * Pure: the callers supply the rows. Context only: nothing here reaches
 * the estimator or changes a probability.
 */
import { createHash } from "node:crypto";

import {
  H2H_LIVE_FROM_MS,
  headToHeadHistory,
  lineHistory,
  nickname,
  normName,
  quarterbackRead,
  type HeadToHeadHistory,
  type LineHistory,
  type LineObservation,
  type LiveMeeting,
  type QuarterbackRead,
} from "./known-facts.ts";

// ─── Rule 1: season type ────────────────────────────────────────────────────

export type SeasonKind = "preseason" | "regular" | "postseason";

const DAY_MS = 86_400_000;

/** The season a date belongs to: the NFL year runs March to February. */
export function seasonYearOf(d: Date): number {
  return d.getUTCMonth() >= 2 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
}

/** Labor Day (the first Monday of September), 09:00 UTC. The regular season
 *  opens later that week; every preseason game is played before it. */
function laborDayMs(year: number): number {
  const first = new Date(Date.UTC(year, 8, 1, 9));
  const toMonday = (8 - first.getUTCDay()) % 7;
  return first.getTime() + toMonday * DAY_MS;
}

/**
 * What kind of game this is. The feed's own statement wins. When it gave
 * none, an NFL game is placed by the calendar: before Labor Day is
 * preseason; after the Monday that follows the eighteenth Sunday is
 * postseason. Other leagues without a stated type are taken as regular.
 *
 * @param e the game's kickoff and the season type the feed stated, if any
 * @param league the league slug
 */
export function seasonKindOf(
  e: { startsAt: Date; seasonType?: string | null },
  league: string | null,
): SeasonKind {
  const stated = (e.seasonType ?? "").toLowerCase();
  if (stated === "preseason" || stated === "regular" || stated === "postseason") return stated;
  if (league !== "nfl") return "regular";
  const labor = laborDayMs(seasonYearOf(e.startsAt));
  const t = e.startsAt.getTime();
  if (t < labor) return "preseason";
  // Week 1's Sunday is six days after Labor Day; week 18's is 17 weeks on.
  const regularEnds = labor + (6 + 17 * 7 + 2) * DAY_MS;
  return t >= regularEnds ? "postseason" : "regular";
}

// ─── Inputs ─────────────────────────────────────────────────────────────────

/** One game of a team's, from that team's point of view. */
export interface TeamGame {
  providerEventId: string;
  startsAt: Date;
  status: string;
  seasonType?: string | null;
  teamAtHome: boolean;
  opponent: string;
  teamScore: number | null;
  opponentScore: number | null;
  /** True when the opponent is the other team of the snapshot's game. */
  againstOther: boolean;
}

/** One standings row (team_records). */
export interface StandingRow {
  season: string;
  seasonType: string;
  wins: number;
  losses: number;
  ties: number;
  pointsFor: number | null;
  pointsAgainst: number | null;
  updatedAt: Date;
}

/** One open injury row as stored. */
export interface ListedPlayer {
  player: string | null;
  position: string | null;
  status: string;
  reportedAt?: string | null;
  isStarter?: boolean | null;
  /** The team the player's own row is on now; undefined when it was not read. */
  playerTeamId?: string | null | undefined;
}

/** One stored player row. */
export interface StoredPlayer {
  teamId: string | null;
  name: string;
  position: string | null;
  /** When the roster sync last wrote the row; absent in older reads. */
  updatedAt?: Date | null;
  /** Season passing volume, for the quarterback fallback order. */
  passingVolume?: number | null;
}

export interface SnapshotTeamInput {
  id: string;
  name: string;
  /** Canonical NFL code (SEA, LA…), null for any other team. */
  code: string | null;
  standings: readonly StandingRow[];
  games: readonly TeamGame[];
  injuries: readonly ListedPlayer[];
  /** Every stored player, any team: the stored roster is cut from it. */
  players: readonly StoredPlayer[];
  /** Names on the team's live roster; null when it was not read. */
  liveRoster: readonly string[] | null;
  /** Quarterbacks in depth-chart order; null when not read. */
  depthQuarterbacks: readonly string[] | null;
}

export interface SnapshotInput {
  providerEventId: string;
  league: string | null;
  startsAt: Date;
  seasonType?: string | null;
  home: SnapshotTeamInput;
  away: SnapshotTeamInput;
  lineObservations: readonly LineObservation[];
  nowMs: number;
}

// ─── The snapshot ───────────────────────────────────────────────────────────

export interface SnapshotWarning {
  code:
    | "player_not_on_roster"
    | "roster_unavailable"
    | "standings_missing"
    | "differential_unavailable"
    | "standings_behind_results";
  team: string;
  player?: string;
  detail: string;
}

export interface SnapshotRecord {
  wins: number;
  losses: number;
  ties: number;
  games: number;
  /** "6-5", or "6-5-1" with a tie. */
  text: string;
  season: number;
  source: "official standings feed";
  asOf: string;
}

export interface SnapshotDifferential {
  pointsFor: number;
  pointsAgainst: number;
  total: number;
  /** total / games, one decimal. */
  perGame: number;
  /** The games of the record: wins + losses + ties. */
  games: number;
  source: "official standings feed" | "finished regular-season games on file";
  /** "+45 points (+4.1 per game over 11 games)". */
  text: string;
}

export interface CountedGame {
  day: string;
  seasonKind: "regular" | "postseason";
  teamAtHome: boolean;
  opponent: string;
  teamScore: number;
  opponentScore: number;
  result: "W" | "L" | "T";
}

export interface SnapshotInjury {
  player: string;
  position: string | null;
  status: string;
  reportedAt: string | null;
  isStarter: boolean | null;
}

export interface SnapshotTeam {
  name: string;
  code: string | null;
  record: SnapshotRecord | null;
  differential: SnapshotDifferential | null;
  /** "Seattle Seahawks 6-5, +45 points (+4.1 per game over 11 games)". */
  line: string;
  /** This season's games before this one, newest first, at most five. Never preseason. */
  form: CountedGame[];
  /** Only players on the roster. */
  injuries: SnapshotInjury[];
  /** withheld: the roster could not be read, so no name could be checked. */
  injuryReport: "validated" | "withheld";
  rosterSource: "live roster" | "stored roster" | null;
  /** NFL only. Names are roster-checked. */
  quarterback: QuarterbackRead | null;
}

export interface SnapshotHeadToHead {
  fromSeason: number;
  meetings: number;
  homeWins: number;
  awayWins: number;
  ties: number;
  /** yyyy-mm-dd of the latest meeting counted; null when there is none. */
  lastDay: string | null;
  /** Home team first. */
  text: string;
  /** Finished preseason meetings on file, left out of everything above. */
  preseasonExcluded: number;
}

export interface SnapshotLine {
  observations: number;
  firstAt: string;
  latestAt: string;
  sportsbook: string | null;
  firstHomeBps: number;
  latestHomeBps: number;
  /** latest minus first for the home team, in points. */
  homeMovePoints: number;
  /** The side whose probability rose; null when the line did not move. */
  toward: "home" | "away" | null;
  towardTeam: string | null;
  /** "moved toward <team>" or "has not moved". */
  label: string;
}

export interface GameSnapshot {
  version: 1;
  /** A hash of the structured facts: two outputs with one id agree. */
  id: string;
  providerEventId: string;
  league: string | null;
  season: number;
  seasonKind: SeasonKind;
  asOf: string;
  home: SnapshotTeam;
  away: SnapshotTeam;
  /** NFL only. */
  headToHead: SnapshotHeadToHead | null;
  line: SnapshotLine | null;
  /** What was withheld or could not be stated, by team. A dropped player is
   *  counted here and never named: the names go to the log only. */
  warnings: SnapshotWarning[];
}

/** What one side's brief reads: the snapshot, turned to that side. */
export interface SideView {
  team: SnapshotTeam;
  opponent: SnapshotTeam;
  history: HeadToHeadHistory | null;
  line: LineHistory | null;
  quarterbackReads: { team: QuarterbackRead; opponent: QuarterbackRead } | null;
}

export interface SnapshotBundle {
  snapshot: GameSnapshot;
  /** Every warning in full, dropped players named: for the log, never for output. */
  warnings: SnapshotWarning[];
  view(side: "home" | "away"): SideView;
}

// ─── Rule 2: record and differential ────────────────────────────────────────

const signedInt = (n: number): string => `${n > 0 ? "+" : n < 0 ? "-" : ""}${String(Math.abs(n))}`;
const signed1 = (n: number): string => `${n > 0 ? "+" : n < 0 ? "-" : ""}${Math.abs(n).toFixed(1)}`;

/** The one wording of a point differential, total first, then per game. */
export function differentialText(total: number, perGame: number, games: number): string {
  return `${signedInt(total)} points (${signed1(perGame)} per game over ${String(games)} ${
    games === 1 ? "game" : "games"
  })`;
}

function differentialOf(
  pointsFor: number,
  pointsAgainst: number,
  games: number,
  source: SnapshotDifferential["source"],
): SnapshotDifferential {
  const total = pointsFor - pointsAgainst;
  const perGame = Math.round((total / games) * 10) / 10;
  return {
    pointsFor,
    pointsAgainst,
    total,
    perGame,
    games,
    source,
    text: differentialText(total, perGame, games),
  };
}

/**
 * A team's record and point differential from one standings row.
 *
 * @param rows the team's standings rows, any season
 * @param season the season to read; null takes the latest season on file
 * @returns nulls when that season has no regular-season row
 */
export function standingOf(
  rows: readonly StandingRow[],
  season: number | null,
): { record: SnapshotRecord | null; differential: SnapshotDifferential | null } {
  const regular = rows.filter((r) => r.seasonType === "regular");
  const year =
    season ?? regular.reduce((max, r) => Math.max(max, Number.parseInt(r.season, 10) || 0), 0);
  const row = regular.find((r) => Number.parseInt(r.season, 10) === year);
  if (!row) return { record: null, differential: null };
  const games = row.wins + row.losses + row.ties;
  const record: SnapshotRecord = {
    wins: row.wins,
    losses: row.losses,
    ties: row.ties,
    games,
    text: `${String(row.wins)}-${String(row.losses)}${row.ties ? `-${String(row.ties)}` : ""}`,
    season: year,
    source: "official standings feed",
    asOf: row.updatedAt.toISOString(),
  };
  const differential =
    row.pointsFor !== null && row.pointsAgainst !== null && games > 0
      ? differentialOf(row.pointsFor, row.pointsAgainst, games, "official standings feed")
      : null;
  return { record, differential };
}

// ─── Rule 3: the games that count ───────────────────────────────────────────

interface Counted extends CountedGame {
  startsAtMs: number;
  season: number;
  againstOther: boolean;
}

/**
 * A team's finished games that may be used as evidence: never preseason,
 * newest first. Each is labelled regular or postseason.
 *
 * @param games the team's games, any order
 * @param league the league slug
 * @param beforeMs only games that kicked off before this instant
 */
export function countedGames(
  games: readonly TeamGame[],
  league: string | null,
  beforeMs: number = Number.POSITIVE_INFINITY,
): Counted[] {
  const out: Counted[] = [];
  for (const g of games) {
    if (g.status !== "final" || g.teamScore === null || g.opponentScore === null) continue;
    if (g.startsAt.getTime() >= beforeMs) continue;
    const kind = seasonKindOf(g, league);
    if (kind === "preseason") continue;
    out.push({
      day: g.startsAt.toISOString().slice(0, 10),
      seasonKind: kind,
      teamAtHome: g.teamAtHome,
      opponent: g.opponent,
      teamScore: g.teamScore,
      opponentScore: g.opponentScore,
      result: g.teamScore > g.opponentScore ? "W" : g.teamScore < g.opponentScore ? "L" : "T",
      startsAtMs: g.startsAt.getTime(),
      season: seasonYearOf(g.startsAt),
      againstOther: g.againstOther,
    });
  }
  return dropTwinRows(
    out.sort((a, b) => b.startsAtMs - a.startsAtMs),
    (g) => ({ atMs: g.startsAtMs, pairing: `${nickname(g.opponent)}|${String(g.teamAtHome)}` }),
  );
}

/** Two rows closer than this with the same pairing are one game. */
export const TWIN_WINDOW_MS = 3 * DAY_MS;

/**
 * One row per game. The events table can hold a game twice (the slate sync
 * and the season pass each stored the week of 2026-09-20), and a game
 * counted twice is a wrong record, form and head-to-head. Two rows with the
 * same teams, the same host and kickoffs within three days are one game;
 * the first of each pair in the given order is kept.
 *
 * @param rows games, in any consistent time order
 * @param key a row's kickoff and its pairing (the same string for both twins)
 */
export function dropTwinRows<T>(
  rows: readonly T[],
  key: (row: T) => { atMs: number; pairing: string },
): T[] {
  const kept: T[] = [];
  const last = new Map<string, number>();
  for (const row of rows) {
    const k = key(row);
    const seen = last.get(k.pairing);
    if (seen !== undefined && Math.abs(seen - k.atMs) < TWIN_WINDOW_MS) continue;
    last.set(k.pairing, k.atMs);
    kept.push(row);
  }
  return kept;
}

const publicCounted = (g: Counted): CountedGame => ({
  day: g.day,
  seasonKind: g.seasonKind,
  teamAtHome: g.teamAtHome,
  opponent: g.opponent,
  teamScore: g.teamScore,
  opponentScore: g.opponentScore,
  result: g.result,
});

// ─── Rule 5: the roster ─────────────────────────────────────────────────────

export interface TeamRoster {
  names: ReadonlySet<string>;
  source: "live roster" | "stored roster";
}

/** A stored row older than the team's last roster sync by more than this is
 *  a player the sync no longer listed: he has left the team. */
const ROSTER_STALE_MS = DAY_MS;

/** The stored players the last roster sync listed for a team. */
export function storedRosterPlayers(
  players: readonly StoredPlayer[],
  teamId: string,
): StoredPlayer[] {
  const mine = players.filter((p) => p.teamId === teamId);
  const latest = mine.reduce((max, p) => Math.max(max, p.updatedAt?.getTime() ?? 0), 0);
  return mine.filter(
    (p) => !p.updatedAt || latest === 0 || p.updatedAt.getTime() >= latest - ROSTER_STALE_MS,
  );
}

/**
 * The roster a team's named players are checked against: the live roster
 * when it was read, else the stored one.
 *
 * @returns null when neither holds a player
 */
export function rosterOf(
  players: readonly StoredPlayer[],
  teamId: string,
  live: readonly string[] | null,
): TeamRoster | null {
  if (live !== null && live.length > 0) {
    return { names: new Set(live.map(normName)), source: "live roster" };
  }
  const stored = storedRosterPlayers(players, teamId);
  if (stored.length === 0) return null;
  return { names: new Set(stored.map((p) => normName(p.name))), source: "stored roster" };
}

/**
 * Keep the listed players who are on the team's roster; report the rest.
 * Against the live roster the name decides. Against the stored one the
 * player's own row must also be on this team, so a row left behind by a
 * trade does not pass on a shared name.
 */
export function checkAgainstRoster<T extends ListedPlayer>(
  team: { id: string; name: string },
  listed: readonly T[],
  roster: TeamRoster | null,
  what: string,
): { kept: T[]; warnings: SnapshotWarning[] } {
  if (roster === null) {
    return {
      kept: [],
      warnings:
        listed.length === 0
          ? []
          : [
              {
                code: "roster_unavailable",
                team: team.name,
                detail: `${String(listed.length)} ${what} withheld: no roster for ${team.name} could be read to check the names against.`,
              },
            ],
    };
  }
  const kept: T[] = [];
  const warnings: SnapshotWarning[] = [];
  for (const item of listed) {
    const name = item.player;
    const onRoster = name !== null && roster.names.has(normName(name));
    const rowElsewhere =
      roster.source === "stored roster" &&
      item.playerTeamId !== undefined &&
      item.playerTeamId !== team.id;
    if (onRoster && !rowElsewhere) {
      kept.push(item);
      continue;
    }
    warnings.push({
      code: "player_not_on_roster",
      team: team.name,
      player: name ?? "unnamed player",
      detail: `${name ?? "An unnamed player"} was listed among ${team.name}'s ${what} but is not on the ${roster.source} of ${team.name}; dropped.`,
    });
  }
  return { kept, warnings };
}

/** The warnings as an output may carry them: a dropped player is counted
 *  per team, not named, so the name cannot be read back out of the output. */
export function publicWarnings(warnings: readonly SnapshotWarning[]): SnapshotWarning[] {
  const out: SnapshotWarning[] = [];
  const dropped = new Map<string, number>();
  for (const w of warnings) {
    if (w.code === "player_not_on_roster") dropped.set(w.team, (dropped.get(w.team) ?? 0) + 1);
    else out.push(w);
  }
  for (const [team, n] of dropped) {
    out.push({
      code: "player_not_on_roster",
      team,
      detail: `${String(n)} listed ${n === 1 ? "player was" : "players were"} not on the roster of ${team} and ${n === 1 ? "is" : "are"} not shown.`,
    });
  }
  return out;
}

// ─── Building it ────────────────────────────────────────────────────────────

interface BuiltTeam {
  team: SnapshotTeam;
  warnings: SnapshotWarning[];
  counted: Counted[];
}

function buildTeam(i: SnapshotInput, t: SnapshotTeamInput, season: number): BuiltTeam {
  const warnings: SnapshotWarning[] = [];
  const kickoff = i.startsAt.getTime();
  const counted = countedGames(t.games, i.league, kickoff);
  const thisSeason = counted.filter((g) => g.season === season);
  const regular = thisSeason.filter((g) => g.seasonKind === "regular");

  const standing = standingOf(t.standings, season);
  let differential = standing.differential;
  if (standing.record === null) {
    warnings.push({
      code: "standings_missing",
      team: t.name,
      detail: `No ${String(season)} regular-season standings row for ${t.name}; record and point differential are not stated.`,
    });
  } else {
    const r = standing.record;
    const tally = { W: 0, L: 0, T: 0, pf: 0, pa: 0 };
    for (const g of regular) {
      tally[g.result] += 1;
      tally.pf += g.teamScore;
      tally.pa += g.opponentScore;
    }
    if (differential === null) {
      // The standings row carried no points. The games on file may stand in
      // only when they are exactly the games of the record.
      if (r.games > 0 && tally.W === r.wins && tally.L === r.losses && tally.T === r.ties) {
        differential = differentialOf(
          tally.pf,
          tally.pa,
          r.games,
          "finished regular-season games on file",
        );
      } else {
        warnings.push({
          code: "differential_unavailable",
          team: t.name,
          detail: `The standings row for ${t.name} carries no points and the games on file (${String(regular.length)}) are not the ${String(r.games)} games of its record; no point differential is stated.`,
        });
      }
    }
    if (regular.length > r.games) {
      warnings.push({
        code: "standings_behind_results",
        team: t.name,
        detail: `${t.name}: the standings row counts ${String(r.games)} games (as of ${r.asOf.slice(0, 10)}), ${String(regular.length)} regular-season finals are on file.`,
      });
    }
  }

  const roster = rosterOf(t.players, t.id, t.liveRoster);
  const injuries = checkAgainstRoster(t, t.injuries, roster, "open injury reports");
  warnings.push(...injuries.warnings);
  const kept: SnapshotInjury[] = injuries.kept.map((x) => ({
    player: x.player ?? "",
    position: x.position,
    status: x.status,
    reportedAt: x.reportedAt ?? null,
    isStarter: x.isStarter ?? null,
  }));

  let quarterback: QuarterbackRead | null = null;
  if (i.league === "nfl") {
    const depth = checkAgainstRoster(
      t,
      (t.depthQuarterbacks ?? []).map((player) => ({ player, position: "QB", status: "" })),
      roster,
      "depth-chart quarterbacks",
    );
    warnings.push(...depth.warnings);
    const storedQbs =
      roster === null
        ? []
        : storedRosterPlayers(t.players, t.id).filter(
            (p) => (p.position ?? "").toUpperCase() === "QB" && roster.names.has(normName(p.name)),
          );
    const depthNames = depth.kept.map((d) => d.player);
    quarterback = quarterbackRead(
      t.name,
      depthNames.length > 0 ? depthNames : null,
      storedQbs.map((p) => ({ name: p.name, passingVolume: p.passingVolume ?? null })),
      kept,
    );
  }

  const record = standing.record;
  const line = `${t.name}${record ? ` ${record.text}` : ": record not available"}${
    differential ? `, ${differential.text}` : ""
  }`;
  return {
    warnings,
    counted,
    team: {
      name: t.name,
      code: t.code,
      record,
      differential,
      line,
      form: thisSeason.slice(0, 5).map(publicCounted),
      injuries: kept,
      injuryReport: roster === null ? "withheld" : "validated",
      rosterSource: roster?.source ?? null,
      quarterback,
    },
  };
}

/**
 * The normalized snapshot of one game. Every output for the game reads
 * this and nothing else for its facts.
 */
export function buildGameSnapshot(i: SnapshotInput): SnapshotBundle {
  const season = seasonYearOf(i.startsAt);
  const home = buildTeam(i, i.home, season);
  const away = buildTeam(i, i.away, season);
  const warnings = [...home.warnings, ...away.warnings];
  const names = { home: i.home.name, away: i.away.name };

  // Meetings, from the home team's games: counted ones only.
  const kickoff = i.startsAt.getTime();
  const meetings = home.counted.filter((g) => g.againstOther);
  const live = (homeFirst: boolean): LiveMeeting[] =>
    meetings.map((g) => ({
      startsAt: new Date(g.startsAtMs),
      teamAtHome: homeFirst ? g.teamAtHome : !g.teamAtHome,
      teamScore: homeFirst ? g.teamScore : g.opponentScore,
      opponentScore: homeFirst ? g.opponentScore : g.teamScore,
      playoff: g.seasonKind === "postseason",
    }));
  const preseasonExcluded = i.home.games.filter(
    (g) =>
      g.againstOther &&
      g.status === "final" &&
      g.startsAt.getTime() < kickoff &&
      g.startsAt.getTime() >= H2H_LIVE_FROM_MS &&
      seasonKindOf(g, i.league) === "preseason",
  ).length;
  const isNfl = i.league === "nfl";
  const homeTeam = { code: i.home.code, name: i.home.name };
  const awayTeam = { code: i.away.code, name: i.away.name };
  const homeHistory = isNfl ? headToHeadHistory(homeTeam, awayTeam, live(true)) : null;
  const awayHistory = isNfl ? headToHeadHistory(awayTeam, homeTeam, live(false)) : null;
  const headToHead: SnapshotHeadToHead | null = homeHistory
    ? {
        fromSeason: homeHistory.fromSeason,
        meetings: homeHistory.meetings,
        homeWins: homeHistory.teamWins,
        awayWins: homeHistory.opponentWins,
        ties: homeHistory.ties,
        lastDay: homeHistory.last.at(0)?.day ?? null,
        text: homeHistory.text,
        preseasonExcluded,
      }
    : null;

  const reports = [
    { team: i.home.name, home: true, injuries: home.team.injuries },
    { team: i.away.name, home: false, injuries: away.team.injuries },
  ];
  const homeLine = lineHistory(i.lineObservations, "home", names, reports, i.nowMs);
  const awayLine = lineHistory(i.lineObservations, "away", names, reports, i.nowMs);
  const line: SnapshotLine | null = homeLine
    ? {
        observations: homeLine.observations,
        firstAt: homeLine.firstAt,
        latestAt: homeLine.latestAt,
        sportsbook: homeLine.sportsbook,
        firstHomeBps: homeLine.firstBps,
        latestHomeBps: homeLine.latestBps,
        homeMovePoints: homeLine.movePoints,
        toward: homeLine.direction.toward,
        towardTeam: homeLine.direction.team,
        label: homeLine.direction.label,
      }
    : null;

  const body = {
    version: 1 as const,
    providerEventId: i.providerEventId,
    league: i.league,
    season,
    seasonKind: seasonKindOf(i, i.league),
    asOf: new Date(i.nowMs).toISOString(),
    home: home.team,
    away: away.team,
    headToHead,
    line,
    warnings: publicWarnings(warnings),
  };
  const snapshot: GameSnapshot = { ...body, id: factsId(factsOf({ ...body, id: "" })) };
  const quarterbackReads = (
    a: SnapshotTeam,
    b: SnapshotTeam,
  ): { team: QuarterbackRead; opponent: QuarterbackRead } | null =>
    a.quarterback && b.quarterback ? { team: a.quarterback, opponent: b.quarterback } : null;
  return {
    snapshot,
    warnings,
    view: (side) =>
      side === "home"
        ? {
            team: home.team,
            opponent: away.team,
            history: homeHistory,
            line: homeLine,
            quarterbackReads: quarterbackReads(home.team, away.team),
          }
        : {
            team: away.team,
            opponent: home.team,
            history: awayHistory,
            line: awayLine,
            quarterbackReads: quarterbackReads(away.team, home.team),
          },
  };
}

// ─── Rule 6: the consistency check ──────────────────────────────────────────

export interface TeamFacts {
  name: string;
  /** "6-5"; null when the standings row is missing. */
  record: string | null;
  differential: { total: number; perGame: number; games: number } | null;
  startingQuarterback: string | null;
}

/** The structured facts two outputs for one game must agree on. */
export interface GameFacts {
  providerEventId: string;
  home: TeamFacts;
  away: TeamFacts;
  headToHead: {
    meetings: number;
    homeWins: number;
    awayWins: number;
    ties: number;
    lastDay: string | null;
  } | null;
  /** The side the sportsbook line has moved toward; "none" when it has not
   *  moved; null when no line is on record. */
  lineDirection: "home" | "away" | "none" | null;
}

const teamFacts = (t: SnapshotTeam): TeamFacts => ({
  name: t.name,
  record: t.record?.text ?? null,
  differential: t.differential
    ? { total: t.differential.total, perGame: t.differential.perGame, games: t.differential.games }
    : null,
  startingQuarterback: t.quarterback?.starter ?? null,
});

export function factsOf(s: GameSnapshot): GameFacts {
  return {
    providerEventId: s.providerEventId,
    home: teamFacts(s.home),
    away: teamFacts(s.away),
    headToHead: s.headToHead
      ? {
          meetings: s.headToHead.meetings,
          homeWins: s.headToHead.homeWins,
          awayWins: s.headToHead.awayWins,
          ties: s.headToHead.ties,
          lastDay: s.headToHead.lastDay,
        }
      : null,
    lineDirection: s.line === null ? null : (s.line.toward ?? "none"),
  };
}

const factsId = (f: GameFacts): string =>
  createHash("sha256").update(JSON.stringify(f)).digest("hex").slice(0, 12);

export interface FactMismatch {
  field: string;
  a: unknown;
  b: unknown;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * Every structured field on which two outputs for one game differ. An
 * output that carries no facts cannot be checked and counts as differing.
 */
export function compareFacts(
  a: GameFacts | null | undefined,
  b: GameFacts | null | undefined,
): FactMismatch[] {
  if (!a || !b) return [{ field: "facts", a: a ?? null, b: b ?? null }];
  const out: FactMismatch[] = [];
  const check = (field: string, x: unknown, y: unknown): void => {
    if (!same(x, y)) out.push({ field, a: x, b: y });
  };
  check("providerEventId", a.providerEventId, b.providerEventId);
  for (const side of ["home", "away"] as const) {
    check(`${side}.name`, a[side].name, b[side].name);
    check(`${side}.record`, a[side].record, b[side].record);
    check(`${side}.differential`, a[side].differential, b[side].differential);
    check(`${side}.startingQuarterback`, a[side].startingQuarterback, b[side].startingQuarterback);
  }
  check("headToHead", a.headToHead, b.headToHead);
  check("lineDirection", a.lineDirection, b.lineDirection);
  return out;
}

/** The parts of a brief whose wording must carry the snapshot's facts. */
export interface BriefText {
  keyFactors: {
    teamStrength: { text: string };
    quarterbacks: { text: string };
    headToHead: { text: string };
  };
  snapshot: { lineMovement: string };
}

/**
 * Where a brief's wording does not carry the snapshot's facts: a record or
 * differential, a starting quarterback, the count of meetings or the line's
 * direction that the text does not state as the snapshot has it.
 */
export function briefTextMismatches(brief: BriefText, s: GameSnapshot): FactMismatch[] {
  const out: FactMismatch[] = [];
  const need = (field: string, text: string, wanted: string | null): void => {
    if (wanted !== null && !text.includes(wanted)) out.push({ field, a: text, b: wanted });
  };
  for (const t of [s.home, s.away]) {
    if (t.record) need("brief.teamStrength", brief.keyFactors.teamStrength.text, t.line);
    need("brief.quarterbacks", brief.keyFactors.quarterbacks.text, t.quarterback?.starter ?? null);
  }
  if (s.headToHead && s.headToHead.meetings > 0) {
    need(
      "brief.headToHead",
      brief.keyFactors.headToHead.text,
      `in ${String(s.headToHead.meetings)} meeting`,
    );
  }
  if (s.line && s.line.toward !== null) {
    need("brief.lineMovement", brief.snapshot.lineMovement, `The line has ${s.line.label}.`);
  }
  return out;
}

export type Publication<T> =
  | { status: "ok"; value: T; regenerated: boolean }
  | { status: "blocked"; mismatches: FactMismatch[] };

/**
 * The gate before output. All the outputs for one game must agree; when
 * they do not, they are rebuilt once from the snapshot, and when they
 * still do not, nothing is published.
 *
 * @param o.first the outputs as first built
 * @param o.check the disagreements among a set of outputs; empty when they agree
 * @param o.regenerate rebuild every output from a fresh snapshot
 * @param o.onMismatch told of each disagreement found (for the log)
 */
export async function publishChecked<T>(o: {
  first: T;
  check: (value: T) => FactMismatch[];
  regenerate: () => Promise<T>;
  onMismatch?: (mismatches: FactMismatch[], attempt: 1 | 2) => void;
}): Promise<Publication<T>> {
  const before = o.check(o.first);
  if (before.length === 0) return { status: "ok", value: o.first, regenerated: false };
  o.onMismatch?.(before, 1);
  const again = await o.regenerate();
  const after = o.check(again);
  if (after.length === 0) return { status: "ok", value: again, regenerated: true };
  o.onMismatch?.(after, 2);
  return { status: "blocked", mismatches: after };
}

/** publishChecked over outputs that each carry their structured facts. */
export function publishConsistent<T>(o: {
  first: T;
  read: (value: T) => { name: string; facts: GameFacts | null | undefined }[];
  regenerate: () => Promise<T>;
  onMismatch?: (mismatches: FactMismatch[], attempt: 1 | 2) => void;
}): Promise<Publication<T>> {
  return publishChecked({
    first: o.first,
    regenerate: o.regenerate,
    ...(o.onMismatch ? { onMismatch: o.onMismatch } : {}),
    check: (value) => {
      const outputs = o.read(value);
      const base = outputs.at(0);
      return base ? outputs.slice(1).flatMap((x) => compareFacts(base.facts, x.facts)) : [];
    },
  });
}
