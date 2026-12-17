/**
 * The schedule sync's database side: games into the canonical `events`
 * table, seasons into `league_seasons`, and the reads the routes serve.
 *
 * Games of a schedule league live in the same table as NFL games, under
 * their own `leagues` row marked `coverage = "schedule"`. That row is what
 * keeps them apart: the market crons never list these leagues, and the
 * agent's tools and the paper quote skip the coverage value.
 *
 * Writes are bulk statements keyed on `(provider, provider_event_id)`, the
 * table's unique key, so a re-run can never duplicate a game, and a row is
 * rewritten only when something about the game changed.
 */
import { recordLineHistory } from "./line-history.ts";
import { guardSourceUse } from "../data-sources/use-check.ts";
import { recordEventRevisions } from "../sports/event-revisions.ts";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DB } from "../../db/client.ts";
import {
  events,
  leagueSeasons,
  leagues,
  scheduleChanges,
  sports,
  teams,
} from "../../db/schema/index.ts";
import type { LeagueSeasonRow } from "../../db/schema/league-seasons.ts";
import { logger } from "../logger.ts";
import type { CanonicalEventRow, CanonicalSlate } from "../sports/store.ts";
import { diffSchedule, type ScheduleChange, type StoredGame } from "./changes.ts";
import type { ScheduleEvent, ScheduleTeam } from "./espn-schedule.ts";
import {
  LEAGUE_REGISTRY,
  SCHEDULE_COVERAGE,
  SCHEDULE_LEAGUES,
  type RegistryLeague,
} from "./registry.ts";
import type { SeasonFacts } from "./season-state.ts";
import type { GameWindow, NextSeason, ScheduleStore, UpsertCounts } from "./sync.ts";

/** The provider a schedule league's games are stored under. */
export const PROVIDER = "espn";
/** Rows per statement: well inside Postgres's parameter limit. */
const CHUNK = 400;
/** A game counts as possibly on from this long before its start... */
const WINDOW_LEAD_MS = 30 * 60_000;
/** ...until this long after it (extra time, rain delays, extra innings). */
const WINDOW_TAIL_MS = 6 * 60 * 60_000;
/** An "in progress" row older than this was missed by the live pass; it
 *  no longer counts as a game being played. */
const LIVE_MAX_AGE_MS = 12 * 60 * 60_000;

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * The league's `leagues` row id, created on first use and marked as
 * schedule-only. A row left over from an earlier catalog (WNBA was seeded
 * as a launch league before the NFL-only decision) is re-marked, so its
 * games stay out of the agent's tools.
 */
export async function ensureScheduleLeague(db: DB, league: RegistryLeague): Promise<string> {
  if (league.fetch === "none") throw new Error(`${league.leagueId} is not a schedule league`);
  const existing = await db.query.leagues.findFirst({ where: eq(leagues.slug, league.leagueId) });
  if (existing) {
    if (existing.coverage !== SCHEDULE_COVERAGE) {
      await db
        .update(leagues)
        .set({ coverage: SCHEDULE_COVERAGE })
        .where(eq(leagues.id, existing.id));
    }
    return existing.id;
  }
  await db
    .insert(sports)
    .values({ slug: league.sportId, name: league.sportName })
    .onConflictDoNothing();
  const sport = await db.query.sports.findFirst({ where: eq(sports.slug, league.sportId) });
  if (!sport) throw new Error(`could not ensure sport row for ${league.sportId}`);
  await db
    .insert(leagues)
    .values({
      sportId: sport.id,
      slug: league.leagueId,
      name: league.displayName,
      coverage: SCHEDULE_COVERAGE,
      providerKey: league.providerKey,
    })
    .onConflictDoNothing();
  const row = await db.query.leagues.findFirst({ where: eq(leagues.slug, league.leagueId) });
  if (!row) throw new Error(`could not ensure league row for ${league.leagueId}`);
  return row.id;
}

