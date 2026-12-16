/**
 * B3-002 / B3-004 — the ESPN adapter, and the normalization from ESPN's shape
 * to `ProviderEvent`.
 *
 * ESPN retired its public developer API in 2014. `site.api.espn.com` is the
 * undocumented JSON backend behind espn.com: free, keyless, comprehensive, and
 * entirely without guarantees. Everything defensive in this file follows from
 * that — fields are read as `unknown` and validated, never trusted by shape.
 *
 * The one thing this adapter must never do is guess. An unrecognised status
 * maps to `"unknown"` rather than to the nearest plausible value, because
 * `isSettleable` only accepts `"final"` and spec §3.5 requires that missing
 * information block settlement instead of resolving a market on a hunch.
 */

import {
  type LeagueSlug,
  type ProviderEvent,
  type ProviderEventStatus,
  type ProviderSlate,
  type ProviderTeam,
  type SportsDataProvider,
  ProviderShapeError,
  teamKey,
  type SeasonType,
} from "./provider.ts";
import { LIVE_TTL_MS, PREGAME_TTL_MS, ResilientJson } from "./resilience.ts";
import { impliedHomeWinProbabilityBps, rawMoneylines } from "./espn-odds.ts";
import { parseInjuries, parseStandings } from "./espn-reference.ts";
import { type EspnTeamTotals, parseEspnPlays, parseEspnTeamTotals } from "./espn-plays.ts";
import type {
  ProviderFeed,
  ProviderInjuryReport,
  ProviderPlay,
  ProviderTeamStanding,
} from "./provider.ts";
import type { ProviderVenue, VenueEvent } from "./provider-venue.ts";

/** Injuries and standings move on the scale of hours, not seconds. */
const REFERENCE_TTL_MS = 10 * 60_000;

/** ESPN's path segment per league — mirrors `leagues.provider_key` in the DB. */
const LEAGUE_PATH: Record<LeagueSlug, string> = {
  nfl: "football/nfl",
  wnba: "basketball/wnba",
};

/**
 * ESPN's `type.state` is a three-value field: `pre`, `in`, `post`. It alone
 * cannot distinguish a finished game from a cancelled one, so the more specific
 * `type.name` is checked first and `state` is only the fallback.
 */
const STATUS_BY_NAME: Partial<Record<string, ProviderEventStatus>> = {
  STATUS_SCHEDULED: "scheduled",
  STATUS_IN_PROGRESS: "in_progress",
  STATUS_HALFTIME: "in_progress",
  STATUS_END_PERIOD: "in_progress",
  STATUS_FINAL: "final",
  STATUS_FINAL_OVERTIME: "final",
  STATUS_POSTPONED: "postponed",
  STATUS_CANCELED: "cancelled",
  // Play began and stopped, to finish later: not postponed (settlement voids
  // postponed), so it stays in progress and settlement waits for the final.
  STATUS_SUSPENDED: "in_progress",
  STATUS_DELAYED: "scheduled",
};

const STATUS_BY_STATE: Partial<Record<string, ProviderEventStatus>> = {
  pre: "scheduled",
  in: "in_progress",
  post: "final",
};

export function mapStatus(name: unknown, state: unknown): ProviderEventStatus {
  if (typeof name === "string") {
    const byName = STATUS_BY_NAME[name.toUpperCase()];
    if (byName) return byName;
  }
  if (typeof state === "string") {
    const byState = STATUS_BY_STATE[state.toLowerCase()];
    // `post` means "after the scheduled window", which a cancelled game also
    // satisfies. Only trust it when the name gave us nothing at all, and never
    // let it upgrade an unrecognised name to settleable.
    if (byState && !(byState === "final" && typeof name === "string")) return byState;
  }
  return "unknown";
}

/** Ids arrive as strings or numbers; anything else is treated as absent. */
function asId(v: unknown): string {
  if (typeof v === "string") return v;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return "";
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null ? (v as Record<string, unknown>) : null;
}

