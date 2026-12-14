/**
 * P88: the home-page chat's read of the day's Featured Matchup, the same
 * game the home page's card shows, chosen by `pickFeatured` from stored
 * data. Facts only: why the game was chosen, never a price, a probability
 * or a pick. Database only.
 */
import type { DB } from "../../db/client.ts";
import { easternKickoffLabel, easternMinutesOfDay } from "../sports/kickoff-context.ts";
import type { FeaturedMatchup, FeaturedReason, FeaturedSide } from "./featured.ts";
import { readFeatured } from "./featured-store.ts";
import { readDayCounts } from "./store.ts";
import { todayLeagues, type TodayLeague } from "./today.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

export interface ChatFeaturedSide {
  team: string;
  /** National ranking for a college side, when it has one. */
  rank?: number;
  /** Record in its stored table, when stored. */
  record?: string;
  /** Only while the game is being played. */
  score?: number;
}

export interface ChatFeatured {
  featured: {
    league: string;
    startEastern: string;
    status: "scheduled" | "in_progress";
    home: ChatFeaturedSide;
    away: ChatFeaturedSide;
    shownOn?: string;
    event?: string;
    neutralSite?: true;
    liveDetail?: string;
    /** Why it was chosen, in the order the page gives it. */
    why: string[];
    /** Whether Mantua has a market on it (the NFL today). */
    hasMarket: boolean;
  } | null;
  note?: string;
}

/** The reasons in words, as the home page's card says them. */
export function reasonText(reason: FeaturedReason, group: string | undefined): string {
  switch (reason) {
    case "primetime":
      return "primetime on national TV";
    case "national_tv":
      return "on national TV";
    case "championship":
      return "a championship game";
    case "playoff":
      return "a playoff game";
    case "same_group":
      return group ? `both teams in the ${group}` : "both teams in one division";
    case "both_ranked":
      return "two ranked teams";
    case "ranked":
      return "a ranked team";
    case "top_of_table":
      return "both near the top of their table";
    case "most_traded":
      return "the most traded game on Mantua today";
  }
}

function chatSide(s: FeaturedSide): ChatFeaturedSide {
  return {
    team: s.name,
    ...(s.rank !== undefined ? { rank: s.rank } : {}),
    ...(s.record ? { record: s.record } : {}),
    ...(s.score !== undefined ? { score: s.score } : {}),
  };
}

/** The pick as the chat reads it. */
export function featuredForChat(m: FeaturedMatchup | null): ChatFeatured {
  if (!m) {
    return {
      featured: null,
      note: "No game left to feature today: every game is over or none is scheduled.",
    };
  }
  return {
    featured: {
      league: m.displayName,
      startEastern: easternKickoffLabel(new Date(m.startsAt)),
      status: m.status,
      home: chatSide(m.home),
      away: chatSide(m.away),
      ...(m.broadcast ? { shownOn: m.broadcast } : {}),
      ...(m.event ? { event: m.event } : {}),
      ...(m.neutralSite ? { neutralSite: true as const } : {}),
      ...(m.liveDetail ? { liveDetail: m.liveDetail } : {}),
      why: m.reasons.map((r) => reasonText(r, m.group)),
      hasMarket: m.marketsEnabled,
    },
  };
}

/** Midnight on the Eastern clock for the day `now` is in (to the minute). */
export function easternDayStart(now: number): number {
  const minute = Math.floor(now / MINUTE_MS) * MINUTE_MS;
  return minute - easternMinutesOfDay(new Date(now)) * MINUTE_MS;
}

export async function readFeaturedForChat(db: DB, now: number): Promise<ChatFeatured> {
  const from = easternDayStart(now);
  return featuredForChat(await readFeatured(db, from, from + DAY_MS, now));
}

export interface ChatTodayLeague {
  league: string;
  /** "nfl", "nba" … as get_league_schedule takes it. */
  leagueId: string;
  games: number;
  live: number;
  finished: number;
  /** Eastern time of the next start still to come, when there is one. */
  nextStartEastern?: string;
  /** Whether Mantua has markets on the league (the NFL today). */
  hasMarkets: boolean;
}

/**
 * P90: today's games across every league, as the home page's "Today's
 * League Matches" counts them (Eastern day). Counts only: who plays comes
 * from get_league_schedule or get_nfl_schedule.
 */
export function todayForChat(
  rows: readonly TodayLeague[],
  marketLeagues: ReadonlySet<string>,
): { day: string; leagues: ChatTodayLeague[]; note?: string } {
  return {
    day: "today, Eastern time",
    leagues: rows.map((r) => ({
      league: r.displayName,
      leagueId: r.leagueId,
      games: r.games,
      live: r.live,
      finished: r.finals,
      ...(r.nextStartsAt
        ? { nextStartEastern: easternKickoffLabel(new Date(r.nextStartsAt)) }
        : {}),
      hasMarkets: marketLeagues.has(r.leagueId),
    })),
    ...(rows.length === 0 ? { note: "No league Mantua stores has a game today." } : {}),
  };
}

export async function readTodayForChat(db: DB, now: number, marketLeagues: ReadonlySet<string>) {
  const from = easternDayStart(now);
  return todayForChat(
    todayLeagues(await readDayCounts(db, from, from + DAY_MS, now)),
    marketLeagues,
  );
}
