/**
 * Task 115 — the playoff picture from the official standings.
 *
 * The seeds are the feed's own (`team_records.conference_rank`, ESPN's
 * `playoffSeed`, every tiebreaker already applied); this module groups
 * them by conference and never re-ranks them. Per team it adds the
 * regular-season games left after now with those opponents' win rate, and
 * results against the teams seeded 1–7 now. Clinching is not in the stored
 * feed and is reported as such, never computed. Pure.
 */
import { dropTwinRows } from "../sports/game-snapshot.ts";
import { conferenceOf, divisionOf, type Conference } from "./nfl-divisions.ts";
import { record3, winRates, type Record3 } from "./records.ts";
import { round3, viewsOf, type SeasonGame } from "./types.ts";

/** Seeds 1–7 make the playoffs in each conference. */
export const PLAYOFF_SEEDS = 7;

export interface StandingInput {
  teamKey: string;
  season: string;
  seasonType: string;
  wins: number;
  losses: number;
  ties: number;
  conferenceRank: number | null;
  updatedAt: Date;
}

export interface UpcomingInput {
  homeKey: string;
  awayKey: string;
  startsAt: Date;
  status: string;
  seasonType?: string | null;
}

export interface SeedRow {
  teamKey: string;
  division: string | null;
  seed: number | null;
  inPlayoffPosition: boolean;
  record: Record3;
  remaining: { games: number; opponentsWinRate: number | null };
  vsPlayoffTeams: Record3 & { games: number };
}

export interface PlayoffPicture {
  season: number;
  available: boolean;
  reason?: string;
  /** The newest standings row's update time. */
  asOf: string | null;
  clinchStatus: "not in the stored feed";
  conferences: Record<Conference, SeedRow[]>;
}

/**
 * @param season the season year
 * @param standings stored standings rows, any season
 * @param games the season's finished games
 * @param upcoming stored games not yet played
 * @param nowMs games at or before this instant are not "left"
 */
export function playoffPicture(
  season: number,
  standings: readonly StandingInput[],
  games: readonly SeasonGame[],
  upcoming: readonly UpcomingInput[],
  nowMs: number,
): PlayoffPicture {
  const rows = standings.filter(
    (r) =>
      r.season === String(season) && r.seasonType === "regular" && conferenceOf(r.teamKey) !== null,
  );
  const empty: PlayoffPicture = {
    season,
    available: false,
    asOf: null,
    clinchStatus: "not in the stored feed",
    conferences: { AFC: [], NFC: [] },
  };
  if (rows.length === 0)
    return { ...empty, reason: `no official standings stored for ${String(season)}` };
  const seeded = new Set(
    rows
      .filter((r) => r.conferenceRank !== null && r.conferenceRank <= PLAYOFF_SEEDS)
      .map((r) => r.teamKey),
  );
  const rates = winRates(games);
  // A scheduled game stored by two providers is one game (dropTwinRows).
  const left = dropTwinRows(
    upcoming
      .filter(
        (u) =>
          u.startsAt.getTime() > nowMs &&
          u.status === "scheduled" &&
          (u.seasonType ?? "regular") === "regular",
      )
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime()),
    (u) => ({ atMs: u.startsAt.getTime(), pairing: `${u.homeKey}|${u.awayKey}` }),
  );
  const toRow = (r: StandingInput): SeedRow => {
    const opponents = left
      .filter((u) => u.homeKey === r.teamKey || u.awayKey === r.teamKey)
      .map((u) => (u.homeKey === r.teamKey ? u.awayKey : u.homeKey));
    const known = opponents.map((o) => rates.get(o)).filter((x): x is number => x !== undefined);
    const vs = viewsOf(r.teamKey, games).filter((v) => seeded.has(v.opponentKey));
    return {
      teamKey: r.teamKey,
      division: divisionOf(r.teamKey),
      seed: r.conferenceRank,
      inPlayoffPosition: seeded.has(r.teamKey),
      record: { wins: r.wins, losses: r.losses, ties: r.ties },
      remaining: {
        games: opponents.length,
        opponentsWinRate: known.length
          ? round3(known.reduce((s, x) => s + x, 0) / known.length)
          : null,
      },
      vsPlayoffTeams: { games: vs.length, ...record3(vs) },
    };
  };
  const bySeed = (a: SeedRow, b: SeedRow) => (a.seed ?? 99) - (b.seed ?? 99);
  const of = (c: Conference) =>
    rows
      .filter((r) => conferenceOf(r.teamKey) === c)
      .map(toRow)
      .sort(bySeed);
  const newest = Math.max(...rows.map((r) => r.updatedAt.getTime()));
  return {
    ...empty,
    available: true,
    asOf: new Date(newest).toISOString(),
    conferences: { AFC: of("AFC"), NFC: of("NFC") },
  };
}