/** Upsert the league's teams in bulk; returns key to team id. */
async function upsertScheduleTeams(
  db: DB,
  leagueId: string,
  batch: readonly ScheduleTeam[],
): Promise<Map<string, string>> {
  const byKey = new Map<string, ScheduleTeam>();
  for (const t of batch) byKey.set(t.key, t);
  for (const part of chunks([...byKey.values()], CHUNK)) {
    await db
      .insert(teams)
      .values(
        part.map((t) => ({
          leagueId,
          key: t.key,
          name: t.name.slice(0, 96),
          abbreviation: t.abbreviation.slice(0, 8),
          logoUrl: t.logo?.startsWith("https://") ? t.logo.slice(0, 512) : null,
          provider: PROVIDER,
          providerTeamId: t.providerId,
        })),
      )
      .onConflictDoUpdate({
        target: [teams.leagueId, teams.key],
        set: {
          name: sql`excluded.name`,
          abbreviation: sql`excluded.abbreviation`,
          logoUrl: sql`coalesce(excluded.logo_url, ${teams.logoUrl})`,
          updatedAt: sql`now()`,
        },
        setWhere: sql`(${teams.name}, ${teams.abbreviation}, ${teams.logoUrl}) is distinct from (excluded.name, excluded.abbreviation, coalesce(excluded.logo_url, ${teams.logoUrl}))`,
      });
  }
  const ids = new Map<string, string>();
  for (const part of chunks([...byKey.keys()], CHUNK)) {
    const rows = await db
      .select({ id: teams.id, key: teams.key })
      .from(teams)
      .where(and(eq(teams.leagueId, leagueId), inArray(teams.key, part)));
    for (const r of rows) ids.set(r.key, r.id);
  }
  return ids;
}

/** The batch's games as they stand, keyed by provider event id. */
async function readStoredGames(
  db: DB,
  leagueId: string,
  batch: readonly ScheduleEvent[],
): Promise<Map<string, StoredGame>> {
  const rows = await db
    .select({
      providerEventId: events.providerEventId,
      startsAt: events.startsAt,
      status: events.status,
      homeTeamKey: events.homeTeamKey,
      awayTeamKey: events.awayTeamKey,
      timeTbd: events.timeTbd,
    })
    .from(events)
    .where(
      and(
        eq(events.leagueId, leagueId),
        eq(events.provider, PROVIDER),
        inArray(
          events.providerEventId,
          batch.map((e) => e.providerEventId),
        ),
      ),
    );
  return new Map(
    rows.map((r) => [r.providerEventId, { ...r, startsAt: r.startsAt.getTime() }] as const),
  );
}

/**
 * Append the pass's schedule changes to the log. The log is a record, not
 * a dependency: if writing it fails the games are still stored, and the
 * failure is logged.
 */
async function logScheduleChanges(
  db: DB,
  league: RegistryLeague,
  changes: readonly ScheduleChange[],
): Promise<number> {
  if (changes.length === 0) return 0;
  try {
    await db.insert(scheduleChanges).values(
      changes.map((c) => ({
        leagueSlug: league.leagueId,
        providerEventId: c.providerEventId,
        kind: c.kind,
        oldStartsAt: new Date(c.oldStartsAt),
        newStartsAt: new Date(c.newStartsAt),
        oldStatus: c.oldStatus,
        newStatus: c.newStatus,
      })),
    );
    return changes.length;
  } catch (err) {
    logger.warn({ err, league: league.leagueId }, "schedule: change log write failed");
    return 0;
  }
}

/**
 * Upsert a schedule league's games.
 *
 * A known game's row changes only when its status, start, score, season
 * type or venue changed, which is how a postponed, cancelled or moved game
 * is picked up. Three rules carried from the NFL store: a status the feed
 * did not make clear never overwrites a stored one; a stored score is
 * never blanked; and a row whose home and away sides differ from the
 * feed's is left untouched. The league check means a row of any other
 * league can never be written from here.
 *
 * A move, a postponement, a cancellation and a postponed game coming back
 * are also appended to `schedule_changes` (changes.ts).
 */
