/**
 * The schedule sync: read each registry league's schedule from the feed
 * and store its games and its season.
 *
 * Two passes, both read-only for money (no signer, no market, no
 * settlement, no price):
 *  - daily: every league. The current window of games, the season's facts
 *    and calendar, and, between seasons, a look ahead for the next opener.
 *  - live: only leagues with a game in its window right now, today's games
 *    only, so scores, finals and postponements stay current.
 *
 * Every upstream read happens here, on the scheduler's clock. No page
 * load or agent question reaches the feed (the Sportradar trial quota
 * outage of 2026-09-26 is why).
 */
import type { ScheduleEvent, ScheduleFeed, ScheduleQuery, ScheduleRead } from "./espn-schedule.ts";
import { LEAGUE_REGISTRY, SCHEDULE_LEAGUES, type RegistryLeague } from "./registry.ts";
import { deriveSeasonState, type SeasonFacts } from "./season-state.ts";

export interface UpsertCounts {
  inserted: number;
  updated: number;
  /** Moves, postponements, cancellations and resumptions logged. */
  changes?: number;
}

export interface NextSeason {
  label: string;
  /** Its first game that is not an exhibition, ms epoch. */
  startsAt: number;
  source: string;
}

export interface GameWindow {
  nextGameAt: number | null;
  liveNow: boolean;
}

/** What the sync needs from the database; the tests pass a fake. */
export interface ScheduleStore {
  upsertGames(league: RegistryLeague, events: readonly ScheduleEvent[]): Promise<UpsertCounts>;
  saveFacts(league: RegistryLeague, facts: SeasonFacts, gamesSynced: boolean): Promise<void>;
  /** Null clears the next season (the league is playing again). */
  saveNextSeason(league: RegistryLeague, next: NextSeason | null): Promise<void>;
  /** League ids with a stored game in its window at `now`. */
  leaguesInPlay(now: number): Promise<string[]>;
  /** P89: a market league's games are written by its own pipeline; the
   *  schedule pass only sets the national networks on games already stored
   *  (nothing else), and returns how many rows changed. */
  fillBroadcasts(league: RegistryLeague, events: readonly ScheduleEvent[]): Promise<number>;
}

const DAY_MS = 86_400_000;
/** How many months ahead the sync looks for the next season's opener. */
export const PROBE_MONTHS = 7;

const EASTERN = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
});

function easternParts(ms: number): { year: number; month: number; day: number; hour: number } {
  const parts = Object.fromEntries(
    EASTERN.formatToParts(new Date(ms)).map((p) => [p.type, p.value]),
  );
  return {
    year: Number(parts["year"]),
    month: Number(parts["month"]),
    day: Number(parts["day"]),
    hour: Number(parts["hour"]),
  };
}

const pad = (n: number): string => String(n).padStart(2, "0");

/** The feed's day for an instant: the US Eastern date, `YYYYMMDD`. */
export function easternDay(ms: number): string {
  const p = easternParts(ms);
  return `${String(p.year)}${pad(p.month)}${pad(p.day)}`;
}

/** The Eastern month `offset` months after the instant's, `YYYYMM`. */
export function easternMonth(ms: number, offset = 0): string {
  const p = easternParts(ms);
  const index = p.year * 12 + (p.month - 1) + offset;
  return `${String(Math.floor(index / 12))}${pad((index % 12) + 1)}`;
}

/** The daily pass's questions for a league, the first of which also
 *  supplies the season's facts. Weekly leagues add theirs once the
 *  calendar is known (`weekQueries`). */
export function dailyQueries(league: RegistryLeague, now: number): ScheduleQuery[] {
  switch (league.fetch) {
    case "month":
      return [{ dates: easternMonth(now) }, { dates: easternMonth(now, 1) }];
    case "day": {
      const out: ScheduleQuery[] = [{ dates: easternDay(now) }];
      for (let d = -1; d <= 7; d++) {
        if (d !== 0) out.push({ dates: easternDay(now + d * DAY_MS) });
      }
      return out;
    }
    case "week":
    case "none":
      return [{}];
  }
}

/** For a weekly league: the week the clock is in (or the next one) and the
 *  week after, as the feed's `seasontype` and `week`. */
