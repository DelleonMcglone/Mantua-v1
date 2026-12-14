/**
 * Opening dates checked against the league's own announcement.
 *
 * The schedule feed finds a next season's first game by itself, and the
 * page shows that as "expected, not confirmed". A date is shown as
 * confirmed only when it is listed here, and it is listed here only after
 * someone read it on the league's own site. Each entry records the page
 * and the day it was read.
 *
 * To confirm a date: read it on the league's site, add an entry, and say
 * in the pull request where it was read. Do not list a date taken from a
 * news report, and do not list one the league itself calls preliminary.
 * An entry stops applying by itself once its date has passed.
 *
 * Checked and deliberately not listed (2026-12-14):
 * - MLB 2027: news reports of the league's July 2026 release give March 24
 *   (one game) and March 25, matching the feed, but mlb.com refused the
 *   read, and the labor agreement expired on 2026-12-01.
 * - WNBA 2027: wnba.com lists no 2027 date. May 7 is a news report.
 */
export interface OfficialOpening {
  leagueId: string;
  /** The season the date opens, as the page shows it. */
  season: string;
  /** The first game's start, ISO 8601 UTC. */
  startsAt: string;
  /** The league's own page that states the date. */
  source: string;
  /** The day the page was read, YYYY-MM-DD. */
  checkedOn: string;
}

export const OFFICIAL_OPENINGS: readonly OfficialOpening[] = [
  {
    // "The schedule begins on Friday, February 19", 8 pm ET.
    leagueId: "mls",
    season: "2027",
    startsAt: "2027-02-20T01:00:00.000Z",
    source:
      "https://www.mlssoccer.com/2027mlssprintseason/news/2027-mls-sprint-season-schedule-unveiled",
    checkedOn: "2026-12-14",
  },
  {
    // Clausura 2027 starts Friday 8 January, 19:00 in Mexico City.
    leagueId: "ligamx",
    season: "Clausura 2027",
    startsAt: "2027-01-09T01:00:00.000Z",
    source:
      "https://www.ligamx.net/cancha/detallenoticia/48233/calendario-oficial-del-torneo-clausura-2027",
    checkedOn: "2026-12-14",
  },
];

/** The league's confirmed opening that is still ahead of `now`, if any. */
export function officialOpening(
  leagueId: string,
  now: number,
  list: readonly OfficialOpening[] = OFFICIAL_OPENINGS,
): OfficialOpening | null {
  return (
    list
      .filter((o) => o.leagueId === leagueId && Date.parse(o.startsAt) > now)
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
      .at(0) ?? null
  );
}

/** The feed and the announcement name the same day when their starts are
 *  this close: the feed's kickoff time can differ from the announced one. */
export const SAME_DAY_MS = 18 * 60 * 60_000;
