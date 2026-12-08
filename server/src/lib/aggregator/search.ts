/**
 * Market aggregator — one search to Mantua's games. A search is a team
 * ("Bears"), a matchup ("Bears–Jaguars", "CHI @ JAX") or a sentence that
 * names them ("where can I trade Bears Jaguars"). The game is found on
 * Mantua's own schedule first; the other platforms are then matched to that
 * game by the existing team-and-kickoff matcher, so every platform row is
 * the same game and the same team.
 *
 * Pure.
 */
import type { EventRow } from "../sports/agent-sports-tools.ts";
import { easternDate } from "../sports/kickoff-context.ts";
import { eventAbbr, nicknameOf } from "../sports/prediction-markets.ts";
import type { Side, SideReason } from "./types.ts";

export type SearchEvent = Pick<
  EventRow,
  | "id"
  | "providerEventId"
  | "homeTeam"
  | "awayTeam"
  | "homeTeamKey"
  | "awayTeamKey"
  | "startsAt"
  | "status"
  | "homeWinProbabilityBps"
>;

export interface SearchHit<E extends SearchEvent = SearchEvent> {
  event: E;
  side: Side;
  sideReason: SideReason;
  /** 2: both teams named; 1: one. */
  teamsMatched: 1 | 2;
  /** Other schedule rows for the same game (a second provider's row that
   *  ingest did not fold into this one). Mantua's market may hang off one
   *  of these instead of `event`. */
  twins: E[];
}

/** Other spellings of an abbreviation a trader may type. */
const ABBR_SPELLINGS: Readonly<Record<string, readonly string[]>> = {
  LA: ["LAR"],
  JAC: ["JAX"],
  WAS: ["WSH"],
};

/** Lower-case words only: "Bears–Jaguars" → "bears jaguars". */
export function normaliseQuery(q: string): string {
  return q
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Position of `phrase` as whole words inside `text`, or -1. */
function wordIndex(text: string, phrase: string): number {
  if (!phrase) return -1;
  const i = ` ${text} `.indexOf(` ${phrase} `);
  return i;
}

/**
 * Where a team is named in the search, or -1: by nickname ("bears"), by
 * city ("chicago", "tampa bay"), or by abbreviation typed in capitals
 * ("CHI") or as the whole of a short search ("chi jax").
 */
export function teamPosition(rawQuery: string, teamName: string, abbr: string | null): number {
  const q = normaliseQuery(rawQuery);
  const name = normaliseQuery(teamName);
  const nick = normaliseQuery(nicknameOf(teamName));
  const city = name.endsWith(nick) ? name.slice(0, name.length - nick.length).trim() : "";
  const found: number[] = [wordIndex(q, name), wordIndex(q, nick), wordIndex(q, city)];
  if (abbr) {
    const words = q.split(" ");
    const shortSearch = words.every((w) => w.length <= 3 || w === "vs" || w === "at");
    for (const a of [abbr, ...(ABBR_SPELLINGS[abbr] ?? [])]) {
      const typedInCapitals = new RegExp(`(^|[^A-Za-z0-9])${a}([^A-Za-z0-9]|$)`).test(rawQuery);
      if (typedInCapitals || shortSearch) found.push(wordIndex(q, a.toLowerCase()));
    }
  }
  const hits = found.filter((i) => i >= 0);
  return hits.length === 0 ? -1 : Math.min(...hits);
}

/** A game can still be traded or is in play: not final, and not long past. */
const PAST_KICKOFF_HOURS = 8;

export function isOpenGame(e: Pick<SearchEvent, "status" | "startsAt">, nowMs: number): boolean {
  if (e.status === "final" || e.status === "postponed" || e.status === "cancelled") return false;
  return e.startsAt.getTime() >= nowMs - PAST_KICKOFF_HOURS * 3_600_000;
}

export const MAX_RESULTS = 5;

/**
 * The open games a search names, best first: games where both teams are
 * named beat games where one is; then the soonest kickoff. When any game
 * names both teams, single-team games are dropped.
 * @param preferSide an explicit side that overrides the search's own order
 */
export function searchEvents<E extends SearchEvent>(
  events: readonly E[],
  query: string,
  nowMs: number,
  preferSide?: Side,
): SearchHit<E>[] {
  const hits: SearchHit<E>[] = [];
  const seen = new Map<string, SearchHit<E>>();
  for (const e of events) {
    if (!isOpenGame(e, nowMs)) continue;
    const home = teamPosition(query, e.homeTeam, eventAbbr(e, "home"));
    const away = teamPosition(query, e.awayTeam, eventAbbr(e, "away"));
    if (home < 0 && away < 0) continue;
    // Two providers can list one game twice (R-012): one result, the
    // first row; the other row is kept beside it as a twin.
    const key = `${nicknameOf(e.homeTeam)}:${nicknameOf(e.awayTeam)}:${easternDate(e.startsAt)}`;
    const first = seen.get(key);
    if (first) {
      first.twins.push(e);
      continue;
    }
    const named: Side =
      home >= 0 && away >= 0 ? (home <= away ? "home" : "away") : home >= 0 ? "home" : "away";
    const hit: SearchHit<E> = {
      event: e,
      side: preferSide ?? named,
      sideReason: preferSide ? "chosen" : "named in the search",
      teamsMatched: home >= 0 && away >= 0 ? 2 : 1,
      twins: [],
    };
    seen.set(key, hit);
    hits.push(hit);
  }
  const both = hits.some((h) => h.teamsMatched === 2);
  return hits
    .filter((h) => !both || h.teamsMatched === 2)
    .sort(
      (a, b) =>
        b.teamsMatched - a.teamsMatched || a.event.startsAt.getTime() - b.event.startsAt.getTime(),
    )
    .slice(0, MAX_RESULTS);
}

/** The side to show for a game opened by id (no search text). */
export function defaultSide(e: Pick<SearchEvent, "homeWinProbabilityBps">): {
  side: Side;
  sideReason: SideReason;
} {
  const book = e.homeWinProbabilityBps ?? null;
  if (book === null) return { side: "home", sideReason: "home team" };
  return { side: book >= 5000 ? "home" : "away", sideReason: "sportsbook favourite" };
}