export async function upsertScheduleGames(
  db: DB,
  league: RegistryLeague,
  batch: readonly ScheduleEvent[],
): Promise<UpsertCounts> {
  const counts: UpsertCounts = { inserted: 0, updated: 0 };
  if (batch.length === 0) return counts;
  // Track D4 — the registry must allow storing this source (enforced only under DATA_USE_ENFORCE).
  if (!guardSourceUse(PROVIDER, "ingest_store", "schedule ingest")) return counts;
  const leagueId = await ensureScheduleLeague(db, league);
  const teamIds = await upsertScheduleTeams(
    db,
    leagueId,
    batch.flatMap((e) => [e.home, e.away]),
  );
  // Known and unclear statuses go in separate statements: the unclear ones
  // insert as scheduled and never touch a stored status.
  const groups = [
    { rows: batch.filter((e) => e.status !== "unknown"), keepStatus: false },
    { rows: batch.filter((e) => e.status === "unknown"), keepStatus: true },
  ];
  for (const group of groups) {
    for (const part of chunks(group.rows, CHUNK)) {
      const status = group.keepStatus ? sql`${events.status}` : sql`excluded.status`;
      const changes = group.keepStatus
        ? []
        : diffSchedule(await readStoredGames(db, leagueId, part), part);
      const written = await db
        .insert(events)
        .values(
          part.map((e) => ({
            leagueId,
            provider: PROVIDER,
            providerEventId: e.providerEventId,
            providerIds: { [PROVIDER]: e.providerEventId },
            homeTeam: e.home.name.slice(0, 96),
            awayTeam: e.away.name.slice(0, 96),
            homeTeamKey: e.home.key,
            awayTeamKey: e.away.key,
            homeTeamId: teamIds.get(e.home.key) ?? null,
            awayTeamId: teamIds.get(e.away.key) ?? null,
            startsAt: new Date(e.startsAt * 1000),
            status: e.status === "unknown" ? "scheduled" : e.status,
            homeScore: e.homeScore ?? null,
            awayScore: e.awayScore ?? null,
            seasonType: e.seasonType,
            venueName: e.venue?.name ?? null,
            venueIndoor: e.venue?.indoor ?? null,
            neutralSite: e.venue?.neutralSite ?? null,
            venueCity: e.place?.city ?? null,
            venueState: e.place?.state ?? null,
            venueCountry: e.place?.country ?? null,
            timeTbd: e.timeTbd === true,
            eventNote: e.note ?? null,
            broadcast: e.broadcast ?? null,
            liveDetail: e.liveDetail ?? null,
            finalDetail: e.finalDetail ?? null,
            homeShootout: e.homeShootout ?? null,
            awayShootout: e.awayShootout ?? null,
            lineHomeBps: e.line?.homeBps ?? null,
            lineDrawBps: e.line?.drawBps ?? null,
            lineBook: e.line?.book ?? null,
            lineAt: e.line ? new Date() : null,
            homeRank: e.homeRank ?? null,
            awayRank: e.awayRank ?? null,
            lastPolledAt: new Date(),
          })),
        )
        .onConflictDoUpdate({
          target: [events.provider, events.providerEventId],
          set: {
            status,
            startsAt: sql`excluded.starts_at`,
            homeScore: sql`coalesce(excluded.home_score, ${events.homeScore})`,
            awayScore: sql`coalesce(excluded.away_score, ${events.awayScore})`,
            seasonType: sql`coalesce(excluded.season_type, ${events.seasonType})`,
            venueName: sql`coalesce(excluded.venue_name, ${events.venueName})`,
            venueIndoor: sql`coalesce(excluded.venue_indoor, ${events.venueIndoor})`,
            neutralSite: sql`coalesce(excluded.neutral_site, ${events.neutralSite})`,
            venueCity: sql`coalesce(excluded.venue_city, ${events.venueCity})`,
            venueState: sql`coalesce(excluded.venue_state, ${events.venueState})`,
            venueCountry: sql`coalesce(excluded.venue_country, ${events.venueCountry})`,
            timeTbd: sql`excluded.time_tbd`,
            // Kept once known: the feed can drop a note after the game.
            eventNote: sql`coalesce(excluded.event_note, ${events.eventNote})`,
            // Kept once known: the feed drops the networks after the game.
            broadcast: sql`coalesce(excluded.broadcast, ${events.broadcast})`,
            // Not kept: it is only true while the feed says so.
            liveDetail: sql`excluded.live_detail`,
            // Kept once known: how a finished game ended does not change.
            finalDetail: sql`coalesce(excluded.final_detail, ${events.finalDetail})`,
            // Kept once known, like the ending.
            homeShootout: sql`coalesce(excluded.home_shootout, ${events.homeShootout})`,
            awayShootout: sql`coalesce(excluded.away_shootout, ${events.awayShootout})`,
            // The line moves while the game is to be played, and the feed
            // drops it at the start: the last one read is kept. The three
            // fields move together, so a draw never outlives its home price.
            lineHomeBps: sql`coalesce(excluded.line_home_bps, ${events.lineHomeBps})`,
            lineDrawBps: sql`case when excluded.line_home_bps is null then ${events.lineDrawBps} else excluded.line_draw_bps end`,
            lineBook: sql`case when excluded.line_home_bps is null then ${events.lineBook} else excluded.line_book end`,
            lineAt: sql`case when excluded.line_home_bps is null then ${events.lineAt} else excluded.line_at end`,
            homeRank: sql`excluded.home_rank`,
            awayRank: sql`excluded.away_rank`,
            homeTeamId: sql`coalesce(${events.homeTeamId}, excluded.home_team_id)`,
            awayTeamId: sql`coalesce(${events.awayTeamId}, excluded.away_team_id)`,
            lastPolledAt: sql`excluded.last_polled_at`,
            updatedAt: sql`now()`,
          },
          setWhere: sql`${events.leagueId} = excluded.league_id
            and ${events.homeTeamKey} = excluded.home_team_key
            and ${events.awayTeamKey} = excluded.away_team_key
            and (${status}, excluded.starts_at,
                 coalesce(excluded.home_score, ${events.homeScore}),
                 coalesce(excluded.away_score, ${events.awayScore}),
                 coalesce(excluded.season_type, ${events.seasonType}),
                 coalesce(excluded.venue_name, ${events.venueName}),
                 coalesce(excluded.neutral_site, ${events.neutralSite}),
                 excluded.time_tbd, excluded.home_rank, excluded.away_rank,
                 coalesce(excluded.event_note, ${events.eventNote}),
                 coalesce(excluded.broadcast, ${events.broadcast}),
                 excluded.live_detail,
                 coalesce(excluded.final_detail, ${events.finalDetail}),
                 coalesce(excluded.home_shootout, ${events.homeShootout}),
                 coalesce(excluded.away_shootout, ${events.awayShootout}),
                 coalesce(excluded.line_home_bps, ${events.lineHomeBps}),
                 case when excluded.line_home_bps is null then ${events.lineDrawBps} else excluded.line_draw_bps end,
                 coalesce(${events.homeTeamId}, excluded.home_team_id),
                 coalesce(${events.awayTeamId}, excluded.away_team_id))
              is distinct from
                (${events.status}, ${events.startsAt}, ${events.homeScore}, ${events.awayScore},
                 ${events.seasonType}, ${events.venueName}, ${events.neutralSite},
                 ${events.timeTbd}, ${events.homeRank}, ${events.awayRank},
                 ${events.eventNote}, ${events.broadcast}, ${events.liveDetail},
                 ${events.finalDetail}, ${events.homeShootout}, ${events.awayShootout},
                 ${events.lineHomeBps}, ${events.lineDrawBps},
                 ${events.homeTeamId}, ${events.awayTeamId})`,
        })
        .returning({
          inserted: sql<boolean>`(xmax = 0)`,
          id: events.id,
          status: events.status,
          homeScore: events.homeScore,
          awayScore: events.awayScore,
          startsAt: events.startsAt,
        });
      for (const row of written) {
        if (row.inserted) counts.inserted += 1;
        else counts.updated += 1;
      }
      // Track D1 — rows the statement left untouched are not returned, and need no revision.
      await recordEventRevisions(
        db,
        written.map((r) => ({
          eventId: r.id,
          provider: PROVIDER,
          status: r.status,
          homeScore: r.homeScore,
          awayScore: r.awayScore,
          startsAt: r.startsAt,
        })),
      );
      counts.changes = (counts.changes ?? 0) + (await logScheduleChanges(db, league, changes));
    }
  }
  // Audit A-3: the line history. Its failure never fails the sync.
  try {
    await recordLineHistory(
      db,
      PROVIDER,
      league.leagueId,
      batch.flatMap((e) =>
        e.bookLines && e.bookLines.length > 0
          ? [{ providerEventId: e.providerEventId, startsAt: e.startsAt, books: e.bookLines }]
          : [],
      ),
    );
  } catch (err) {
    logger.warn({ err, league: league.leagueId }, "schedule: line history not written");
  }
  return counts;
}

