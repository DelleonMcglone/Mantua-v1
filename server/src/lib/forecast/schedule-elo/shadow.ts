/**
 * The schedule leagues' Elo in SHADOW (owner, 2026-12-15; D-163).
 *
 * The schedule sync's live pass calls this. For each game of a schedule
 * league still to be played, at the first pass inside 24 h and the first
 * inside 1 h of its start (the NFL shadow's checkpoints), it records the
 * league model's forecast in the forecast ledger under source
 * `shadow_league`: one row per result (home, away, and the Draw in
 * soccer), with the model version, the ratings and the finals behind
 * them, and the sportsbook line stored at that moment as the reference.
 *
 * `shadow_league` is an evaluation source (shadow-report.ts), so every
 * user-facing reader of the ledger drops these rows (lifecycle/isolation).
 * Nothing on a page, in a chat or in trading reads them. They are scored
 * against finals by the read-only report (report.ts).
 *
 * Off unless the owner's `SCHEDULE_SHADOW_MODELS` switch is "1".
 */
import { and, asc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, ne, or } from "drizzle-orm";
import type { DB } from "../../../db/client.ts";
import { forecasts, type NewForecastRow } from "../../../db/schema/forecasts.ts";
import { events, leagues } from "../../../db/schema/markets.ts";
import { teamGameStats } from "../../../db/schema/historical.ts";
import { SCHEDULE_LEAGUES, type RegistryLeague } from "../../schedule/registry.ts";
import {
  HISTORY_SEASONS,
  MIN_KEY_MATCH,
  historyFinals,
  keyMatch,
  mergeFinals,
  scheduleEloV2Version,
} from "./history.ts";
import { regulationResultUnknown } from "./regulation.ts";
import { SCHEDULE_SHADOW_SOURCE } from "../team-strength/shadow-report.ts";
import { PROVIDER } from "../../schedule/store.ts";
export { SCHEDULE_SHADOW_SOURCE };
import {
  type EloFinal,
  LEAGUE_ELO_PARAMS,
  type LeagueEloParams,
  type LeagueRatings,
  forecastGame,
  rateLeague,
  scheduleEloVersion,
} from "./model.ts";

export type ShadowCheckpoint = "t24" | "t1";

export function shadowCheckpoint(hoursToStart: number): ShadowCheckpoint | null {
  if (hoursToStart <= 0) return null;
  if (hoursToStart <= 1) return "t1";
  if (hoursToStart <= 24) return "t24";
  return null;
}

/** The leagues the shadow models cover: every schedule league but the NFL. */
export function shadowLeagues(): { league: RegistryLeague; params: LeagueEloParams }[] {
  return SCHEDULE_LEAGUES.flatMap((league) =>
    league.leagueId === "nfl" ? [] : [{ league, params: LEAGUE_ELO_PARAMS[league.leagueId] }],
  );
}

export interface ShadowGame {
  providerEventId: string;
  /** Unix seconds. */
  startsAt: number;
  home: string;
  away: string;
  homeName: string;
  awayName: string;
  neutral: boolean;
  lineHomeBps: number | null;
  lineDrawBps: number | null;
}

