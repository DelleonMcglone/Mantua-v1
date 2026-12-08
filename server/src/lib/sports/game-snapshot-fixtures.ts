/**
 * Test fixtures for the game snapshot: an in-memory SportsToolsDb holding
 * one NFL week the way production stored it on 2026-12-07.
 *
 * What is real and what is built: the final scores of the named games are
 * the ones the public slate showed on 2026-12-07; the standings rows for
 * Seattle (6-5, +45) and Dallas (5-7, +24) are the official figures the
 * owner's report quotes; the August games carry no season type, as the
 * stored preseason rows do. Every other row (the rest of each schedule,
 * rosters, injury rows, line observations) is built for the test.
 */
import type {
  EventRow,
  LeagueRow,
  OpenInjuryRow,
  PlayerRow,
  SportsToolsDb,
  TeamRecordRow,
  TeamRow,
} from "./agent-sports-tools.ts";
import type { LineObservation } from "./known-facts.ts";

export const LEAGUE: LeagueRow = { id: "lg-nfl", slug: "nfl", name: "NFL" };

const TEAM_NAMES: Record<string, string> = {
  SEA: "Seattle Seahawks",
  DAL: "Dallas Cowboys",
  CAR: "Carolina Panthers",
  TB: "Tampa Bay Buccaneers",
  KC: "Kansas City Chiefs",
  LA: "Los Angeles Rams",
  NE: "New England Patriots",
  PHI: "Philadelphia Eagles",
  BUF: "Buffalo Bills",
  ARI: "Arizona Cardinals",
  MIN: "Minnesota Vikings",
  HOU: "Houston Texans",
  PIT: "Pittsburgh Steelers",
  DEN: "Denver Broncos",
  MIA: "Miami Dolphins",
  CLE: "Cleveland Browns",
};

export const team = (code: string): TeamRow => ({
  id: `t-${code.toLowerCase()}`,
  leagueId: LEAGUE.id,
  key: `nfl:${code}`,
  name: TEAM_NAMES[code] ?? code,
  shortName: null,
  abbreviation: code,
});

export const TEAMS: TeamRow[] = Object.keys(TEAM_NAMES).map(team);

let eventSeq = 0;
export function game(
  away: string,
  home: string,
  startsAt: string,
  score: [away: number, home: number] | null,
  over: Partial<EventRow> = {},
): EventRow {
  eventSeq += 1;
  const h = team(home);
  const a = team(away);
  return {
    id: `e-${String(eventSeq)}`,
    leagueId: LEAGUE.id,
    providerEventId: String(401_000_000 + eventSeq),
    homeTeam: h.name,
    awayTeam: a.name,
    homeTeamKey: h.key,
    awayTeamKey: a.key,
    homeTeamId: h.id,
    awayTeamId: a.id,
    startsAt: new Date(startsAt),
    status: score === null ? "scheduled" : "final",
    homeScore: score === null ? null : score[1],
    awayScore: score === null ? null : score[0],
    homeWinProbabilityBps: null,
    // Production stored these rows without a season type.
    seasonType: null,
    ...over,
  } as EventRow;
}

export function standing(
  code: string,
  wins: number,
  losses: number,
  pointsFor: number | null,
  pointsAgainst: number | null,
  over: Partial<TeamRecordRow> = {},
): TeamRecordRow {
  return {
    teamId: team(code).id,
    season: "2026",
    seasonType: "regular",
    wins,
    losses,
    ties: 0,
    divisionRank: null,
    conferenceRank: null,
    pointsFor,
    pointsAgainst,
    streak: null,
    homeRecord: null,
    awayRecord: null,
    stats: null,
    updatedAt: new Date("2026-12-01T10:00:00Z"),
    ...over,
  };
}

export const ROSTER_PASS = new Date("2026-12-06T11:00:00Z");

export function player(
  code: string | null,
  name: string,
  position: string,
  over: Partial<PlayerRow> = {},
): PlayerRow {
  return {
    id: `p-${name.toLowerCase().replace(/[^a-z]/g, "")}`,
    leagueId: LEAGUE.id,
    teamId: code === null ? null : team(code).id,
    name,
    position,
    jerseyNumber: null,
    status: "active",
    updatedAt: ROSTER_PASS,
    ...over,
  };
}

export interface InjuryFixture {
  /** The team whose report lists the player. */
  team: string;
  playerId: string;
  status: string;
  reportedAt?: string;
}

