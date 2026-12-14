/**
 * "Today in other leagues" on the home page: the leagues with a schedule
 * and no market, grouped the way the navigation groups them (college
 * basketball is one entry, soccer is one entry), with a count and one
 * line on where the day stands. Counts and times only.
 */
import type { SoccerLeague, Sport, SportId } from "../sports.ts";

/** The app's lists of sports and soccer leagues (`sports.ts`), passed in
 *  so this file holds no component imports and runs under the unit tests. */
export interface Catalog {
  sports: readonly Sport[];
  soccer: readonly Pick<SoccerLeague, "id" | "label">[];
}

/** One league's day, as `GET /api/sports/today` returns it. */
export interface TodayLeague {
  leagueId: string;
  displayName: string;
  games: number;
  live: number;
  finals: number;
  firstStartsAt: string;
  nextStartsAt: string | null;
}

export interface TodayRow {
  sport: Sport;
  games: number;
  live: number;
  finals: number;
  /** The next start still to come, ms epoch, or null. */
  nextStartsAt: number | null;
  /** The leagues inside a grouped entry, busiest first; empty otherwise. */
  leagues: string[];
}

const COLLEGE_LABELS = new Map([
  ["ncaam", "Men"],
  ["ncaaw", "Women"],
]);

/** The navigation entry a league belongs to; null for one the app does not list. */
export function sportOfLeague(leagueId: string, catalog: Catalog): SportId | null {
  if (catalog.soccer.some((l) => l.id === leagueId)) return "soccer";
  if (COLLEGE_LABELS.has(leagueId)) return "ncaab";
  const sport = catalog.sports.find((s) => s.id === leagueId && s.coverage === "soon");
  return sport ? sport.id : null;
}

/** The leagues as home page rows, in the navigation's order. */
export function todayRows(leagues: readonly TodayLeague[], catalog: Catalog): TodayRow[] {
  const rows = new Map<SportId, TodayRow & { parts: { label: string; games: number }[] }>();
  for (const league of leagues) {
    const id = sportOfLeague(league.leagueId, catalog);
    const sport = catalog.sports.find((s) => s.id === id);
    if (!id || !sport || league.games <= 0) continue;
    const row = rows.get(id) ?? {
      sport,
      games: 0,
      live: 0,
      finals: 0,
      nextStartsAt: null,
      leagues: [],
      parts: [],
    };
    row.games += league.games;
    row.live += league.live;
    row.finals += league.finals;
    const next = league.nextStartsAt === null ? Number.NaN : Date.parse(league.nextStartsAt);
    if (Number.isFinite(next) && (row.nextStartsAt === null || next < row.nextStartsAt)) {
      row.nextStartsAt = next;
    }
    const label =
      catalog.soccer.find((l) => l.id === league.leagueId)?.label ??
      COLLEGE_LABELS.get(league.leagueId);
    if (label) row.parts.push({ label, games: league.games });
    rows.set(id, row);
  }
  return catalog.sports.flatMap((s) => {
    const row = rows.get(s.id);
    if (!row) return [];
    const { parts, ...rest } = row;
    return [{ ...rest, leagues: parts.sort((a, b) => b.games - a.games).map((p) => p.label) }];
  });
}

/** "6 games" / "1 game". */
export function gamesLine(games: number): string {
  return `${String(games)} ${games === 1 ? "game" : "games"}`;
}

/**
 * Where the day stands: live now, the next start, or all finished. With
 * games on and more to come it says both: "2 live now, next at 7:00 PM".
 */
export function statusLine(row: TodayRow, locale?: string): string {
  const next =
    row.nextStartsAt === null
      ? null
      : new Date(row.nextStartsAt).toLocaleTimeString(locale, {
          hour: "numeric",
          minute: "2-digit",
        });
  if (row.live > 0) {
    return `${String(row.live)} live now${next === null ? "" : `, next at ${next}`}`;
  }
  if (next !== null) return `Next at ${next}`;
  return row.finals >= row.games ? "All finished" : "";
}

/** "Premier League, La Liga and 3 more". */
export function leaguesLine(names: readonly string[], shown = 2): string {
  if (names.length <= shown) return names.join(", ");
  return `${names.slice(0, shown).join(", ")} and ${String(names.length - shown)} more`;
}
