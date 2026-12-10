/**
 * Task 115 — the whole season from one set of stored rows: the merged
 * games, the playoff picture and Mantua's track record. The read layer
 * (season-read.ts) fetches `SeasonRows`; everything here is pure, so the
 * tool and the brief compute the same figures from the same rows.
 */
import { TWIN_WINDOW_MS } from "../sports/game-snapshot.ts";
import type { ScoredRecord } from "../forecast/scoring.ts";
import { conferenceOf } from "./nfl-divisions.ts";
import { playoffPicture, type PlayoffPicture, type StandingInput } from "./playoff-picture.ts";
import type { LineInput, ScoringPlayInput } from "./game-parts.ts";
import { buildSeasonGames, type SeasonEventInput } from "./season-games.ts";
import { seasonContextText, teamSeasonProfile, type SeedNote } from "./season-text.ts";
import { trackRecord, type TrackGame, type TrackRecord } from "./track-record.ts";
import type { SeasonGame } from "./types.ts";

export interface SeasonRows {
  /** Every stored NFL event of the season window, any status. */
  events: SeasonEventInput[];
  lines: Record<string, LineInput[]>;
  scoringPlays: Record<string, ScoringPlayInput[]>;
  standings: StandingInput[];
  /** The scored forecast ledger (readScoredRecords). */
  ledger: ScoredRecord[];
}

export interface SeasonAnalysis {
  season: number;
  games: SeasonGame[];
  picture: PlayoffPicture;
  track: TrackRecord;
}

/** Each stored event id → the merged game it belongs to (twins share one). */
function gameIndex(
  events: readonly SeasonEventInput[],
  games: readonly SeasonGame[],
): Map<string, TrackGame> {
  const out = new Map<string, TrackGame>();
  for (const e of events) {
    const g = games.find(
      (x) =>
        x.homeKey === e.homeTeamKey &&
        x.awayKey === e.awayTeamKey &&
        Math.abs(x.startsAt.getTime() - e.startsAt.getTime()) < TWIN_WINDOW_MS,
    );
    if (g)
      out.set(e.providerEventId, {
        gameId: g.providerEventId,
        homeKey: g.homeKey,
        awayKey: g.awayKey,
      });
  }
  return out;
}

/**
 * @param season the season year
 * @param rows the stored rows of the season
 * @param nowMs the instant "games left" is measured from
 */
export function analyzeSeason(season: number, rows: SeasonRows, nowMs: number): SeasonAnalysis {
  const games = buildSeasonGames(season, rows.events, {
    lines: rows.lines,
    scoringPlays: rows.scoringPlays,
  });
  const upcoming = rows.events.flatMap((e) =>
    e.homeTeamKey && e.awayTeamKey
      ? [
          {
            homeKey: e.homeTeamKey,
            awayKey: e.awayTeamKey,
            startsAt: e.startsAt,
            status: e.status,
            seasonType: e.seasonType ?? null,
          },
        ]
      : [],
  );
  const index = gameIndex(rows.events, games);
  return {
    season,
    games,
    picture: playoffPicture(season, rows.standings, games, upcoming, nowMs),
    track: trackRecord(rows.ledger, (id) => index.get(id) ?? null),
  };
}

/**
 * @param picture the season's playoff picture
 * @param teamKey canonical key
 * @returns the team's seed note, or null when no standings row carries it
 */
export function seedNoteOf(picture: PlayoffPicture, teamKey: string): SeedNote | null {
  const conference = conferenceOf(teamKey);
  if (!conference || !picture.asOf) return null;
  const row = picture.conferences[conference].find((r) => r.teamKey === teamKey);
  return row ? { seed: row.seed, conference, asOf: picture.asOf } : null;
}

/**
 * The matchup brief's "Season context" paragraph for two teams.
 * @param season the game's season year
 * @param rows the season's stored rows
 * @param nowMs the time of the analysis
 * @param beforeMs only games that kicked off before this count (the analysed
 *   game's kickoff), so a finished game never describes itself
 * @param team the analysed side, by display name and canonical key
 * @param opponent the other side
 */
export function matchupSeasonText(
  season: number,
  rows: SeasonRows,
  nowMs: number,
  beforeMs: number,
  team: { name: string; key: string },
  opponent: { name: string; key: string },
): string {
  const a = analyzeSeason(season, rows, nowMs);
  const before = a.games.filter((g) => g.startsAt.getTime() < beforeMs);
  const profile = (t: { name: string; key: string }) =>
    teamSeasonProfile(t.name, t.key, before, seedNoteOf(a.picture, t.key));
  return seasonContextText(profile(team), profile(opponent));
}