/** Store the season the feed described. The next-season columns are not
 *  touched here. */
export async function saveSeasonFacts(
  db: DB,
  league: RegistryLeague,
  facts: SeasonFacts,
  gamesSynced: boolean,
): Promise<void> {
  const fetchedAt = new Date(facts.fetchedAt);
  const values = {
    season: facts.seasonLabel,
    seasonYear: facts.seasonYear,
    seasonStartsAt: facts.startsAt === null ? null : new Date(facts.startsAt),
    seasonEndsAt: facts.endsAt === null ? null : new Date(facts.endsAt),
    phase: facts.phase,
    phaseName: facts.typeName,
    calendar: facts.calendar,
    factsFetchedAt: fetchedAt,
    ...(gamesSynced ? { gamesSyncedAt: fetchedAt } : {}),
  };
  await db
    .insert(leagueSeasons)
    .values({ leagueSlug: league.leagueId, ...values })
    .onConflictDoUpdate({
      target: leagueSeasons.leagueSlug,
      set: { ...values, updatedAt: sql`now()` },
    });
}

/**
 * Store, or clear, the next season's opening. A date that was confirmed
 * against the league's own announcement keeps its confirmation only while
 * the feed still shows the same day; a date that moved is unconfirmed.
 */
export async function saveNextSeason(
  db: DB,
  league: RegistryLeague,
  next: NextSeason | null,
): Promise<void> {
  if (next === null) {
    await db
      .update(leagueSeasons)
      .set({
        nextSeasonLabel: null,
        nextSeasonStartsAt: null,
        nextDateConfirmed: false,
        nextDateSource: null,
        updatedAt: sql`now()`,
      })
      .where(eq(leagueSeasons.leagueSlug, league.leagueId));
    return;
  }
  const startsAt = new Date(next.startsAt);
  const sameDay = sql`${leagueSeasons.nextSeasonStartsAt} is not null and abs(extract(epoch from (${leagueSeasons.nextSeasonStartsAt} - ${startsAt}))) < 86400`;
  await db
    .update(leagueSeasons)
    .set({
      nextSeasonLabel: next.label.slice(0, 96),
      nextSeasonStartsAt: startsAt,
      nextDateConfirmed: sql`${leagueSeasons.nextDateConfirmed} and ${sameDay}`,
      nextDateSource: sql`case when ${leagueSeasons.nextDateConfirmed} and ${sameDay} then ${leagueSeasons.nextDateSource} else ${next.source} end`,
      updatedAt: sql`now()`,
    })
    .where(eq(leagueSeasons.leagueSlug, league.leagueId));
}

