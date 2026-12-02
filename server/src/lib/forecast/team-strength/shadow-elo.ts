/**
 * Task 087 (D-134) — Elo in SHADOW mode.
 *
 * Runs beside the legacy model, never instead of it: the live tick records
 * an Elo home-win forecast for each scheduled game at the same checkpoints
 * the market observations use (first inside 24 h, first inside 1 h), as an
 * append-only ledger row under source `shadow_elo`, with the model version,
 * the ratings and finals it used, the feed's line at that moment, and the
 * checkpoint. Nothing reads these rows except the calibration report. The
 * independent probability, trade-fair number, pricing and trading are
 * untouched.
 *
 * Ratings: the committed 2026 seed (`elo-seed-2026.ts`) updated by this
 * season's regular-season finals from the canonical events table, in
 * kickoff order. The planner is pure; the recorder supplies finals, the
 * feed's events and what is already on file.
 */

import { and, eq, gte, isNotNull, sql } from "drizzle-orm";
import type { DB } from "../../../db/client.ts";
import { forecasts, type NewForecastRow } from "../../../db/schema/forecasts.ts";
import { events } from "../../../db/schema/markets.ts";
import type { ProviderEvent } from "../../sports/provider.ts";
import { eloExpectedHome, runElo } from "../elo.ts";
import type { GameRow } from "../reconstruct.ts";
import { ELO_SEED_2026, ELO_SEED_2026_PARAMS, ELO_SEED_2026_VERSION } from "./elo-seed-2026.ts";

export const SHADOW_ELO_VERSION = `elo-shadow-k${String(ELO_SEED_2026_PARAMS.k)}-h${String(ELO_SEED_2026_PARAMS.home)}-c${String(ELO_SEED_2026_PARAMS.carry)}-${ELO_SEED_2026_VERSION}`;
export const SHADOW_SOURCE = "shadow_elo" as const;
/** The regular season starts after this; earlier finals are preseason. */
export const SEASON_START_2026 = Date.parse("2026-09-01T00:00:00Z");
export type Checkpoint = "t24" | "t1";

const canonical = (key: string | null | undefined): string =>
  (key ?? "").replace(/^nfl:/, "").toUpperCase();

export interface ShadowState {
  /** Checkpoints already on file per provider event id. */
  recorded: ReadonlyMap<string, ReadonlySet<Checkpoint>>;
}

export function checkpointFor(hoursToKickoff: number): Checkpoint | null {
  if (hoursToKickoff <= 0) return null;
  if (hoursToKickoff <= 1) return "t1";
  if (hoursToKickoff <= 24) return "t24";
  return null;
}

/** The pure plan: one row per (scheduled game, checkpoint) not yet on file. */
export function planShadowForecasts(
  feedEvents: readonly ProviderEvent[],
  ratings: ReadonlyMap<string, number>,
  finalsUsed: { count: number; latestAt: number | null },
  state: ShadowState,
  now: Date,
): NewForecastRow[] {
  const out: NewForecastRow[] = [];
  for (const e of feedEvents) {
    if (e.status !== "scheduled" || e.league !== "nfl") continue;
    const hours = (e.startsAt * 1000 - now.getTime()) / 3_600_000;
    const checkpoint = checkpointFor(hours);
    if (checkpoint === null) continue;
    if (state.recorded.get(e.providerEventId)?.has(checkpoint)) continue;
    const home = canonical(e.home.key);
    const away = canonical(e.away.key);
    const rh = ratings.get(home);
    const ra = ratings.get(away);
    if (rh === undefined || ra === undefined) continue; // no rating: no invented number
    const p = eloExpectedHome(rh, ra, ELO_SEED_2026_PARAMS.home);
    out.push({
      userId: null,
      sessionId: null,
      marketId: null,
      providerEventId: e.providerEventId,
      league: "nfl",
      eventStartsAt: new Date(e.startsAt * 1000),
      outcomeIndex: 0,
      outcomeLabel: `${e.home.name} win`,
      agentProbabilityBps: Math.round(p * 10_000),
      confidence: null,
      referenceBookBps: e.homeWinProbabilityBps ?? null,
      referencePoolBps: null,
      liquidityUsdc: null,
      source: SHADOW_SOURCE,
      action: "no_trade",
      tradeId: null,
      modelVersion: SHADOW_ELO_VERSION,
      inputsSnapshot: {
        checkpoint,
        hoursToKickoff: Math.round(hours * 100) / 100,
        computedAt: now.toISOString(),
        home,
        away,
        ratingHome: Math.round(rh * 10) / 10,
        ratingAway: Math.round(ra * 10) / 10,
        homePoints: ELO_SEED_2026_PARAMS.home,
        seedVersion: ELO_SEED_2026_VERSION,
        finalsUsed: finalsUsed.count,
        latestFinalAt:
          finalsUsed.latestAt === null ? null : new Date(finalsUsed.latestAt).toISOString(),
        feedLineHomeBps: e.homeWinProbabilityBps ?? null,
        rawOdds: e.rawOdds ?? null,
      },
      afterKickoff: false,
      createdAt: now,
    });
  }
  return out;
}