export interface Fixtures {
  events: EventRow[];
  records: TeamRecordRow[];
  players: PlayerRow[];
  injuries: InjuryFixture[];
  lines: Record<string, LineObservation[]>;
}

export function line(observedAt: string, homeImpliedBps: number): LineObservation {
  return {
    observedAt: new Date(observedAt),
    homeImpliedBps,
    sportsbook: "DraftKings",
    rawHomeOdds: "-265",
    rawAwayOdds: "+218",
    spread: "-6",
  };
}

/** An in-memory SportsToolsDb whose filters mirror the drizzle one. */
export function fakeDb(f: Fixtures): SportsToolsDb {
  const involves = (e: EventRow, t: TeamRow): boolean =>
    e.homeTeamId === t.id || e.awayTeamId === t.id;
  const newestFirst = (a: EventRow, b: EventRow): number =>
    b.startsAt.getTime() - a.startsAt.getTime();
  const injuryRow = (i: InjuryFixture, n: number): OpenInjuryRow => {
    const p = f.players.find((x) => x.id === i.playerId);
    return {
      id: `i-${String(n)}`,
      playerId: i.playerId,
      teamId: team(i.team).id,
      status: i.status,
      description: null,
      reportedAt: new Date(i.reportedAt ?? "2026-12-04T12:00:00Z"),
      providerUpdatedAt: null,
      playerName: p?.name ?? null,
      position: p?.position ?? null,
      playerTeamId: p?.teamId ?? null,
    };
  };
  return {
    // The production setting since 2026-11-26 (D-178): the market consensus is served.
    productionSlot: () => Promise.resolve("market consensus"),
    listLeagues: () => Promise.resolve([LEAGUE]),
    listTeams: () => Promise.resolve(TEAMS),
    listPlayers: () => Promise.resolve(f.players),
    listEventsForTeam: (t, limit) =>
      Promise.resolve(
        f.events
          .filter((e) => involves(e, t))
          .sort(newestFirst)
          .slice(0, limit),
      ),
    listEventsForLeague: (_id, limit) =>
      Promise.resolve([...f.events].sort(newestFirst).slice(0, limit)),
    getEventByProviderEventId: (id) =>
      Promise.resolve(f.events.find((e) => e.providerEventId === id) ?? null),
    hasAnyEvents: () => Promise.resolve(f.events.length > 0),
    listOpenInjuriesForTeam: (teamId) =>
      Promise.resolve(f.injuries.map(injuryRow).filter((r) => r.teamId === teamId)),
    listOpenInjuriesForPlayer: (playerId) =>
      Promise.resolve(f.injuries.map(injuryRow).filter((r) => r.playerId === playerId)),
    hasAnyInjuries: () => Promise.resolve(f.injuries.length > 0),
    listMarketsForEvent: () => Promise.resolve([]),
    getMarket: () => Promise.resolve(null),
    listMarketPrices: () => Promise.resolve([]),
    listMarketFillsSince: () => Promise.resolve([]),
    listPlaysForEvent: () => Promise.resolve([]),
    listTeamRecordsForTeam: (teamId) =>
      Promise.resolve(f.records.filter((r) => r.teamId === teamId)),
    listTeamRecordsForLeague: () => Promise.resolve(f.records),
    getPlayerSeasonStats: () => Promise.resolve(null),
    listLineObservations: (id) => Promise.resolve(f.lines[id] ?? []),
  };
}

// ─── Dallas at Seattle, Mon 2026-12-07 ──────────────────────────────────────

