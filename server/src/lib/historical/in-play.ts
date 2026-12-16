/**
 * Which seasons the daily history refresh stores again (history-ingest
 * workflow, scheduled run). A season is "in play" from its first month to
 * one month after its last, so late corrections from the source still land.
 * Season ids follow TEAM_BOX_DATASETS: the ending year for the NBA, NHL and
 * college basketball; the starting year for everything else.
 *
 * Liga MX, the Champions League, the Europa League and MLS are left out:
 * their source has no current season (read 2026-12-16), so a refresh would
 * only fail on a missing file.
 */
export interface InPlayWindow {
  /** First month of the season, 1-12. */
  start: number;
  /** Last month refreshed, 1-12 (the season's end plus one month). */
  end: number;
  /** Whether the season id is the year the season starts or ends. */
  id: "start" | "end";
}

export const IN_PLAY_WINDOWS: Record<string, InPlayWindow> = {
  nba: { start: 10, end: 7, id: "end" },
  nhl: { start: 10, end: 7, id: "end" },
  ncaam: { start: 11, end: 5, id: "end" },
  ncaaw: { start: 11, end: 5, id: "end" },
  nfl: { start: 9, end: 3, id: "start" },
  ncaaf: { start: 8, end: 2, id: "start" },
  wnba: { start: 5, end: 11, id: "start" },
  mlb: { start: 3, end: 12, id: "start" },
  epl: { start: 8, end: 6, id: "start" },
  laliga: { start: 8, end: 6, id: "start" },
  bundesliga: { start: 8, end: 6, id: "start" },
  seriea: { start: 8, end: 6, id: "start" },
  ligue1: { start: 8, end: 6, id: "start" },
};

/** The in-play season of each league on `date` (UTC), in registry order. */
export function inPlaySeasons(date: Date): { league: string; season: number }[] {
  const m = date.getUTCMonth() + 1;
  const y = date.getUTCFullYear();
  const out: { league: string; season: number }[] = [];
  for (const [league, w] of Object.entries(IN_PLAY_WINDOWS)) {
    let startYear: number | null = null;
    if (w.start <= w.end) {
      if (m >= w.start && m <= w.end) startYear = y;
    } else if (m >= w.start) startYear = y;
    else if (m <= w.end) startYear = y - 1;
    if (startYear === null) continue;
    out.push({ league, season: w.id === "start" ? startYear : startYear + 1 });
  }
  return out;
}