/** The pure plan: one row per result for each (game, checkpoint) not yet on file. */
export function planLeagueShadow(
  leagueId: string,
  params: LeagueEloParams,
  games: readonly ShadowGame[],
  ratings: LeagueRatings,
  recorded: ReadonlyMap<string, ReadonlySet<ShadowCheckpoint>>,
  now: Date,
  version: string = scheduleEloVersion(leagueId, params),
): NewForecastRow[] {
  const nowSeconds = now.getTime() / 1000;
  const out: NewForecastRow[] = [];
  for (const g of games) {
    const hours = (g.startsAt - nowSeconds) / 3600;
    const checkpoint = shadowCheckpoint(hours);
    if (checkpoint === null || recorded.get(g.providerEventId)?.has(checkpoint)) continue;
    const f = forecastGame(ratings, g.home, g.away, g.neutral, g.startsAt, params);
    if (f === null) continue; // a side the model has too little on: no number
    const line =
      g.lineHomeBps === null
        ? null
        : {
            homeBps: g.lineHomeBps,
            drawBps: g.lineDrawBps,
            awayBps: 10_000 - g.lineHomeBps - (g.lineDrawBps ?? 0),
          };
    const home = ratings.teams.get(g.home);
    const away = ratings.teams.get(g.away);
    const snapshot = {
      checkpoint,
      hoursToStart: Math.round(hours * 100) / 100,
      computedAt: now.toISOString(),
      league: leagueId,
      home: g.home,
      away: g.away,
      neutral: g.neutral,
      ratingHome: Math.round(f.homeRating * 10) / 10,
      ratingAway: Math.round(f.awayRating * 10) / 10,
      gamesHome: home?.games ?? 0,
      gamesAway: away?.games ?? 0,
      finalsUsed: ratings.finals,
      latestFinalAt:
        ratings.latestAt === null ? null : new Date(ratings.latestAt * 1000).toISOString(),
      forecast: { homeBps: f.homeBps, awayBps: f.awayBps, drawBps: f.drawBps ?? null },
      line,
    };
    const sides: { index: 0 | 1 | 2; label: string; bps: number; ref: number | null }[] = [
      { index: 0, label: `${g.homeName} win`, bps: f.homeBps, ref: line?.homeBps ?? null },
      { index: 1, label: `${g.awayName} win`, bps: f.awayBps, ref: line?.awayBps ?? null },
    ];
    if (f.drawBps !== undefined) {
      sides.push({ index: 2, label: "Draw", bps: f.drawBps, ref: line?.drawBps ?? null });
    }
    for (const s of sides) {
      out.push({
        userId: null,
        sessionId: null,
        marketId: null,
        providerEventId: g.providerEventId,
        league: leagueId,
        eventStartsAt: new Date(g.startsAt * 1000),
        outcomeIndex: s.index,
        outcomeLabel: s.label.slice(0, 120),
        agentProbabilityBps: s.bps,
        confidence: null,
        referenceBookBps: s.ref,
        referencePoolBps: null,
        liquidityUsdc: null,
        source: SCHEDULE_SHADOW_SOURCE,
        action: "no_trade",
        tradeId: null,
        modelVersion: version,
        inputsSnapshot: snapshot,
        afterKickoff: false,
        createdAt: now,
      });
    }
  }
  return out;
}

/** A league's games inside the next 24 h. */
async function upcoming(db: DB, leagueId: string, now: Date): Promise<ShadowGame[]> {
  const rows = await db
    .select({
      providerEventId: events.providerEventId,
      startsAt: events.startsAt,
      home: events.homeTeamKey,
      away: events.awayTeamKey,
      homeName: events.homeTeam,
      awayName: events.awayTeam,
      neutral: events.neutralSite,
      timeTbd: events.timeTbd,
      lineHomeBps: events.lineHomeBps,
      lineDrawBps: events.lineDrawBps,
    })
    .from(events)
    .innerJoin(leagues, eq(events.leagueId, leagues.id))
    .where(
      and(
        eq(leagues.slug, leagueId),
        eq(events.provider, PROVIDER),
        eq(events.status, "scheduled"),
        gt(events.startsAt, now),
        lte(events.startsAt, new Date(now.getTime() + 24 * 3_600_000)),
      ),
    );
  return rows.flatMap((r) =>
    // A start time not yet announced is a placeholder: no checkpoint to keep.
    r.home && r.away && r.timeTbd !== true
      ? [
          {
            providerEventId: r.providerEventId,
            startsAt: Math.floor(r.startsAt.getTime() / 1000),
            home: r.home,
            away: r.away,
            homeName: r.homeName,
            awayName: r.awayName,
            neutral: r.neutral === true,
            lineHomeBps: r.lineHomeBps ?? null,
            lineDrawBps: r.lineDrawBps ?? null,
          },
        ]
      : [],
  );
}

