/**
 * The generalized ESPN schedule reader: one parser and one fetcher for
 * every league in the registry.
 *
 * It reads two things from the same scoreboard response: the games, and
 * the season's own facts (its dates, its phase and its calendar of game
 * days, weeks or rounds), so a league's season state costs no extra call.
 *
 * This is the schedule side only. The NFL adapter (lib/sports/espn.ts)
 * keeps its own strict parser because markets settle on what it returns;
 * nothing settles on this one. The feed is the undocumented backend
 * behind espn.com (see espn.ts): fields are read as unknown and checked.
 *
 * Feed behavior measured on 2026-12-13:
 *  - `dates=YYYYMM` returns a whole month, `dates=YYYYMMDD` one day;
 *  - `dates=YYYYMMDD-YYYYMMDD` ranges were refused (400) on every league;
 *  - `limit` above 1,000 silently falls back to a small default, and for
 *    college football above about 500 (its registry entry asks for 400);
 *  - college feeds return a featured subset unless `groups` is given.
 */
import { mapEspnSeasonType, parseVenue } from "../sports/espn.ts";
import type { ProviderEventStatus, SeasonType } from "../sports/provider.ts";
import { ResilientJson } from "../sports/resilience.ts";
import {
  type BookLine,
  parseScheduleBookLines,
  parseScheduleLine,
  type ScheduleLine,
} from "./line.ts";
import type { RegistryLeague } from "./registry.ts";
import type {
  CalendarEntry,
  CalendarSection,
  SeasonCalendar,
  SeasonFacts,
  SeasonPhase,
} from "./season-state.ts";

export interface ScheduleTeam {
  providerId: string;
  key: string;
  name: string;
  abbreviation: string;
  logo?: string;
}

export interface ScheduleEvent {
  providerEventId: string;
  /** Scheduled start, Unix seconds UTC. */
  startsAt: number;
  status: ProviderEventStatus;
  home: ScheduleTeam;
  away: ScheduleTeam;
  /** College: the side's national ranking (1 to 25) for this game. */
  homeRank?: number;
  awayRank?: number;
  /** The event the game belongs to ("Rose Bowl Game"), when it has one. */
  note?: string;
  /** The national networks showing the game in the United States. */
  broadcast?: string;
  /** Where a game being played stands, in the feed's own short words
   *  ("End of 2nd", "5:12 - 3rd", "Top 7th", "67'"). Only while in play. */
  liveDetail?: string;
  /** How a finished game ended, in the feed's own short words, when that
   *  was not in regular time ("Final/OT", "Final/SO", "Final/2OT",
   *  "Final/10", "AET"). Only on a final game. */
  finalDetail?: string;
  /** A finished game settled by a penalty shootout: each side's shootout
   *  score (Manchester City 4, Brighton 3 after 2-2). Both or neither. */
  homeShootout?: number;
  awayShootout?: number;
  /** The sportsbook line, only on a game still to be played and only when
   *  the feed posts a usable moneyline (see line.ts). */
  line?: ScheduleLine;
  /** Audit A-3: each book's opening and latest line, for the line history. */
  bookLines?: BookLine[];
  homeScore?: number;
  awayScore?: number;
  seasonType: SeasonType | null;
  venue?: { name: string | null; indoor: boolean | null; neutralSite: boolean };
  /** The venue's address as the feed gives it (weather reader); absent
   *  when the feed names no city. */
  place?: { city: string; state: string | null; country: string | null };
  /** True when the feed says the start time is not announced yet: the
   *  start is then midnight US Eastern of the game's day, a placeholder. */
  timeTbd?: boolean;
}

export interface ScheduleRead {
  events: ScheduleEvent[];
  /** Null when the response carried no usable season block. */
  facts: SeasonFacts | null;
  /** Served from the stale cache because the feed failed. */
  delayed: boolean;
  /** Review F-18 — when the answer was fetched from the feed (epoch ms),
   *  not when it was handed over: a cached answer keeps its own age. */
  fetchedAt: number;
}

/** Scoreboard query parameters, e.g. `{ dates: "202612" }`. */
export type ScheduleQuery = Readonly<Record<string, string>>;

/**
 * Status names across the sports the registry covers. Soccer has its own
 * vocabulary (halves, full time, extra time, penalties).
 */