/** Each league's next unfinished game and whether one is being played,
 *  from the stored games, keyed by league id. */
export async function readGameWindows(db: DB, now: number): Promise<Map<string, GameWindow>> {
  const slugs = LEAGUE_REGISTRY.map((l) => l.leagueId);
  const soon = new Date(now - WINDOW_TAIL_MS);
  const liveSince = new Date(now - LIVE_MAX_AGE_MS);
  const rows = await db
    .select({
      slug: leagues.slug,
      next: sql<
        Date | string | null
      >`min(${events.startsAt}) filter (where ${events.status} = 'scheduled' and ${events.startsAt} > ${new Date(now)})`,
      live: sql<boolean>`coalesce(bool_or(${events.status} = 'in_progress' and ${events.startsAt} > ${liveSince}), false)`,
    })
    .from(events)
    .innerJoin(leagues, eq(events.leagueId, leagues.id))
    .where(and(inArray(leagues.slug, slugs), sql`${events.startsAt} > ${soon}`))
    .groupBy(leagues.slug);
  const out = new Map<string, GameWindow>();
  for (const r of rows) {
    const t =
      r.next === null ? null : r.next instanceof Date ? r.next.getTime() : Date.parse(r.next);
    out.set(r.slug, { nextGameAt: t !== null && Number.isFinite(t) ? t : null, liveNow: r.live });
  }
  return out;
}

/** How far back a between-seasons page looks for the season just played. */
const PAST_DAYS_LOOKBACK_MS = 400 * 86_400_000;
/** A gap this long between game days is the gap between two seasons. */
const SEASON_GAP_MS = 60 * 86_400_000;

/**
 * The days of the most recent run of games: walking back from the last
 * day, everything up to the first gap of two months. That is the season
 * just played without the tail of the one before it. Input ascending.
 */
export function lastSeasonDays(days: readonly number[]): number[] {
  let from = days.length - 1;
  while (from > 0 && (days[from] ?? 0) - (days[from - 1] ?? 0) < SEASON_GAP_MS) from -= 1;
  return days.slice(Math.max(from, 0));
}

