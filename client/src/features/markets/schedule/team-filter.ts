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