const STATUS_BY_NAME: Partial<Record<string, ProviderEventStatus>> = {
  STATUS_SCHEDULED: "scheduled",
  STATUS_DELAYED: "scheduled",
  STATUS_RAIN_DELAY: "in_progress",
  STATUS_IN_PROGRESS: "in_progress",
  STATUS_HALFTIME: "in_progress",
  STATUS_END_PERIOD: "in_progress",
  STATUS_FIRST_HALF: "in_progress",
  STATUS_SECOND_HALF: "in_progress",
  STATUS_OVERTIME: "in_progress",
  STATUS_EXTRA_TIME: "in_progress",
  STATUS_END_OF_REGULATION: "in_progress",
  STATUS_END_OF_EXTRATIME: "in_progress",
  STATUS_SHOOTOUT: "in_progress",
  STATUS_FINAL: "final",
  STATUS_FINAL_OVERTIME: "final",
  STATUS_FULL_TIME: "final",
  STATUS_FINAL_AET: "final",
  STATUS_FINAL_PEN: "final",
  STATUS_POSTPONED: "postponed",
  // Play began and stopped, to finish later (like a rain delay): not postponed,
  // which settlement voids. Settlement waits for the final.
  STATUS_SUSPENDED: "in_progress",
  STATUS_CANCELED: "cancelled",
  STATUS_ABANDONED: "cancelled",
  STATUS_FORFEIT: "final",
};

/**
 * A scoreboard status. Names are checked first; an unrecognised name falls
 * back to the feed's state only where that cannot mislabel a game: `pre`
 * and `in` are safe, and `post` counts as final only when the feed also
 * marks the game completed (a cancelled game is `post` but not completed).
 */
export function mapScheduleStatus(
  name: unknown,
  state: unknown,
  completed: unknown,
): ProviderEventStatus {
  if (typeof name === "string") {
    const byName = STATUS_BY_NAME[name.toUpperCase()];
    if (byName) return byName;
  }
  if (state === "pre") return "scheduled";
  if (state === "in") return "in_progress";
  if (state === "post" && completed === true) return "final";
  return "unknown";
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null ? (v as Record<string, unknown>) : null;
}

function asId(v: unknown): string {
  if (typeof v === "string") return v;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return "";
}