export function weekQueries(facts: SeasonFacts, now: number): ScheduleQuery[] {
  if (facts.calendar.kind !== "sections") return [];
  const weeks: { seasontype: string; week: string; endsAt: number }[] = [];
  for (const section of facts.calendar.sections) {
    if (section.value === undefined || section.phase === "offseason") continue;
    for (const entry of section.entries) {
      if (entry.value !== undefined) {
        weeks.push({ seasontype: section.value, week: entry.value, endsAt: entry.endsAt });
      }
    }
  }
  return weeks
    .filter((w) => w.endsAt > now)
    .sort((a, b) => a.endsAt - b.endsAt)
    .slice(0, 2)
    .map((w) => ({ seasontype: w.seasontype, week: w.week }));
}

/** The earliest game that has not finished, and whether one is on. */
function windowOf(events: Iterable<ScheduleEvent>, now: number): GameWindow {
  let nextGameAt: number | null = null;
  let liveNow = false;
  for (const e of events) {
    if (e.status === "in_progress") liveNow = true;
    const at = e.startsAt * 1000;
    if (e.status === "scheduled" && at > now && (nextGameAt === null || at < nextGameAt)) {
      nextGameAt = at;
    }
  }
  return { nextGameAt, liveNow };
}

/** The name of the season a look-ahead found: the feed's season label,
 *  with the stage's own name when it has one ("2027 Sprint Season"). */
export function nextSeasonLabel(facts: SeasonFacts | null): string {
  if (!facts) return "";
  const stage = facts.typeName ?? "";
  if (stage === "" || /regular season|pre.?season/i.test(stage)) return facts.seasonLabel;
  if (facts.seasonYear !== null && stage.includes(String(facts.seasonYear))) return stage;
  return `${facts.seasonLabel} ${stage}`.trim();
}

export interface LeagueSyncResult {
  league: string;
  status: string;
  calls: number;
  failedCalls: number;
  games: number;
  inserted: number;
  updated: number;
  /** Schedule changes logged (moved, postponed, cancelled, back on). */
  changes: number;
  nextSeason: NextSeason | null;
  /** A market league's stored games given their national networks (P89). */
  broadcastsFilled?: number;
}

/** The daily pass for one league. Throws when the feed gives no season at
 *  all: the caller records the failure and the stored row is left as is. */
export async function syncLeagueDaily(
  feed: ScheduleFeed,
  store: ScheduleStore,
  league: RegistryLeague,
  now: number,
): Promise<LeagueSyncResult> {
  const queries = dailyQueries(league, now);
  const first = queries[0] ?? {};
  const head = await feed.read(league, first);
  if (!head.facts || head.delayed) throw new Error("schedule feed gave no current season");
  const facts = head.facts;
  const games = new Map<string, ScheduleEvent>();
  const collect = (events: readonly ScheduleEvent[]): void => {
    for (const e of events) games.set(e.providerEventId, e);
  };
  collect(head.events);
  let calls = 1;
  let failedCalls = 0;
  const asked = new Set<string>([JSON.stringify(first)]);
  const ask = async (query: ScheduleQuery) => {
    const key = JSON.stringify(query);
    if (asked.has(key)) return null;
    asked.add(key);
    calls += 1;
    try {
      const read = await feed.read(league, query);
      if (read.delayed) throw new Error("delayed");
      collect(read.events);
      return read;
    } catch {
      // One window failing loses that window until tomorrow, not the league.
      failedCalls += 1;
      return null;
    }
  };

  const stateNow = () =>
    deriveSeasonState({
      facts,
      now,
      ...windowOf(games.values(), now),
      breakDays: league.breakDays,
    });
  let state = stateNow();
  // In season, or possibly so: read the rest of the window. A league whose
  // first window held no upcoming game (a cup between matchdays) is only
  // between seasons if the rest of the window is empty too.
  if (state.status !== "OFFSEASON") {
    const rest = league.fetch === "week" ? weekQueries(facts, now) : queries.slice(1);
    for (const query of rest) await ask(query);
    state = stateNow();
  }
  const between = state.status === "OFFSEASON" || state.status === "SCHEDULE_PENDING";

  let nextSeason: NextSeason | null = null;
  if (between) {
    // Between seasons: look ahead month by month for the first game that
    // is not an exhibition, and stop at the first month that has one.
    const seen = new Map<string, ScheduleRead>([[JSON.stringify(first), head]]);
    for (let m = 0; m < PROBE_MONTHS && nextSeason === null; m++) {
      const query = { dates: easternMonth(now, m) };
      const key = JSON.stringify(query);
      const read = seen.get(key) ?? (asked.has(key) ? null : await ask(query));
      if (!read) continue;
      let opener: ScheduleEvent | null = null;
      for (const e of read.events) {
        if (e.status !== "scheduled" || e.startsAt * 1000 <= now || e.seasonType === "preseason") {
          continue;
        }
        if (opener === null || e.startsAt < opener.startsAt) opener = e;
      }
      if (opener) {
        nextSeason = {
          label: nextSeasonLabel(read.facts) || facts.seasonLabel,
          startsAt: opener.startsAt * 1000,
          source: "espn",
        };
      }
    }
  }

  const stores = league.fetch !== "none";
  const counts = stores ? await store.upsertGames(league, [...games.values()]) : null;
  // The NFL's games belong to its market pipeline, which stores no TV
  // listing: without one a primetime NFL game could never be featured as
  // one. Only the networks are set, on games already stored.
  const broadcastsFilled =
    !stores && league.marketsEnabled
      ? await store.fillBroadcasts(
          league,
          [...games.values()].filter((g) => g.broadcast !== undefined),
        )
      : undefined;
  await store.saveFacts(league, facts, stores);
  // A look-ahead that found nothing leaves the stored date alone.
  if (!between) await store.saveNextSeason(league, null);
  else if (nextSeason) await store.saveNextSeason(league, nextSeason);

  return {
    league: league.leagueId,
    status: state.status,
    calls,
    failedCalls,
    games: stores ? games.size : 0,
    inserted: counts?.inserted ?? 0,
    updated: counts?.updated ?? 0,
    changes: counts?.changes ?? 0,
    nextSeason,
    ...(broadcastsFilled !== undefined ? { broadcastsFilled } : {}),
  };
}