/**
 * The days on which a league has a finished game stored, from the season
 * just played, each as midnight on the US Pacific clock (how the feed
 * stamps a day), ms epoch, ascending. Read from the games themselves, so
 * it holds whatever calendar the feed is publishing: between seasons the
 * feed moves on to next season's calendar while the page still wants the
 * last one.
 */
export async function readPastGameDays(db: DB, leagueId: string, now: number): Promise<number[]> {
  const day = sql<string>`(extract(epoch from (date_trunc('day', ${events.startsAt} at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles')) * 1000)::bigint`;
  const rows = await db
    .selectDistinct({ day })
    .from(events)
    .innerJoin(leagues, eq(events.leagueId, leagues.id))
    .where(
      and(
        eq(leagues.slug, leagueId),
        eq(events.status, "final"),
        sql`${events.startsAt} < ${new Date(now)}`,
        sql`${events.startsAt} > ${new Date(now - PAST_DAYS_LOOKBACK_MS)}`,
      ),
    );
  const days = rows
    .map((r) => Number(r.day))
    .filter((t) => Number.isFinite(t))
    .sort((a, b) => a - b);
  return lastSeasonDays(days);
}

/** One league's games inside a window, counted by state. */
export interface DayCountRow {
  leagueId: string;
  games: number;
  live: number;
  finals: number;
  /** The earliest start in the window, ms epoch. */
  firstStartsAt: number;
  /** The next start still to come, ms epoch, or null. */
  nextStartsAt: number | null;
}

/**
 * Every schedule league's games in `[fromMs, toMs)`, counted in one
 * statement. Leagues with no game in the window are absent. Games called
 * off (postponed, cancelled) are not counted.
 */
export async function readDayCounts(
  db: DB,
  fromMs: number,
  toMs: number,
  now: number,
): Promise<DayCountRow[]> {
  // Every registry league, the NFL included: the home page's "Today's
  // League Matches" lists all of them.
  const slugs = LEAGUE_REGISTRY.map((l) => l.leagueId);
  const rows = await db
    .select({
      slug: leagues.slug,
      games: sql<number>`count(*)::int`,
      // A game left in progress long after its start is a stuck row, not a live game.
      live: sql<number>`(count(*) filter (where ${events.status} = 'in_progress' and ${events.startsAt} > ${new Date(now - LIVE_MAX_AGE_MS)}))::int`,
      finals: sql<number>`(count(*) filter (where ${events.status} = 'final'))::int`,
      first: sql<Date | string>`min(${events.startsAt})`,
      next: sql<
        Date | string | null
      >`min(${events.startsAt}) filter (where ${events.status} = 'scheduled' and ${events.startsAt} > ${new Date(now)})`,
    })
    .from(events)
    .innerJoin(leagues, eq(events.leagueId, leagues.id))
    .where(
      and(
        inArray(leagues.slug, slugs),
        inArray(events.status, ["scheduled", "in_progress", "final"]),
        sql`${events.startsAt} >= ${new Date(fromMs)}`,
        sql`${events.startsAt} < ${new Date(toMs)}`,
      ),
    )
    .groupBy(leagues.slug);
  const ms = (v: Date | string): number => (v instanceof Date ? v.getTime() : Date.parse(v));
  return rows.map((r) => ({
    leagueId: r.slug,
    games: r.games,
    live: r.live,
    finals: r.finals,
    firstStartsAt: ms(r.first),
    nextStartsAt: r.next === null ? null : ms(r.next),
  }));
}

/** The first and last start among a league's stored games, ms epoch; null
 *  when it has none. Tells a page which dates it can show. */
export async function readStoredRange(
  db: DB,
  leagueId: string,
): Promise<{ from: number; to: number } | null> {
  const rows = await db
    .select({
      from: sql<Date | string | null>`min(${events.startsAt})`,
      to: sql<Date | string | null>`max(${events.startsAt})`,
    })
    .from(events)
    .innerJoin(leagues, eq(events.leagueId, leagues.id))
    .where(eq(leagues.slug, leagueId));
  const ms = (v: Date | string | null | undefined): number =>
    v == null ? Number.NaN : v instanceof Date ? v.getTime() : Date.parse(v);
  const row = rows.at(0);
  const from = ms(row?.from);
  const to = ms(row?.to);
  return Number.isFinite(from) && Number.isFinite(to) ? { from, to } : null;
}

/** Schedule leagues with a game that could be on at `now`: started within
 *  the tail, or starting within the lead, and not yet over. */