/** Eleven Seattle and twelve Dallas regular-season finals, plus August. */
function dalSeaEvents(): { events: EventRow[]; target: EventRow } {
  const sea: [string, string, string, [number, number]][] = [
    // away, home, kickoff, [away, home]
    ["SEA", "ARI", "2026-09-20T20:05:00Z", [24, 20]],
    ["DEN", "SEA", "2026-09-27T20:25:00Z", [17, 27]],
    ["SEA", "LA", "2026-10-04T20:05:00Z", [20, 23]],
    ["PHI", "SEA", "2026-10-11T20:25:00Z", [21, 28]],
    ["SEA", "DEN", "2026-10-16T00:15:00Z", [16, 19]],
    ["KC", "SEA", "2026-10-25T20:25:00Z", [27, 24]],
    ["BUF", "SEA", "2026-11-03T01:15:00Z", [14, 31]],
    ["ARI", "SEA", "2026-11-08T21:05:00Z", [13, 30]],
    ["SEA", "MIN", "2026-11-15T18:00:00Z", [20, 17]],
    ["SEA", "NE", "2026-11-22T18:00:00Z", [22, 23]],
    ["SEA", "MIA", "2026-11-29T21:25:00Z", [17, 20]],
  ];
  const dal: [string, string, string, [number, number]][] = [
    ["DAL", "PHI", "2026-09-13T20:25:00Z", [20, 27]],
    ["ARI", "DAL", "2026-09-20T17:00:00Z", [17, 34]],
    ["DAL", "HOU", "2026-09-27T17:00:00Z", [24, 27]],
    ["PIT", "DAL", "2026-10-04T20:25:00Z", [20, 31]],
    ["DAL", "DEN", "2026-10-11T20:05:00Z", [23, 30]],
    ["MIN", "DAL", "2026-10-18T17:00:00Z", [21, 30]],
    ["DAL", "KC", "2026-10-25T17:00:00Z", [17, 24]],
    ["NE", "DAL", "2026-11-01T18:00:00Z", [20, 30]],
    ["DAL", "BUF", "2026-11-08T18:00:00Z", [24, 31]],
    ["CLE", "DAL", "2026-11-15T18:00:00Z", [10, 24]],
    ["DAL", "LA", "2026-11-22T21:25:00Z", [27, 30]],
    ["MIA", "DAL", "2026-11-26T21:30:00Z", [27, 24]],
  ];
  // August: stored without a season type, the cause of the owner's report.
  const preseason: [string, string, string, [number, number]][] = [
    ["DAL", "SEA", "2026-08-16T02:00:00Z", [17, 7]],
    ["SEA", "DEN", "2026-08-22T02:00:00Z", [31, 10]],
    ["SEA", "ARI", "2026-08-29T02:00:00Z", [34, 13]],
    ["KC", "SEA", "2026-08-09T02:00:00Z", [3, 27]],
    ["DAL", "HOU", "2026-08-22T00:00:00Z", [45, 13]],
    ["PIT", "DAL", "2026-08-29T00:00:00Z", [10, 48]],
    ["DAL", "LA", "2026-08-08T02:00:00Z", [41, 14]],
  ];
  const finals = [...sea, ...dal, ...preseason].map(([a, h, at, s]) => game(a, h, at, s));
  const target = game("DAL", "SEA", "2026-12-08T01:15:00Z", null, {
    homeWinProbabilityBps: 6970,
  });
  return { events: [...finals, target], target };
}

export function dalSeaFixtures(): { f: Fixtures; target: EventRow } {
  const { events, target } = dalSeaEvents();
  const players = [
    player("SEA", "Sam Darnold", "QB"),
    player("SEA", "Jalen Milroe", "QB"),
    player("SEA", "Abraham Lucas", "OT"),
    player("SEA", "Jarran Reed", "DT"),
    player("DAL", "Dak Prescott", "QB"),
    player("DAL", "Sam Howell", "QB"),
    player("DAL", "Jake Ferguson", "TE"),
    player("PHI", "A.J. Brown", "WR"),
    player("NE", "Drake Maye", "QB"),
  ];
  return {
    target,
    f: {
      events,
      // The official standings on 2026-12-07: Seattle 6-5 (+45), Dallas 5-7 (+24).
      records: [standing("SEA", 6, 5, 259, 214), standing("DAL", 5, 7, 308, 284)],
      players,
      injuries: [
        { team: "SEA", playerId: "p-abrahamlucas", status: "out" },
        { team: "SEA", playerId: "p-jarranreed", status: "out" },
        { team: "DAL", playerId: "p-jakeferguson", status: "out" },
      ],
      lines: {
        [target.providerEventId]: [
          line("2026-12-02T15:00:00Z", 7200),
          line("2026-12-05T15:00:00Z", 7100),
          line("2026-12-07T23:00:00Z", 6970),
        ],
      },
    },
  };
}

export const DAL_SEA_NOW = new Date("2026-12-07T23:30:00Z");
export const DEPTH: Record<string, string[]> = {
  SEA: ["Sam Darnold", "Jalen Milroe"],
  DAL: ["Dak Prescott", "Sam Howell"],
};
export const depthChart = (code: string): Promise<string[] | null> =>
  Promise.resolve(DEPTH[code] ?? null);