/** The live pass for one league: today's games (and last night's, before
 *  the Eastern morning, since late games end after midnight). */
export async function syncLeagueLive(
  feed: ScheduleFeed,
  store: ScheduleStore,
  league: RegistryLeague,
  now: number,
): Promise<LeagueSyncResult> {
  const days = [easternDay(now)];
  if (easternParts(now).hour < 5) days.push(easternDay(now - DAY_MS));
  const games = new Map<string, ScheduleEvent>();
  let facts: SeasonFacts | null = null;
  for (const dates of days) {
    const read = await feed.read(league, { dates });
    if (read.delayed) throw new Error("schedule feed is delayed");
    facts ??= read.facts;
    for (const e of read.events) games.set(e.providerEventId, e);
  }
  const counts = await store.upsertGames(league, [...games.values()]);
  if (facts) await store.saveFacts(league, facts, true);
  return {
    league: league.leagueId,
    status: "live",
    calls: days.length,
    failedCalls: 0,
    games: games.size,
    inserted: counts.inserted,
    updated: counts.updated,
    changes: counts.changes ?? 0,
    nextSeason: null,
  };
}

export interface SyncRun {
  mode: "daily" | "live";
  results: LeagueSyncResult[];
  errors: Record<string, string>;
}

/**
 * Run a pass. One league failing never stops the others.
 * @param only limit the pass to one league id (a manual re-run)
 */
export async function runScheduleSync(
  feed: ScheduleFeed,
  store: ScheduleStore,
  mode: "daily" | "live",
  now: number,
  only?: string,
): Promise<SyncRun> {
  let leagues: readonly RegistryLeague[];
  if (mode === "daily") {
    leagues = LEAGUE_REGISTRY;
  } else {
    const inPlay = new Set(await store.leaguesInPlay(now));
    leagues = SCHEDULE_LEAGUES.filter((l) => inPlay.has(l.leagueId));
  }
  if (only !== undefined) leagues = leagues.filter((l) => l.leagueId === only);
  const run: SyncRun = { mode, results: [], errors: {} };
  for (const league of leagues) {
    try {
      run.results.push(
        mode === "daily"
          ? await syncLeagueDaily(feed, store, league, now)
          : await syncLeagueLive(feed, store, league, now),
      );
    } catch (err) {
      run.errors[league.leagueId] = err instanceof Error ? err.message : String(err);
    }
  }
  return run;
}