/** This season's regular-season finals from the canonical table, as game rows. */
export async function seasonFinals(db: DB): Promise<GameRow[]> {
  const rows = await db
    .select({
      id: events.providerEventId,
      startsAt: events.startsAt,
      home: events.homeTeamKey,
      away: events.awayTeamKey,
      homeScore: events.homeScore,
      awayScore: events.awayScore,
      seasonType: events.seasonType,
    })
    .from(events)
    .where(
      and(
        eq(events.status, "final"),
        gte(events.startsAt, new Date(SEASON_START_2026)),
        isNotNull(events.homeScore),
        isNotNull(events.awayScore),
        sql`${events.homeTeamKey} like 'nfl:%'`,
      ),
    );
  return rows
    .filter((r) => r.seasonType !== "preseason")
    .map((r) => ({
      id: r.id,
      startsAt: r.startsAt.getTime(),
      home: canonical(r.home),
      away: canonical(r.away),
      homeScore: r.homeScore as number,
      awayScore: r.awayScore as number,
      final: true,
    }));
}

export async function shadowState(
  db: DB,
  providerEventIds: readonly string[],
): Promise<ShadowState> {
  const recorded = new Map<string, Set<Checkpoint>>();
  if (providerEventIds.length === 0) return { recorded };
  const rows = await db
    .select({ providerEventId: forecasts.providerEventId, snapshot: forecasts.inputsSnapshot })
    .from(forecasts)
    .where(
      and(eq(forecasts.source, SHADOW_SOURCE), eq(forecasts.modelVersion, SHADOW_ELO_VERSION)),
    );
  const wanted = new Set(providerEventIds);
  for (const r of rows) {
    if (!wanted.has(r.providerEventId)) continue;
    const cp = (r.snapshot as { checkpoint?: unknown }).checkpoint;
    if (cp !== "t24" && cp !== "t1") continue;
    const s = recorded.get(r.providerEventId) ?? new Set<Checkpoint>();
    s.add(cp);
    recorded.set(r.providerEventId, s);
  }
  return { recorded };
}

/** Record this tick's shadow forecasts. Returns how many rows were written. */
export async function recordShadowForecasts(
  db: DB,
  feedEvents: readonly ProviderEvent[],
  now: Date = new Date(),
): Promise<number> {
  return (await recordShadowForecastRows(db, feedEvents, now)).length;
}

/**
 * Record this tick's shadow forecasts and return the rows written, so the
 * legacy checkpoint recorder (Task 103) can cover exactly the same
 * (game, checkpoint) pairs.
 */
export async function recordShadowForecastRows(
  db: DB,
  feedEvents: readonly ProviderEvent[],
  now: Date = new Date(),
): Promise<NewForecastRow[]> {
  const candidates = feedEvents.filter(
    (e) =>
      e.status === "scheduled" &&
      checkpointFor((e.startsAt * 1000 - now.getTime()) / 3_600_000) !== null,
  );
  if (candidates.length === 0) return [];
  const finals = (await seasonFinals(db)).filter((g) => g.startsAt < now.getTime());
  const { ratings } = runElo(finals, new Map(Object.entries(ELO_SEED_2026)), {
    ...ELO_SEED_2026_PARAMS,
  });
  // Teams with no final yet keep their seed rating.
  for (const [t, v] of Object.entries(ELO_SEED_2026)) if (!ratings.has(t)) ratings.set(t, v);
  const state = await shadowState(
    db,
    candidates.map((e) => e.providerEventId),
  );
  const rows = planShadowForecasts(
    candidates,
    ratings,
    {
      count: finals.length,
      latestAt: finals.length ? Math.max(...finals.map((g) => g.startsAt)) : null,
    },
    state,
    now,
  );
  if (rows.length === 0) return [];
  await db.insert(forecasts).values(rows);
  return rows;
}
