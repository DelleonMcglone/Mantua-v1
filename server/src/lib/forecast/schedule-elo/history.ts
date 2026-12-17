/**
 * Audit A-2 (2026-12-16): v1 rates each league from the current season's
 * stored finals only, so every team starts level and early-season
 * forecasts are underconfident. v2 is the same Elo with the same settings,
 * seeded from the stored team history (`team_game_stats`) before the
 * schedule's own finals. It is a new model version with its own count;
 * v1 keeps recording unchanged, so its record is not lost.
 *
 * Point in time: a history row is used only when it was available
 * (`available_at`) before the moment forecast, and only for a game that
 * started before it. Team keys: the history's provider ids are ESPN's, the
 * schedule's keys are `<league>:<ESPN id>` or `<league>:<ABBREVIATION>` by
 * the registry; a league whose history keys do not match the schedule's
 * teams (below MIN_KEY_MATCH) gets no v2 forecast at all rather than a
 * forecast seeded from the wrong teams.
 */
import {
  LEAGUE_ELO_PARAMS,
  SCHEDULE_ELO_MODEL,
  type EloFinal,
  type LeagueEloParams,
} from "./model.ts";

export const SCHEDULE_ELO_MODEL_V2 = "elo-league-v2";
/** Seasons of history before the forecast used to seed the ratings. */
export const HISTORY_SEASONS = 3;
/** Share of the schedule's recent teams that must be found in the history. */
export const MIN_KEY_MATCH = 0.9;

/** "elo-league-v2-nba-k20-h100-c0.75-m10-hist3". */
export function scheduleEloV2Version(league: string, p: LeagueEloParams): string {
  const draw = p.drawRate === undefined ? "" : `-d${String(p.drawRate)}`;
  return `${SCHEDULE_ELO_MODEL_V2}-${league}-k${String(p.k)}-h${String(p.home)}-c${String(p.carry)}-m${String(p.minGames)}${draw}-hist${String(HISTORY_SEASONS)}`;
}

/** One team-game row of the history, as stored. */
export interface HistoryRow {
  providerGameId: string;
  providerTeamId: string;
  providerOpponentId: string;
  teamAbbreviation: string | null;
  isHome: boolean;
  teamScore: number;
  opponentScore: number;
  /** Unix seconds. */
  startsAt: number;
  seasonType: string;
}

export type TeamKeyBy = "abbreviation" | "providerId";

function key(league: string, by: TeamKeyBy, id: string, abbr: string | null): string | null {
  if (by === "providerId") return `${league}:${id}`;
  return abbr === null || abbr.trim() === "" ? null : `${league}:${abbr.trim().toUpperCase()}`;
}

/**
 * The history's finals, one per game, keyed the schedule's way. Each game
 * has a row per side; the home side's row gives the score, and each side's
 * own row gives its abbreviation. Preseason rows are left out, as v1 leaves
 * them out.
 */
export function historyFinals(
  league: string,
  by: TeamKeyBy,
  rows: readonly HistoryRow[],
): (EloFinal & { gameId: string })[] {
  const abbr = new Map<string, string | null>();
  for (const r of rows) abbr.set(`${r.providerGameId}:${r.providerTeamId}`, r.teamAbbreviation);
  const out: (EloFinal & { gameId: string })[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (!r.isHome || r.seasonType === "preseason" || seen.has(r.providerGameId)) continue;
    const home = key(league, by, r.providerTeamId, r.teamAbbreviation);
    const awayAbbr = abbr.get(`${r.providerGameId}:${r.providerOpponentId}`) ?? null;
    const away = key(league, by, r.providerOpponentId, awayAbbr);
    if (home === null || away === null) continue;
    seen.add(r.providerGameId);
    out.push({
      gameId: r.providerGameId,
      home,
      away,
      homeScore: r.teamScore,
      awayScore: r.opponentScore,
      startsAt: r.startsAt,
      neutral: false,
    });
  }
  return out;
}

/** The share of `scheduleTeams` that appear in the history's finals. */
export function keyMatch(scheduleTeams: ReadonlySet<string>, history: readonly EloFinal[]): number {
  if (scheduleTeams.size === 0) return 0;
  const known = new Set<string>();
  for (const g of history) {
    known.add(g.home);
    known.add(g.away);
  }
  let hit = 0;
  for (const t of scheduleTeams) if (known.has(t)) hit += 1;
  return hit / scheduleTeams.size;
}

/**
 * History first, then the schedule's own finals; a game in both (same ESPN
 * game id) is taken once, from the schedule.
 */
export function mergeFinals(
  history: readonly (EloFinal & { gameId: string })[],
  schedule: readonly (EloFinal & { gameId: string })[],
): EloFinal[] {
  const ids = new Set(schedule.map((g) => g.gameId));
  return [...history.filter((g) => !ids.has(g.gameId)), ...schedule].sort(
    (a, b) => a.startsAt - b.startsAt,
  );
}

export { LEAGUE_ELO_PARAMS, SCHEDULE_ELO_MODEL };
