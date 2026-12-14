/**
 * Finding a team in a long list of games. College basketball has more
 * than a hundred games on a Saturday; the page offers a search box once a
 * list is long enough to need one.
 */
import type { SlateEvent } from "../use-slate.ts";

/** Lists at least this long get the search box. */
export const FILTER_MIN_GAMES = 12;

/** Lower case, accents removed, punctuation to spaces: "São José St." →
 *  "sao jose st". */
export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * True when every word typed starts a word of one side's name or is the
 * start of its abbreviation. All the words must fit the same side, so
 * "north car" finds North Carolina and not a game between North Texas and
 * Carolina. An empty search matches every game.
 */
export function matchesTeam(event: Pick<SlateEvent, "home" | "away">, query: string): boolean {
  const words = normalize(query).split(" ").filter(Boolean);
  if (words.length === 0) return true;
  return [event.home, event.away].some((team) => {
    const nameWords = normalize(team.name).split(" ");
    const abbreviation = normalize(team.abbreviation);
    return words.every((w) => nameWords.some((n) => n.startsWith(w)) || abbreviation.startsWith(w));
  });
}

/** True when either side of the game is ranked (college leagues). */
export function hasRankedTeam(event: {
  home: { rank?: number };
  away: { rank?: number };
}): boolean {
  return event.home.rank !== undefined || event.away.rank !== undefined;
}

/** A standings table, as far as the conference filter needs it. */
export interface ConferenceTable {
  name: string;
  kind?: "ranking";
  rows: readonly { team: string }[];
}

/** A league with at least this many tables has conferences worth a filter
 *  (college). The professional leagues have two or three. */
export const CONFERENCE_MIN_TABLES = 4;

/**
 * Each conference's teams, by normalized full name, from the league's
 * standings tables. A national poll is not a conference. Empty for a
 * league with only a few tables.
 */
export function conferencesOf(groups: readonly ConferenceTable[]): Map<string, Set<string>> {
  const tables = groups.filter((g) => g.kind !== "ranking");
  const out = new Map<string, Set<string>>();
  if (tables.length < CONFERENCE_MIN_TABLES) return out;
  for (const table of tables) {
    out.set(table.name, new Set(table.rows.map((r) => normalize(r.team))));
  }
  return out;
}

/** True when either side of the game is one of `teams`. */
export function inConference(
  event: { home: { name: string }; away: { name: string } },
  teams: ReadonlySet<string>,
): boolean {
  return teams.has(normalize(event.home.name)) || teams.has(normalize(event.away.name));
}

/** The conferences with a game in `events`, in the standings' order. */
export function conferencesPlaying(
  events: readonly { home: { name: string }; away: { name: string } }[],
  conferences: ReadonlyMap<string, ReadonlySet<string>>,
): string[] {
  return [...conferences.entries()]
    .filter(([, teams]) => events.some((e) => inConference(e, teams)))
    .map(([name]) => name);
}