function asNumber(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function parseTeam(competitor: Record<string, unknown>, league: LeagueSlug): ProviderTeam {
  const team = asRecord(competitor["team"]);
  if (!team) throw new ProviderShapeError("competitor has no team object");

  const abbreviation = typeof team["abbreviation"] === "string" ? team["abbreviation"] : "";
  const providerId = asId(team["id"]);
  if (abbreviation === "" || providerId === "") {
    throw new ProviderShapeError("team missing id or abbreviation");
  }

  const logo = typeof team["logo"] === "string" ? team["logo"] : undefined;
  // ESPN's first records entry is the overall season summary ("31-7").
  let record: string | undefined;
  const records = competitor["records"];
  if (Array.isArray(records)) {
    const overall = asRecord(records[0]);
    const summary = overall?.["summary"];
    if (typeof summary === "string" && /^\d{1,3}-\d{1,3}$/.test(summary)) record = summary;
  }
  return {
    providerId,
    key: teamKey(league, abbreviation),
    name: typeof team["displayName"] === "string" ? team["displayName"] : abbreviation,
    abbreviation,
    ...(logo ? { logo } : {}),
    ...(record ? { record } : {}),
  };
}

/**
 * Home-win probability from ESPN's odds block, in bps.
 *
 * ESPN publishes this inconsistently — sometimes as a percentage, sometimes
 * absent, sometimes only for one side. A value outside a sane range is dropped
 * rather than clamped, because a bad opening probability seeds the pool at the
 * wrong price (B1-009) and 50/50 is a more honest default than a rescued
 * number.
 */
export function parseHomeWinProbabilityBps(
  competition: Record<string, unknown>,
): number | undefined {
  const odds = competition["odds"];
  if (!Array.isArray(odds) || odds.length === 0) return undefined;
  const first = asRecord(odds[0]);
  if (!first) return undefined;

  const prob = asRecord(first["homeTeamOdds"]);
  const pct = asNumber(prob?.["winPercentage"]) ?? asNumber(first["homeWinPercentage"]);
  // No published percentage (the usual case before kickoff): fall back to
  // the posted line — moneyline with the vig removed, else the spread.
  if (pct === undefined) return impliedHomeWinProbabilityBps(competition);
  if (pct <= 0 || pct >= 100) return undefined;
  return Math.round(pct * 100);
}

/** Normalize one ESPN `events[]` entry (B3-004). */
export function parseEvent(raw: unknown, league: LeagueSlug): VenueEvent {
  const event = asRecord(raw);
  if (!event) throw new ProviderShapeError("event is not an object");

  const providerEventId = asId(event["id"]);
  if (providerEventId === "") throw new ProviderShapeError("event has no id");

  const date = typeof event["date"] === "string" ? Date.parse(event["date"]) : Number.NaN;
  if (!Number.isFinite(date)) throw new ProviderShapeError("event has no parseable date");

  const competitions = event["competitions"];
  const competition = Array.isArray(competitions) ? asRecord(competitions[0]) : null;
  if (!competition) throw new ProviderShapeError("event has no competition");

  const competitors = competition["competitors"];
  if (!Array.isArray(competitors) || competitors.length < 2) {
    throw new ProviderShapeError("competition has fewer than two competitors");
  }

  // Home/away come from the explicit flag, never from array order — ordering is
  // not documented, and a silent swap would invert every market's outcome index
  // (see `docs/specs/market-id.md`).
  let homeRaw: Record<string, unknown> | null = null;
  let awayRaw: Record<string, unknown> | null = null;
  for (const c of competitors) {
    const rec = asRecord(c);
    if (!rec) continue;
    if (rec["homeAway"] === "home") homeRaw = rec;
    else if (rec["homeAway"] === "away") awayRaw = rec;
  }
  if (!homeRaw || !awayRaw) throw new ProviderShapeError("could not identify home and away");

  const statusRec = asRecord(competition["status"]) ?? asRecord(event["status"]);
  const typeRec = asRecord(statusRec?.["type"]);
  const status = mapStatus(typeRec?.["name"], typeRec?.["state"]);

  const homeScore = asNumber(homeRaw["score"]);
  const awayScore = asNumber(awayRaw["score"]);
  const probBps = parseHomeWinProbabilityBps(competition);
  const rawOdds = probBps === undefined ? undefined : rawMoneylines(competition);
  const seasonType = mapEspnSeasonType(asRecord(event["season"])?.["type"]);
  const venue = parseVenue(competition);

  return {
    providerEventId,
    league,
    startsAt: Math.floor(date / 1000),
    status,
    home: parseTeam(homeRaw, league),
    away: parseTeam(awayRaw, league),
    ...(homeScore !== undefined ? { homeScore } : {}),
    ...(awayScore !== undefined ? { awayScore } : {}),
    ...(probBps !== undefined ? { homeWinProbabilityBps: probBps } : {}),
    ...(rawOdds ? { rawOdds } : {}),
    ...(seasonType !== null ? { seasonType } : {}),
    ...(venue ? { venue } : {}),
  };
}

/**
 * The venue of a scoreboard competition: its name, ESPN's indoor flag and
 * whether the game is at a neutral site (international and relocated games).
 * @param competition one `competitions[]` entry
 * @returns the venue, or undefined when the feed carried neither a venue nor the flag
 */
export function parseVenue(competition: Record<string, unknown>): ProviderVenue | undefined {
  const v = asRecord(competition["venue"]);
  const neutral = competition["neutralSite"];
  if (!v && typeof neutral !== "boolean") return undefined;
  const name = typeof v?.["fullName"] === "string" ? v["fullName"].trim() : "";
  return {
    name: name === "" ? null : name.slice(0, 120),
    indoor: typeof v?.["indoor"] === "boolean" ? v["indoor"] : null,
    neutralSite: neutral === true,
  };
}

/**
 * ESPN's `season.type` on a scoreboard event: 1 preseason, 2 regular season,
 * 3 postseason (4 is the off-season and never carries a game). Anything else
 * is null — the D-105 season label then defaults to the regular season.
 */
export function mapEspnSeasonType(raw: unknown): SeasonType | null {
  const n = typeof raw === "string" ? Number(raw) : raw;
  if (n === 1) return "preseason";
  if (n === 2) return "regular";
  if (n === 3) return "postseason";
  return null;
}

/**
 * Parse a scoreboard payload, skipping individual malformed events.
 *
 * One unparseable game must not lose the whole slate: ESPN occasionally emits a
 * placeholder entry for an unannounced matchup, and dropping the slate over it
 * would stop every other market being created.
 */
export function parseSlate(payload: unknown, league: LeagueSlug): ProviderEvent[] {
  const root = asRecord(payload);
  const events = root?.["events"];
  if (!Array.isArray(events)) throw new ProviderShapeError("payload has no events array");

  const out: ProviderEvent[] = [];
  for (const raw of events) {
    try {
      out.push(parseEvent(raw, league));
    } catch {
      // Intentionally swallowed — see the note above.
    }
  }
  return out;
}

const ESPN_HOSTS = ["https://site.api.espn.com", "https://site.web.api.espn.com"] as const;

/**
 * `YYYYMMDD-YYYYMMDD` → every day in the window as `YYYYMMDD` (inclusive).
 * A single day (or anything not in range form) comes back as itself. The
 * slate route caps ranges at 31 days before they get here.
 */
export function expandDateRange(dates: string): string[] {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{4})(\d{2})(\d{2})$/.exec(dates);
  if (!m) return [dates];
  const start = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const end = Date.UTC(Number(m[4]), Number(m[5]) - 1, Number(m[6]));
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return [dates];
  const out: string[] = [];
  for (let t = start; t <= end && out.length <= 31; t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10).replaceAll("-", ""));
  }
  return out;
}