/** Every stored final of a league before `now`, for the ratings. */
export async function leagueFinals(db: DB, leagueId: string, now: Date): Promise<EloFinal[]> {
  const rows = await db
    .select({
      startsAt: events.startsAt,
      home: events.homeTeamKey,
      away: events.awayTeamKey,
      homeScore: events.homeScore,
      awayScore: events.awayScore,
      neutral: events.neutralSite,
    })
    .from(events)
    .innerJoin(leagues, eq(events.leagueId, leagues.id))
    .where(
      and(
        eq(leagues.slug, leagueId),
        eq(events.provider, PROVIDER),
        eq(events.status, "final"),
        lte(events.startsAt, now),
        isNotNull(events.homeScore),
        isNotNull(events.awayScore),
        isNotNull(events.homeTeamKey),
        isNotNull(events.awayTeamKey),
        or(isNull(events.seasonType), ne(events.seasonType, "preseason")),
      ),
    )
    .orderBy(asc(events.startsAt));
  return rows.map((r) => ({
    startsAt: Math.floor(r.startsAt.getTime() / 1000),
    home: r.home as string,
    away: r.away as string,
    homeScore: r.homeScore as number,
    awayScore: r.awayScore as number,
    neutral: r.neutral === true,
  }));
}

/**
 * v2's inputs (audit A-2, A-4): the schedule's own finals with their game
 * ids, minus soccer games decided after 90 minutes, seeded with the stored
 * team history of the last HISTORY_SEASONS years that was available before
 * `now`. Null when the history's team keys do not match the schedule's.
 */
export async function leagueFinalsV2(
  db: DB,
  league: RegistryLeague,
  now: Date,
): Promise<{ finals: EloFinal[]; keyMatch: number } | null> {
  const leagueId = league.leagueId;
  const own = await db
    .select({
      gameId: events.providerEventId,
      startsAt: events.startsAt,
      home: events.homeTeamKey,
      away: events.awayTeamKey,
      homeScore: events.homeScore,
      awayScore: events.awayScore,
      neutral: events.neutralSite,
      finalDetail: events.finalDetail,
    })
    .from(events)
    .innerJoin(leagues, eq(events.leagueId, leagues.id))
    .where(
      and(
        eq(leagues.slug, leagueId),
        eq(events.provider, PROVIDER),
        eq(events.status, "final"),
        lte(events.startsAt, now),
        isNotNull(events.homeScore),
        isNotNull(events.awayScore),
        isNotNull(events.homeTeamKey),
        isNotNull(events.awayTeamKey),
        or(isNull(events.seasonType), ne(events.seasonType, "preseason")),
      ),
    )
    .orderBy(asc(events.startsAt));
  const schedule = own
    .filter((r) => !regulationResultUnknown(leagueId, r.finalDetail))
    .map((r) => ({
      gameId: r.gameId,
      startsAt: Math.floor(r.startsAt.getTime() / 1000),
      home: r.home as string,
      away: r.away as string,
      homeScore: r.homeScore as number,
      awayScore: r.awayScore as number,
      neutral: r.neutral === true,
    }));
  const from = new Date(now.getTime() - HISTORY_SEASONS * 365 * 86_400_000);
  const hist = await db
    .select({
      providerGameId: teamGameStats.providerGameId,
      providerTeamId: teamGameStats.providerTeamId,
      providerOpponentId: teamGameStats.providerOpponentId,
      teamAbbreviation: teamGameStats.teamAbbreviation,
      isHome: teamGameStats.isHome,
      teamScore: teamGameStats.teamScore,
      opponentScore: teamGameStats.opponentScore,
      startsAt: teamGameStats.gameStartsAt,
      seasonType: teamGameStats.seasonType,
    })
    .from(teamGameStats)
    .where(
      and(
        eq(teamGameStats.leagueSlug, leagueId),
        gte(teamGameStats.gameStartsAt, from),
        lt(teamGameStats.gameStartsAt, now),
        lte(teamGameStats.availableAt, now),
      ),
    );
  const history = historyFinals(
    leagueId,
    league.teamKeyBy,
    hist.map((r) => ({ ...r, startsAt: Math.floor(r.startsAt.getTime() / 1000) })),
  );
  // The teams the schedule has seen in its own finals must be in the history.
  const teams = new Set(schedule.flatMap((g) => [g.home, g.away]));
  const match = keyMatch(teams, history);
  if (match < MIN_KEY_MATCH) return null;
  return { finals: mergeFinals(history, schedule), keyMatch: match };
}