export async function readLeaguesInPlay(db: DB, now: number): Promise<string[]> {
  const rows = await db
    .selectDistinct({ slug: leagues.slug })
    .from(events)
    .innerJoin(leagues, eq(events.leagueId, leagues.id))
    .where(
      and(
        inArray(
          leagues.slug,
          SCHEDULE_LEAGUES.map((l) => l.leagueId),
        ),
        inArray(events.status, ["scheduled", "in_progress"]),
        sql`${events.startsAt} > ${new Date(now - WINDOW_TAIL_MS)}`,
        sql`${events.startsAt} < ${new Date(now + WINDOW_LEAD_MS)}`,
      ),
    );
  return rows.map((r) => r.slug);
}

export async function readLeagueSeasons(db: DB): Promise<Map<string, LeagueSeasonRow>> {
  const rows = await db.select().from(leagueSeasons);
  return new Map(rows.map((r) => [r.leagueSlug, r]));
}

/** A stored row as the facts the season state is derived from. */
export function factsFromRow(row: LeagueSeasonRow): SeasonFacts {
  const phase = row.phase;
  return {
    seasonLabel: row.season,
    seasonYear: row.seasonYear,
    startsAt: row.seasonStartsAt?.getTime() ?? null,
    endsAt: row.seasonEndsAt?.getTime() ?? null,
    phase:
      phase === "preseason" ||
      phase === "regular" ||
      phase === "postseason" ||
      phase === "offseason"
        ? phase
        : null,
    typeName: row.phaseName,
    calendar: row.calendar,
    fetchedAt: row.factsFetchedAt.getTime(),
  };
}

/** A slate row plus the teams' abbreviations, which club and college team
 *  keys do not carry (they are keyed by id). */
export interface ScheduleSlateRow extends CanonicalEventRow {
  homeAbbreviation: string | null;
  awayAbbreviation: string | null;
  /** True while the start time is not announced (see `events.timeTbd`). */
  timeTbd?: boolean | null;
  /** College: each side's national ranking for this game, 1 to 25. */
  homeRank?: number | null;
  /** The event the game belongs to ("Rose Bowl Game"); null for most. */
  eventNote?: string | null;
  /** The national networks showing the game ("ABC, ESPN"). */
  broadcast?: string | null;
  awayRank?: number | null;
  /** True when the feed marks the game as played at a neutral site. */
  neutralSite?: boolean | null;
  /** The name of the place the game is played, when the feed gives one. */
  venueName?: string | null;
  /** Where a game being played stands, in the feed's short words. */
  liveDetail?: string | null;
  /** How a finished game ended, when past regular time ("Final/OT"). */
  finalDetail?: string | null;
  /** Each side's penalty shootout score, for a game settled that way. */
  homeShootout?: number | null;
  awayShootout?: number | null;
  /** The sportsbook line, when one was read before the start. */
  lineHomeBps?: number | null;
  lineDrawBps?: number | null;
  lineBook?: string | null;
  lineAt?: Date | null;
}

export interface ScheduleSlateRead extends CanonicalSlate {
  events: ScheduleSlateRow[];
}

/**
 * A schedule league's stored games in a window, in the shape the board's
 * slate read uses. No market is joined: these leagues have none, so every
 * game carries a null opening line. `dataAsOf` is the last time the sync
 * wrote the league's games, not the newest row's own stamp, because an
 * unchanged game is not rewritten.
 */