export class EspnProvider implements SportsDataProvider {
  readonly name = "espn";
  readonly leagues = ["nfl"] as const;

  private readonly http: ResilientJson;

  constructor(fetchImpl?: typeof fetch) {
    this.http = new ResilientJson(ESPN_HOSTS, fetchImpl);
  }

  breakerState(): Record<string, { failures: number; open: boolean }> {
    return this.http.breakerState();
  }

  async getSlate(league: LeagueSlug, dates?: string): Promise<ProviderSlate> {
    // `dates` is a pre-validated YYYYMMDD-YYYYMMDD range (see the slate
    // route). ESPN's scoreboard does NOT accept the range form for the
    // NFL (HTTP 400, verified 2026-09-30) — only a single day — so a range
    // is served as one request per day and merged. Omitted = the provider
    // default, which is today for daily leagues (WNBA) but the CURRENT
    // SCHEDULE WEEK for the NFL — midweek that is mostly finished games, so
    // surfaces that want a specific window must pass one.
    const days = dates ? expandDateRange(dates) : null;
    if (days && days.length > 1) {
      const slates = await Promise.all(days.map((day) => this.getSlate(league, day)));
      const byId = new Map<string, ProviderEvent>();
      for (const s of slates) for (const e of s.events) byId.set(e.providerEventId, e);
      return {
        provider: this.name,
        league,
        events: [...byId.values()],
        delayed: slates.some((s) => s.delayed),
        // The oldest fetch bounds the freshness of the merged window.
        fetchedAt: Math.min(...slates.map((s) => s.fetchedAt)),
      };
    }
    const suffix = dates ? `?dates=${dates}` : "";
    const path = `/apis/site/v2/sports/${LEAGUE_PATH[league]}/scoreboard${suffix}`;
    const res = await this.http.get<unknown>(
      `espn:slate:${league}:${dates ?? "today"}`,
      path,
      PREGAME_TTL_MS,
    );
    return {
      provider: this.name,
      league,
      events: parseSlate(res.value, league),
      delayed: res.delayed,
      fetchedAt: res.fetchedAt,
    };
  }