async function recordedCheckpoints(
  db: DB,
  version: string,
  ids: readonly string[],
): Promise<Map<string, Set<ShadowCheckpoint>>> {
  const out = new Map<string, Set<ShadowCheckpoint>>();
  if (ids.length === 0) return out;
  const rows = await db
    .select({ providerEventId: forecasts.providerEventId, snapshot: forecasts.inputsSnapshot })
    .from(forecasts)
    .where(
      and(
        eq(forecasts.source, SCHEDULE_SHADOW_SOURCE),
        eq(forecasts.modelVersion, version),
        inArray(forecasts.providerEventId, [...ids]),
      ),
    );
  for (const r of rows) {
    const cp = (r.snapshot as { checkpoint?: unknown }).checkpoint;
    if (cp !== "t24" && cp !== "t1") continue;
    const s = out.get(r.providerEventId) ?? new Set<ShadowCheckpoint>();
    s.add(cp);
    out.set(r.providerEventId, s);
  }
  return out;
}

export interface ShadowPass {
  /** Rows written, per league that wrote any. */
  written: Record<string, number>;
  /** Leagues that failed, with the message. One league never stops the others. */
  errors: Record<string, string>;
}

/**
 * One pass over every league. A league with no game reaching a checkpoint
 * costs one small query; only then are its finals read and rated.
 */
export async function recordScheduleShadow(
  db: DB,
  now: Date = new Date(),
  only?: string,
): Promise<ShadowPass> {
  const pass: ShadowPass = { written: {}, errors: {} };
  for (const { league, params } of shadowLeagues()) {
    if (only !== undefined && league.leagueId !== only) continue;
    try {
      const version = scheduleEloVersion(league.leagueId, params);
      const games = await upcoming(db, league.leagueId, now);
      if (games.length === 0) continue;
      const recorded = await recordedCheckpoints(
        db,
        version,
        games.map((g) => g.providerEventId),
      );
      const due = games.filter((g) => {
        const cp = shadowCheckpoint((g.startsAt - now.getTime() / 1000) / 3600);
        return cp !== null && !recorded.get(g.providerEventId)?.has(cp);
      });
      if (due.length === 0) continue;
      const ratings = rateLeague(await leagueFinals(db, league.leagueId, now), params);
      const rows = planLeagueShadow(league.leagueId, params, due, ratings, recorded, now);
      if (rows.length === 0) continue;
      await db.insert(forecasts).values(rows);
      pass.written[league.leagueId] = rows.length;
    } catch (err) {
      pass.errors[league.leagueId] = err instanceof Error ? err.message : String(err);
    }
    // v2 (audit A-2) runs on its own: its failure never touches v1's rows.
    try {
      const written = await recordLeagueV2(db, league, params, now);
      if (written > 0) pass.written[`${league.leagueId}:v2`] = written;
    } catch (err) {
      pass.errors[`${league.leagueId}:v2`] = err instanceof Error ? err.message : String(err);
    }
  }
  return pass;
}

/** One league's v2 checkpoints; the number of rows written. */
async function recordLeagueV2(
  db: DB,
  league: RegistryLeague,
  params: LeagueEloParams,
  now: Date,
): Promise<number> {
  const version = scheduleEloV2Version(league.leagueId, params);
  const games = await upcoming(db, league.leagueId, now);
  if (games.length === 0) return 0;
  const recorded = await recordedCheckpoints(
    db,
    version,
    games.map((g) => g.providerEventId),
  );
  const due = games.filter((g) => {
    const cp = shadowCheckpoint((g.startsAt - now.getTime() / 1000) / 3600);
    return cp !== null && !recorded.get(g.providerEventId)?.has(cp);
  });
  if (due.length === 0) return 0;
  const inputs = await leagueFinalsV2(db, league, now);
  if (inputs === null) return 0; // history keys do not match: no v2 number
  const ratings = rateLeague(inputs.finals, params);
  const rows = planLeagueShadow(league.leagueId, params, due, ratings, recorded, now, version);
  if (rows.length === 0) return 0;
  await db.insert(forecasts).values(rows);
  return rows.length;
}