export async function readScheduleSlate(
  db: DB,
  league: RegistryLeague,
  fromMs: number,
  toMs: number,
): Promise<ScheduleSlateRead> {
  const homeTeams = alias(teams, "home_teams");
  const awayTeams = alias(teams, "away_teams");
  const rows = await db
    .select({
      providerEventId: events.providerEventId,
      startsAt: events.startsAt,
      status: events.status,
      homeTeam: events.homeTeam,
      awayTeam: events.awayTeam,
      homeTeamKey: events.homeTeamKey,
      awayTeamKey: events.awayTeamKey,
      homeScore: events.homeScore,
      awayScore: events.awayScore,
      lastPolledAt: events.lastPolledAt,
      homeLogo: homeTeams.logoUrl,
      awayLogo: awayTeams.logoUrl,
      homeAbbreviation: homeTeams.abbreviation,
      awayAbbreviation: awayTeams.abbreviation,
      timeTbd: events.timeTbd,
      homeRank: events.homeRank,
      eventNote: events.eventNote,
      broadcast: events.broadcast,
      awayRank: events.awayRank,
      neutralSite: events.neutralSite,
      venueName: events.venueName,
      liveDetail: events.liveDetail,
      finalDetail: events.finalDetail,
      homeShootout: events.homeShootout,
      awayShootout: events.awayShootout,
      lineHomeBps: events.lineHomeBps,
      lineDrawBps: events.lineDrawBps,
      lineBook: events.lineBook,
      lineAt: events.lineAt,
    })
    .from(events)
    .innerJoin(leagues, eq(events.leagueId, leagues.id))
    .leftJoin(homeTeams, eq(homeTeams.id, events.homeTeamId))
    .leftJoin(awayTeams, eq(awayTeams.id, events.awayTeamId))
    .where(
      and(
        eq(leagues.slug, league.leagueId),
        sql`${events.startsAt} >= ${new Date(fromMs)} and ${events.startsAt} <= ${new Date(toMs)}`,
      ),
    )
    .orderBy(asc(events.startsAt));
  const season = await db.query.leagueSeasons.findFirst({
    where: eq(leagueSeasons.leagueSlug, league.leagueId),
  });
  return {
    events: rows.map((r) => ({ ...r, homeOpeningProbability: null })),
    dataAsOf: season?.gamesSyncedAt?.getTime() ?? null,
  };
}

/** How far back a logged change is still worth telling a reader about. */
export const CHANGE_NOTE_WINDOW_MS = 30 * 86_400_000;

/** One logged change, as the slate read needs it. */
export interface RecentChange {
  providerEventId: string;
  kind: string;
  oldStartsAt: Date;
  newStartsAt: Date;
  detectedAt: Date;
}

/**
 * A league's logged schedule changes since `sinceMs`, oldest first. The
 * log is a record, not a dependency (see `logScheduleChanges`): if the
 * read fails the slate is served without its notes.
 */
export async function readRecentChanges(
  db: DB,
  league: RegistryLeague,
  sinceMs: number,
): Promise<RecentChange[]> {
  try {
    return await db
      .select({
        providerEventId: scheduleChanges.providerEventId,
        kind: scheduleChanges.kind,
        oldStartsAt: scheduleChanges.oldStartsAt,
        newStartsAt: scheduleChanges.newStartsAt,
        detectedAt: scheduleChanges.detectedAt,
      })
      .from(scheduleChanges)
      .where(
        and(
          eq(scheduleChanges.leagueSlug, league.leagueId),
          sql`${scheduleChanges.detectedAt} >= ${new Date(sinceMs)}`,
        ),
      )
      .orderBy(asc(scheduleChanges.detectedAt), asc(scheduleChanges.id));
  } catch (err) {
    logger.warn({ err, league: league.leagueId }, "schedule: change log read failed");
    return [];
  }
}

/** The production store the sync writes through. */
/**
 * P89: set the national networks on a market league's stored games, and
 * nothing else: no row is created, no other column is touched. A game whose
 * listing is unchanged is not written.
 */
export async function fillMarketLeagueBroadcasts(
  db: DB,
  league: RegistryLeague,
  batch: readonly ScheduleEvent[],
): Promise<number> {
  if (!league.marketsEnabled || batch.length === 0) return 0;
  const row = await db.query.leagues.findFirst({ where: eq(leagues.slug, league.leagueId) });
  if (!row) return 0;
  let changed = 0;
  for (const e of batch) {
    if (e.broadcast === undefined) continue;
    const done = await db
      .update(events)
      .set({ broadcast: e.broadcast })
      .where(
        and(
          eq(events.leagueId, row.id),
          eq(events.providerEventId, e.providerEventId),
          sql`${events.broadcast} is distinct from ${e.broadcast}`,
        ),
      )
      .returning({ id: events.id });
    changed += done.length;
  }
  return changed;
}

export function makeScheduleStore(db: DB): ScheduleStore {
  return {
    upsertGames: (league, batch) => upsertScheduleGames(db, league, batch),
    saveFacts: (league, facts, gamesSynced) => saveSeasonFacts(db, league, facts, gamesSynced),
    saveNextSeason: (league, next) => saveNextSeason(db, league, next),
    leaguesInPlay: (now) => readLeaguesInPlay(db, now),
    fillBroadcasts: (league, batch) => fillMarketLeagueBroadcasts(db, league, batch),
  };
}