  async getEvent(league: LeagueSlug, providerEventId: string): Promise<ProviderEvent | null> {
    // Live games get the short TTL; the summary endpoint is the one that
    // carries in-progress scores.
    const path = `/apis/site/v2/sports/${LEAGUE_PATH[league]}/summary?event=${encodeURIComponent(providerEventId)}`;
    const res = await this.http.get<unknown>(
      `espn:event:${league}:${providerEventId}`,
      path,
      LIVE_TTL_MS,
    );

    const root = asRecord(res.value);
    const header = asRecord(root?.["header"]);
    if (!header) return null;

    // The summary endpoint nests the event under `header`, with the id at the
    // top level of that object rather than alongside `competitions`.
    try {
      return parseEvent({ ...header, id: header["id"] ?? providerEventId }, league);
    } catch {
      return null;
    }
  }

  /**
   * Play-by-play for one game, from the summary endpoint (free, keyless; one
   * call per game). Shares nothing with `getEvent`'s cache entry on purpose:
   * the ingest pass wants the log as of this tick, not a score read's copy.
   */
  async getPlayByPlay(
    league: LeagueSlug,
    providerEventId: string,
  ): Promise<ProviderFeed<ProviderPlay>> {
    const res = await this.http.get<unknown>(
      `espn:pbp:${league}:${providerEventId}`,
      `/apis/site/v2/sports/${LEAGUE_PATH[league]}/summary?event=${encodeURIComponent(providerEventId)}`,
      LIVE_TTL_MS,
    );
    return {
      provider: this.name,
      league,
      items: parseEspnPlays(res.value, league),
      delayed: res.delayed,
      fetchedAt: res.fetchedAt,
    };
  }

  /**
   * Both teams' box-score totals for one game, from the same summary
   * `getPlayByPlay` reads: same cache entry, so a tick that asks for both
   * makes one request. Null before the game has a box score.
   */
  async getTeamTotals(
    league: LeagueSlug,
    providerEventId: string,
  ): Promise<{ totals: EspnTeamTotals | null; delayed: boolean; fetchedAt: number }> {
    const res = await this.http.get<unknown>(
      `espn:pbp:${league}:${providerEventId}`,
      `/apis/site/v2/sports/${LEAGUE_PATH[league]}/summary?event=${encodeURIComponent(providerEventId)}`,
      LIVE_TTL_MS,
    );
    return {
      totals: parseEspnTeamTotals(res.value),
      delayed: res.delayed,
      fetchedAt: res.fetchedAt,
    };
  }

  /** League-wide injury report (free; one call). */
  async getInjuries(league: LeagueSlug): Promise<ProviderFeed<ProviderInjuryReport>> {
    const res = await this.http.get<unknown>(
      `espn:injuries:${league}`,
      `/apis/site/v2/sports/${LEAGUE_PATH[league]}/injuries`,
      REFERENCE_TTL_MS,
    );
    return {
      provider: this.name,
      league,
      items: parseInjuries(res.value, league),
      delayed: res.delayed,
      fetchedAt: res.fetchedAt,
    };
  }

  /** Season standings (free; one call). Note the `/apis/v2` path. */
  async getStandings(league: LeagueSlug): Promise<ProviderFeed<ProviderTeamStanding>> {
    const res = await this.http.get<unknown>(
      `espn:standings:${league}`,
      `/apis/v2/sports/${LEAGUE_PATH[league]}/standings`,
      REFERENCE_TTL_MS,
    );
    return {
      provider: this.name,
      league,
      items: parseStandings(res.value, league),
      delayed: res.delayed,
      fetchedAt: res.fetchedAt,
    };
  }
}