function asNumber(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function asTime(v: unknown): number | null {
  const t = typeof v === "string" ? Date.parse(v) : Number.NaN;
  return Number.isFinite(t) ? t : null;
}

/** The venue's city, state and country, trimmed to the stored widths. */
export function parseVenuePlace(
  competition: Record<string, unknown>,
): ScheduleEvent["place"] | undefined {
  const venue = competition["venue"];
  if (!venue || typeof venue !== "object") return undefined;
  const address = (venue as Record<string, unknown>)["address"];
  if (!address || typeof address !== "object") return undefined;
  const a = address as Record<string, unknown>;
  const city = asText(a["city"]).trim().slice(0, 64);
  if (city === "") return undefined;
  const state = asText(a["state"]).trim().slice(0, 32);
  const country = asText(a["country"]).trim().slice(0, 32);
  return { city, state: state === "" ? null : state, country: country === "" ? null : country };
}

function asText(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

/** A team's key within its league (registry.ts, `teamKeyBy`). */
export function scheduleTeamKey(
  league: RegistryLeague,
  providerId: string,
  abbreviation: string,
): string {
  return league.teamKeyBy === "abbreviation"
    ? `${league.leagueId}:${abbreviation.toUpperCase()}`
    : `${league.leagueId}:${providerId}`;
}

function parseTeam(competitor: Record<string, unknown>, league: RegistryLeague): ScheduleTeam {
  const team = asRecord(competitor["team"]);
  if (!team) throw new Error("competitor has no team");
  const providerId = asId(team["id"]);
  const name = asText(team["displayName"]) || asText(team["name"]) || asText(team["location"]);
  // A placeholder side ("TBD", "Winner of ...") has no real team behind it.
  if (providerId === "" || name === "" || Number(providerId) < 0) {
    throw new Error("team is a placeholder");
  }
  const abbreviation = (asText(team["abbreviation"]) || name.slice(0, 4)).toUpperCase();
  const logo = asText(team["logo"]);
  return {
    providerId,
    key: scheduleTeamKey(league, providerId, abbreviation),
    name,
    abbreviation,
    ...(logo !== "" ? { logo } : {}),
  };
}

/** Normalize one scoreboard event. Throws on anything unusable. */
export function parseScheduleEvent(raw: unknown, league: RegistryLeague): ScheduleEvent {
  const event = asRecord(raw);
  if (!event) throw new Error("event is not an object");
  const providerEventId = asId(event["id"]);
  if (providerEventId === "") throw new Error("event has no id");
  const date = asTime(event["date"]);
  if (date === null) throw new Error("event has no date");

  const competitions = event["competitions"];
  const competition = Array.isArray(competitions) ? asRecord(competitions[0]) : null;
  if (!competition) throw new Error("event has no competition");
  const competitors = competition["competitors"];
  if (!Array.isArray(competitors)) throw new Error("competition has no competitors");

  // Home and away come from the explicit flag, never from array order.
  let homeRaw: Record<string, unknown> | null = null;
  let awayRaw: Record<string, unknown> | null = null;
  for (const c of competitors) {
    const rec = asRecord(c);
    if (rec?.["homeAway"] === "home") homeRaw = rec;
    else if (rec?.["homeAway"] === "away") awayRaw = rec;
  }
  if (!homeRaw || !awayRaw) throw new Error("could not identify home and away");

  const statusRec = asRecord(competition["status"]) ?? asRecord(event["status"]);
  const type = asRecord(statusRec?.["type"]);
  const status = mapScheduleStatus(type?.["name"], type?.["state"], type?.["completed"]);

  const season = asRecord(event["season"]);
  // Soccer stages come as a slug ("mls-cup"), not a numbered phase.
  let seasonType = mapEspnSeasonType(season?.["type"]);
  if (
    seasonType === null &&
    league.postseasonPattern?.test(asText(season?.["slug"]).replaceAll("-", " "))
  ) {
    seasonType = "postseason";
  }
  const started = status === "in_progress" || status === "final";
  const homeScore = started ? asNumber(homeRaw["score"]) : undefined;
  const awayScore = started ? asNumber(awayRaw["score"]) : undefined;
  const venue = parseVenue(competition);
  const place = parseVenuePlace(competition);
  const note = parseNote(competition);
  const broadcast = parseBroadcast(competition);
  const liveDetail =
    status === "in_progress"
      ? asText(type?.["shortDetail"]).replace(/\s+/g, " ").trim().slice(0, MAX_LIVE_DETAIL)
      : "";
  const homeShootout = status === "final" ? shootoutScore(homeRaw["shootoutScore"]) : undefined;
  const awayShootout = status === "final" ? shootoutScore(awayRaw["shootoutScore"]) : undefined;
  const shootout = homeShootout !== undefined && awayShootout !== undefined;
  const finalDetail =
    status === "final"
      ? finalEnding(type?.["name"], type?.["shortDetail"], shootout, league.sportId === "soccer")
      : "";
  const homeRank = parseRank(homeRaw, league);
  const awayRank = parseRank(awayRaw, league);
  const line =
    status === "scheduled"
      ? parseScheduleLine(competition, league.sportId === "soccer")
      : undefined;
  const bookLines =
    status === "scheduled" ? parseScheduleBookLines(competition, league.sportId === "soccer") : [];

  return {
    providerEventId,
    startsAt: Math.floor(date / 1000),
    status,
    home: parseTeam(homeRaw, league),
    away: parseTeam(awayRaw, league),
    ...(homeScore !== undefined ? { homeScore } : {}),
    ...(awayScore !== undefined ? { awayScore } : {}),
    seasonType,
    ...(venue ? { venue } : {}),
    ...(place ? { place } : {}),
    // Only a game still to be played, and only when the feed says so.
    ...(status === "scheduled" && competition["timeValid"] === false ? { timeTbd: true } : {}),
    ...(note !== undefined ? { note } : {}),
    ...(broadcast !== undefined ? { broadcast } : {}),
    ...(liveDetail !== "" ? { liveDetail } : {}),
    ...(finalDetail !== "" ? { finalDetail } : {}),
    ...(shootout ? { homeShootout, awayShootout } : {}),
    ...(line ? { line } : {}),
    ...(bookLines.length > 0 ? { bookLines } : {}),
    ...(homeRank !== undefined ? { homeRank } : {}),
    ...(awayRank !== undefined ? { awayRank } : {}),
  };
}

/** The longest "where the game stands" text kept. */
export const MAX_LIVE_DETAIL = 32;

/** A side's penalty shootout score: a whole number from 0 to 99. */
export function shootoutScore(v: unknown): number | undefined {
  const n = asNumber(v);
  return n !== undefined && Number.isInteger(n) && n >= 0 && n <= 99 ? n : undefined;
}

/** The longest "how a game ended" text kept. */
export const MAX_FINAL_DETAIL = 16;

/**
 * How a finished game ended, when the feed says it went past regular
 * time: its short status unless that is plain "Final" or "FT". Anything
 * else the feed says there is kept as it reads, at most 16 characters.
 */
export function parseFinalDetail(shortDetail: unknown): string {
  const text = asText(shortDetail).replace(/\s+/g, " ").trim();
  if (text === "" || /^(final|ft|full time)$/i.test(text)) return "";
  return text.slice(0, MAX_FINAL_DETAIL);
}

/** Status names that say a game ended in regular time. */
const REGULAR_TIME_FINALS = new Set(["STATUS_FINAL", "STATUS_FULL_TIME"]);
/** Status names that say how a game ended past regular time. */
const ENDING_BY_STATUS: Partial<Record<string, string>> = {
  STATUS_FINAL_AET: "AET",
  STATUS_FINAL_PEN: "PEN",
  STATUS_FINAL_OVERTIME: "Final/OT",
};

/**
 * Review F-6 — how a final game ended: the short detail when it says
 * anything past "Final"/"FT", else the status NAME (`STATUS_FINAL_AET`,
 * `STATUS_FINAL_PEN`) or a shootout score. A soccer final whose name is not a plain
 * regular-time final and whose detail says nothing reads "unconfirmed", so
 * the 90-minute market waits for review instead of settling on what may be
 * a 120-minute score.
 */
export function finalEnding(
  name: unknown,
  shortDetail: unknown,
  shootout: boolean,
  soccer: boolean,
): string {
  const detail = parseFinalDetail(shortDetail);
  if (detail !== "") return detail;
  const byName = ENDING_BY_STATUS[asText(name)];
  if (byName !== undefined) return byName;
  if (shootout) return "PEN";
  if (soccer && !REGULAR_TIME_FINALS.has(asText(name))) return "unconfirmed";
  return "";
}

/** The longest event name kept. */
export const MAX_NOTE = 96;

/**
 * The name of the event a game belongs to: the headline of the feed's
 * first note of type "event" ("Rose Bowl Game", "World Series - Game 5").
 * An ordinary game has none.
 */
function parseNote(competition: Record<string, unknown>): string | undefined {
  const notes = competition["notes"];
  for (const raw of Array.isArray(notes) ? notes : []) {
    const note = asRecord(raw);
    if (note?.["type"] !== "event") continue;
    const headline = asText(note["headline"]).replace(/\s+/g, " ").trim().slice(0, MAX_NOTE);
    if (headline !== "") return headline;
  }
  return undefined;
}

/** The most networks listed for a game, and the longest list kept. */
export const MAX_NETWORKS = 3;
export const MAX_BROADCAST = 64;

/**
 * Where a game is shown nationally in the United States: the names in the
 * feed's broadcasts whose market is "national", in the feed's order, at
 * most three, joined with commas ("ABC, ESPN"). A team's own local
 * channels are left out. Undefined when the feed names no national one.
 */
function parseBroadcast(competition: Record<string, unknown>): string | undefined {
  const broadcasts = competition["broadcasts"];
  const names: string[] = [];
  for (const raw of Array.isArray(broadcasts) ? broadcasts : []) {
    const entry = asRecord(raw);
    if (entry?.["market"] !== "national" || !Array.isArray(entry["names"])) continue;
    for (const n of entry["names"]) {
      const name = asText(n).replace(/\s+/g, " ").trim().slice(0, 24);
      if (name !== "" && !names.includes(name)) names.push(name);
    }
  }
  if (names.length === 0) return undefined;
  let out = "";
  for (const name of names.slice(0, MAX_NETWORKS)) {
    const next = out === "" ? name : `${out}, ${name}`;
    if (next.length > MAX_BROADCAST) break;
    out = next;
  }
  return out === "" ? undefined : out;
}

/** The most places a college poll has. */
export const MAX_RANK = 25;

/**
 * A college side's national ranking for this game, from the feed's
 * `curatedRank`. The feed gives an unranked side 99 (or 0), so only a
 * whole number from 1 to 25 counts. Other leagues have no ranking.
 */
function parseRank(
  competitor: Record<string, unknown>,
  league: RegistryLeague,
): number | undefined {
  if (!league.leagueId.startsWith("ncaa")) return undefined;
  const rank = asRecord(competitor["curatedRank"])?.["current"];
  return typeof rank === "number" && Number.isInteger(rank) && rank >= 1 && rank <= MAX_RANK
    ? rank
    : undefined;
}

/** Every usable game in a scoreboard payload. One malformed or placeholder
 *  entry is skipped, never the whole response. */
export function parseScheduleEvents(payload: unknown, league: RegistryLeague): ScheduleEvent[] {
  const events = asRecord(payload)?.["events"];
  if (!Array.isArray(events)) return [];
  const out: ScheduleEvent[] = [];
  for (const raw of events) {
    try {
      out.push(parseScheduleEvent(raw, league));
    } catch {
      // Skipped on purpose: see above.
    }
  }
  return out;
}

const PHASE_BY_NUMBER: Partial<Record<number, SeasonPhase>> = {
  1: "preseason",
  2: "regular",
  3: "postseason",
  4: "offseason",
};

/** A calendar section's phase, from its label ("Regular Season"). */
function phaseFromLabel(label: string): SeasonPhase | null {
  if (/off.?season/i.test(label)) return "offseason";
  if (/pre.?season/i.test(label)) return "preseason";
  if (/post.?season|playoff/i.test(label)) return "postseason";
  if (/regular/i.test(label)) return "regular";
  return null;
}

function parseEntry(raw: unknown): CalendarEntry | null {
  const rec = asRecord(raw);
  const startsAt = asTime(rec?.["startDate"]);
  const endsAt = asTime(rec?.["endDate"]);
  const label = asText(rec?.["label"]);
  if (!rec || startsAt === null || endsAt === null || label === "") return null;
  const detail = asText(rec["detail"]);
  const value = asId(rec["value"]);
  return {
    label: label.slice(0, 64),
    ...(detail !== "" ? { detail: detail.slice(0, 64) } : {}),
    ...(value !== "" ? { value } : {}),
    startsAt,
    endsAt,
  };
}

const HOUR_MS = 3_600_000;
/** The feed stamps a day at midnight on the US Pacific clock. */
const FEED_DAY_ZONE = "America/Los_Angeles";
const feedDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: FEED_DAY_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const feedHour = new Intl.DateTimeFormat("en-US", {
  timeZone: FEED_DAY_ZONE,
  hour: "numeric",
  hourCycle: "h23",
});

/** Midnight Pacific on a calendar date, as the feed stamps a day. */
function feedMidnight(year: number, month: number, day: number): number {
  const winter = Date.UTC(year, month, day, 8);
  // In summer the Pacific clock is an hour ahead, so 08:00 UTC is 1 a.m.
  return Number(feedHour.format(winter)) === 0 ? winter : winter - HOUR_MS;
}

/**
 * Every day from `startsAt` to `endsAt` that is not in `without`. Baseball
 * plays nearly every day, so its feed lists the days WITHOUT a game
 * (`calendarIsWhitelist: false`) and the game days are the rest. Bounded
 * to 400 days so a bad range cannot grow without limit.
 */
export function daysExcept(startsAt: number, endsAt: number, without: readonly number[]): number[] {
  const off = new Set(without.map((t) => feedDay.format(t)));
  // The Pacific calendar date the range opens on.
  const [year = 0, month = 1, date = 1] = feedDay.format(startsAt).split("-").map(Number);
  const out: number[] = [];
  for (let i = 0; i < 400; i++) {
    const at = new Date(Date.UTC(year, month - 1, date + i));
    const day = feedMidnight(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate());
    if (day > endsAt) break;
    if (!off.has(feedDay.format(day))) out.push(day);
  }
  return out;
}

/** What says how to read a day calendar: the feed's own flag and range. */
export interface CalendarRange {
  /** `calendarIsWhitelist`: false means the days listed have NO game. */
  isWhitelist?: unknown;
  startsAt?: unknown;
  endsAt?: unknown;
}

/** The feed's `calendar`: a list of day stamps, or typed sections. */
export function parseCalendar(raw: unknown, range: CalendarRange = {}): SeasonCalendar {
  if (!Array.isArray(raw) || raw.length === 0) return { kind: "none" };
  if (typeof raw[0] === "string") {
    const listed = raw.map(asTime).filter((t): t is number => t !== null);
    const from = asTime(range.startsAt);
    const to = asTime(range.endsAt);
    // A list of days without games is only usable with the range it is cut
    // from; without one there is no calendar to offer.
    const days =
      range.isWhitelist === false
        ? from !== null && to !== null
          ? daysExcept(from, to, listed)
          : []
        : listed;
    return days.length > 0 ? { kind: "days", days: days.sort((a, b) => a - b) } : { kind: "none" };
  }
  const sections: CalendarSection[] = [];
  for (const item of raw) {
    const head = parseEntry(item);
    if (!head) continue;
    const entries = asRecord(item)?.["entries"];
    sections.push({
      label: head.label,
      phase: phaseFromLabel(head.label),
      ...(head.value !== undefined ? { value: head.value } : {}),
      startsAt: head.startsAt,
      endsAt: head.endsAt,
      entries: (Array.isArray(entries) ? entries : [])
        .map(parseEntry)
        .filter((e): e is CalendarEntry => e !== null),
    });
  }
  return sections.length > 0 ? { kind: "sections", sections } : { kind: "none" };
}

/** The season block of a scoreboard payload, or null when it has none. */
export function parseSeasonFacts(
  payload: unknown,
  league: RegistryLeague,
  fetchedAt: number,
): SeasonFacts | null {
  const leagues = asRecord(payload)?.["leagues"];
  const head = Array.isArray(leagues) ? asRecord(leagues[0]) : null;
  const season = asRecord(head?.["season"]);
  if (!head || !season) return null;

  const year = asNumber(season["year"]);
  const type = asRecord(season["type"]);
  const typeName = asText(type?.["name"]);
  // US feeds number the phase 1 to 4; soccer feeds give a competition
  // stage id instead, so the stage's name decides.
  let phase: SeasonPhase | null;
  if (league.sportId === "soccer") {
    phase = league.postseasonPattern?.test(typeName) ? "postseason" : "regular";
  } else {
    const n = asNumber(type?.["type"]);
    phase = (n !== undefined ? PHASE_BY_NUMBER[n] : undefined) ?? phaseFromLabel(typeName);
  }
  const label = asText(season["displayName"]) || (year !== undefined ? String(year) : "");
  return {
    seasonLabel: label.slice(0, 64),
    seasonYear: year ?? null,
    startsAt: asTime(season["startDate"]),
    endsAt: asTime(season["endDate"]),
    phase,
    typeName: typeName === "" ? null : typeName.slice(0, 64),
    calendar: parseCalendar(head["calendar"], {
      isWhitelist: head["calendarIsWhitelist"],
      startsAt: head["calendarStartDate"],
      endsAt: head["calendarEndDate"],
    }),
    fetchedAt,
  };
}

/** The scoreboard path for a league and query, parameters in a fixed order
 *  so the same question always has the same cache key. */
export function scoreboardPath(league: RegistryLeague, query: ScheduleQuery): string {
  const params = new URLSearchParams();
  // A league whose feed needs a smaller page says so in its own params.
  const merged: Record<string, string> = { limit: "1000", ...league.params, ...query };
  for (const key of Object.keys(merged).sort()) params.set(key, merged[key] ?? "");
  return `/apis/site/v2/sports/${league.providerKey}/scoreboard?${params.toString()}`;
}

/** What the sync needs from a feed; the tests pass a fake. */
export interface ScheduleFeed {
  read(league: RegistryLeague, query: ScheduleQuery): Promise<ScheduleRead>;
}

const ESPN_HOSTS = ["https://site.api.espn.com", "https://site.web.api.espn.com"] as const;
/** The sync asks each question once per run; this only collapses a retry. */
const SCHEDULE_TTL_MS = 60_000;

export class EspnScheduleFeed implements ScheduleFeed {
  private readonly http: ResilientJson;

  constructor(fetchImpl: typeof fetch = fetch) {
    this.http = new ResilientJson(ESPN_HOSTS, fetchImpl);
  }

  async read(league: RegistryLeague, query: ScheduleQuery): Promise<ScheduleRead> {
    const path = scoreboardPath(league, query);
    const res = await this.http.get<unknown>(path, path, SCHEDULE_TTL_MS);
    return {
      events: parseScheduleEvents(res.value, league),
      facts: parseSeasonFacts(res.value, league, res.fetchedAt),
      delayed: res.delayed,
      fetchedAt: res.fetchedAt,
    };
  }

  breakerState(): Record<string, { failures: number; open: boolean }> {
    return this.http.breakerState();
  }
}
