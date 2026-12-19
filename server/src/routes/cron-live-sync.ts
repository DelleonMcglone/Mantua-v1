import { mayTrainOn, SHADOW_ELO_TRAINING_SOURCES } from "../lib/data-sources/training-gate.ts";
import { logWatchdogAlert, runHaltWatchdog, watchdogAlerts } from "../lib/sports/halt-watchdog.ts";
import { HALT_WATCHDOG_HEARTBEAT, recordHeartbeat } from "../lib/ops/heartbeat.ts";
import { Router, type Request, type Response } from "express";
import { isolate } from "../lib/lifecycle/isolate.ts";
import { db } from "../db/client.ts";
import { logger } from "../lib/logger.ts";
import { recordMarketObservations } from "../lib/sports/market-observations.ts";
import { recordShadowForecastRows } from "../lib/forecast/team-strength/shadow-elo.ts";
import { recordLegacyCheckpoints } from "../lib/forecast/legacy-checkpoint.ts";
import { makeSportsToolsDb } from "../lib/sports/agent-sports-tools.ts";
import { recordPolymarketObservations } from "../lib/venues/polymarket-observations.ts";
import { env } from "../env.ts";
import { activeBreakerState, liveProviderChainFor } from "../lib/sports/active-provider.ts";
import { feedFreshnessSnapshot } from "../lib/sports/ingest.ts";
import { refreshSlateWithFallback } from "../lib/sports/slate-fallback.ts";
import { refreshPlayByPlay, upsertEvents } from "../lib/sports/store.ts";
import { captureClosingLines, closingCandidates } from "../lib/forecast/closing-line.ts";
import { settleDuePaperPositions } from "../lib/paper/paper-store.ts";
import { snapshotMarketPoolPrices } from "../lib/sports/market-metrics.ts";
import { runRegistryKeeper } from "../lib/sports/registry-keeper.ts";
import type { LeagueSlug } from "../lib/sports/provider.ts";
import { ARC_CHAIN_ID } from "../lib/chains.ts";
import { requireCronSecret } from "../middleware/cron-auth.ts";
import { evaluateAlerts } from "../lib/alerts.ts";
import { buildAlertInput, defaultOpsDeps } from "./ops-metrics.ts";
import { platformStatusReader } from "./platform-status.ts";
import { pushDeps } from "../lib/push/push-store.ts";
import { eventStatuses } from "../lib/push/live-alerts-db.ts";
import { runGameEventAlerts, runPositionAlerts } from "../lib/push/live-alerts-run.ts";
import { runProbabilityAlerts } from "../lib/notifications/probability-alerts.ts";
import { parseDates } from "./sports-slate.ts";
import { espnFallback } from "../lib/sports/active-provider.ts";
import { liveTickGate } from "../lib/sports/live-tick-gate.ts";

/** Task 010 — the longest a live tick waits on shadow Elo. */
const SHADOW_TIMEOUT_MS = 15_000;
export const cronLiveSyncRouter = Router();

const LEAGUES: readonly LeagueSlug[] = ["nfl"];

/**
 * GET /api/cron/live-sync — Phase 7 / R-005: the game-time ingest tick.
 *
 * `/api/cron/sports-sync` is the daily housekeeping pass (reclaim, reband,
 * market creation, reference data, settlement) and runs once a day on the
 * Vercel Hobby cron — but the in-play buy halt (P-012, `IN_PLAY_FEED_MAX_AGE_MS`)
 * judges the feed by `events.last_polled_at`, which only that pass stamped.
 * Once a day means every live-game buy was halted outside a few minutes
 * per day. This route is the slice of the sync that keeps `last_polled_at`
 * fresh — slate fetch + upsert, the bounded play-by-play rotation, and the
 * pool-price snapshot — cheap enough to run every five minutes from the
 * GitHub Actions scheduler (`.github/workflows/live-sync.yml`), the same
 * secret-guarded pattern the autonomy loops use.
 *
 * Read-only for money: no signer, no market creation, no settlement, so
 * the kill switch (which exempts read-only crons) leaves it running — a
 * paused platform still shows live scores.
 */
cronLiveSyncRouter.get(
  "/api/cron/live-sync",
  requireCronSecret,
  async (req: Request, res: Response) => {
    // R-012 follow-up — `?dates=YYYYMMDD-YYYYMMDD` re-ingests a PAST window
    // (ESPN honours it) so games whose finals were missed while the feed
    // was dark get their status and scores captured: a status backfill,
    // no settlement (that is cron-resolution's job and needs the signer).
    const dates = parseDates(req.query.dates);
    if (dates !== null && typeof dates === "object") {
      res.status(400).json({ error: dates.error, code: "BAD_DATES" });
      return;
    }
    // Database-quota guard (2026-10-19): outside a game window only the
    // hourly tick goes on to Postgres. The slate read here is ESPN's,
    // keyless and database-free; if it fails the tick runs as before.
    if (dates === null) {
      let gate = { run: true, reason: "gate_unavailable" as string };
      try {
        const slate = await espnFallback().getSlate("nfl");
        gate = liveTickGate(Date.now(), slate.events);
      } catch (err) {
        logger.warn({ err }, "live-sync: gate read failed; running the tick");
      }
      if (!gate.run) {
        res.json({ ok: true, skipped: gate.reason });
        return;
      }
      res.setHeader("x-live-tick", gate.reason);
    }
    const results: Record<string, unknown> = {};
    let failures = 0;
    const nowSeconds = Math.floor(Date.now() / 1000);
    const push = pushDeps(db);
    let feedDelayed = false;

    for (const league of LEAGUES) {
      try {
        // R-012: ESPN on a trial Sportradar key (quota), Sportradar with
        // ESPN behind it on a production key; the adapter that served the
        // slate also serves this tick's play-by-play.
        const {
          served: provider,
          refresh,
          skipped,
        } = await refreshSlateWithFallback(
          liveProviderChainFor(league),
          league,
          nowSeconds,
          undefined,
          dates ?? undefined,
        );
        // Task 071 (MX-004) — statuses before the write, so a kickoff or a
        // final is a transition this tick observed, not a re-read.
        const before = await eventStatuses(
          db,
          refresh.provider,
          refresh.events.map((e) => e.providerEventId),
        ).catch(() => []);
        const persisted: unknown = await upsertEvents(db, refresh.provider, league, refresh.events);
        // Task 081 — every sportsbook quote is an observation with its own
        // timestamp (open / t24 / t1 / tick). Never on delayed data.
        let marketObservations: unknown = null;
        // Task 087 (D-134) — Elo in shadow mode: an append-only ledger row per
        // game at the 24 h and 1 h checkpoints, never on delayed data, only
        // while the flag is set. Reads nothing the legacy path reads.
        let shadowForecasts: unknown = null;
        // Task 103 (D-142) — the legacy estimator's view for exactly the
        // (game, checkpoint) rows the shadow recorder wrote this tick, so
        // the pairing compares equal-information views. Never throws.
        let legacyCheckpoints: unknown = null;
        if (
          !refresh.delayed &&
          env.TEAM_STRENGTH_MODEL_ENABLED === "1" &&
          league === "nfl" &&
          // D-191 E-2: the registry decides whether a model may be fitted on ESPN results.
          mayTrainOn("nfl-shadow-elo", SHADOW_ELO_TRAINING_SOURCES)
        ) {
          const now = new Date();
          // Task 010 — a shadow model can fail or hang; isolate() turns either
          // into a status within SHADOW_TIMEOUT_MS, so the production work
          // below this tick never waits longer or sees the failure.
          const shadowRun = await isolate(
            "shadow-elo",
            () => recordShadowForecastRows(db, refresh.events, now),
            SHADOW_TIMEOUT_MS,
          );
          if (shadowRun.status !== "ok")
            logger.warn(
              { league, status: shadowRun.status, error: shadowRun.error },
              "live-sync: shadow forecasts failed",
            );
          const shadowRows = shadowRun.value ?? { error: shadowRun.error ?? shadowRun.status };
          shadowForecasts = Array.isArray(shadowRows) ? shadowRows.length : shadowRows;
          if (Array.isArray(shadowRows) && shadowRows.length > 0) {
            legacyCheckpoints = await recordLegacyCheckpoints(
              db,
              makeSportsToolsDb(db),
              shadowRows,
              now,
            );
          }
        }
        if (!refresh.delayed) {
          marketObservations = await recordMarketObservations(
            db,
            refresh.events,
            new Date(),
            refresh.provider,
          ).catch((err: unknown) => {
            logger.warn({ league, err }, "live-sync: market observations failed");
            return { error: err instanceof Error ? err.message : String(err) };
          });
        }
        // Task 100 (D-139, D-140) — the Polymarket evaluation ledger: one
        // venue quote per NFL game at the 24 h and 1 h checkpoints, into its
        // own table, only while the flag is set, never on delayed data.
        let venueObservations: unknown = null;
        if (!refresh.delayed && env.POLYMARKET_OBSERVATIONS_ENABLED === "1" && league === "nfl") {
          venueObservations = await recordPolymarketObservations(
            db,
            refresh.events,
            new Date(),
          ).catch((err: unknown) => {
            logger.warn({ league, err }, "live-sync: venue observations failed");
            return { error: err instanceof Error ? err.message : String(err) };
          });
        }
        const gameAlerts = await runGameEventAlerts(db, push, league, before, refresh.events).catch(
          (err: unknown) => {
            logger.warn({ league, err }, "live-sync: game-event push failed");
            return 0;
          },
        );
        let playByPlay: unknown = null;
        try {
          playByPlay = await refreshPlayByPlay(db, provider, league);
        } catch (err) {
          logger.warn({ league, err }, "live-sync: play-by-play pass failed");
          playByPlay = { error: err instanceof Error ? err.message : String(err) };
        }
        feedDelayed = feedDelayed || refresh.delayed;
        // The forecast ledger (task 077): the closing reference at the last
        // pre-kickoff tick, once per market. Never on delayed data.
        let closingLines: unknown = null;
        if (!refresh.delayed) {
          try {
            closingLines = await captureClosingLines(
              db,
              closingCandidates(
                refresh.events.map((e) => ({
                  providerEventId: e.providerEventId,
                  startsAt: e.startsAt,
                  status: e.status,
                  homeWinProbabilityBps: e.homeWinProbabilityBps ?? null,
                })),
                Date.now(),
              ),
            );
          } catch (err) {
            logger.warn({ league, err }, "live-sync: closing-line capture failed");
            closingLines = { error: err instanceof Error ? err.message : String(err) };
          }
        }
        results[league] = {
          closingLines,
          marketObservations,
          shadowForecasts,
          legacyCheckpoints,
          venueObservations,
          provider: refresh.provider,
          skippedProviders: skipped,
          ...(dates ? { backfillWindow: dates } : {}),
          delayed: refresh.delayed,
          events: persisted,
          playByPlay,
          gameAlerts,
        };
      } catch (err) {
        failures += 1;
        logger.error({ league, err }, "live-sync: league failed");
        results[league] = { error: err instanceof Error ? err.message : String(err) };
      }
    }

    // Task 109 (D-145) — paper positions on games this tick saw go final
    // settle from the canonical score. Virtual cash only; never throws.
    const paperSettlement: unknown = await settleDuePaperPositions(db).catch((err: unknown) => {
      logger.warn({ err }, "live-sync: paper settlement failed");
      return { error: err instanceof Error ? err.message : String(err) };
    });

    // K-01 — the registry keeper: every registered pool gets its model
    // probability / confidence / event state kept fresh inside §22's
    // staleness window, and a game observed final is written FINAL here,
    // before the daily resolution sweep freezes it (M-01 ordering).
    const keeper: unknown = await runRegistryKeeper(
      db,
      ARC_CHAIN_ID,
      nowSeconds,
      feedDelayed,
    ).catch((err: unknown) => {
      logger.warn({ err }, "live-sync: registry keeper failed");
      return { error: err instanceof Error ? err.message : String(err) };
    });

    // Review F-8 — the operator pauses every finished game's pool, so a
    // stolen or silent keeper key cannot keep it trading.
    let watchdogAlertCount = 0;
    const haltWatchdog: unknown = await runHaltWatchdog(db, ARC_CHAIN_ID, {
      alert: (a) => {
        watchdogAlertCount += 1;
        logWatchdogAlert(a);
      },
    }).catch((err: unknown) => {
      const error = err instanceof Error ? err.message : String(err);
      logger.error({ err }, "live-sync: halt watchdog failed");
      // A watchdog that cannot run is a page, not just a log line.
      for (const a of watchdogAlerts({ kind: "ran", failures: [{ marketId: "*", error }] })) {
        watchdogAlertCount += 1;
        logWatchdogAlert(a);
      }
      return { error };
    });
    // Only a real run counts (see cron-halt-watchdog.ts).
    const watchdogRan =
      typeof haltWatchdog === "object" && haltWatchdog !== null && !("error" in haltWatchdog);
    await recordHeartbeat(db, HALT_WATCHDOG_HEARTBEAT, watchdogAlertCount === 0 && watchdogRan, {
      via: "live-sync",
      alerts: watchdogAlertCount,
    }).catch((err: unknown) => {
      logger.warn({ err }, "live-sync: halt watchdog heartbeat write failed");
    });

    const priceSnapshot: unknown = await snapshotMarketPoolPrices(db, ARC_CHAIN_ID)
      .then((snap) => snap ?? "disabled (markets not deployed on this chain)")
      .catch((err: unknown) => {
        logger.warn({ err }, "live-sync: pool-price snapshot failed");
        return { error: err instanceof Error ? err.message : String(err) };
      });

    // Task 071 (MX-004) — every held side checked against the pool price
    // just snapshotted; a 10¢ step from entry earns one push.
    const positionAlerts = await runPositionAlerts(db, push).catch((err: unknown) => {
      logger.warn({ err }, "live-sync: position-alert push failed");
      return 0;
    });

    // A held game whose sportsbook line moved five points in 24 hours:
    // one in-app notification a day (owner, 2026-12-14).
    const probabilityAlerts = await runProbabilityAlerts(db).catch((err: unknown) => {
      logger.warn({ err }, "live-sync: probability alerts failed");
      return 0;
    });

    // Phase 7 / R-010 — the paging hook: every tick evaluates the alert
    // policy and logs each firing alert as a structured `alert` event (the
    // line a log drain routes to a pager). warn+ only; info is for the
    // ops read.
    const alerts = await buildAlertInput({ ...defaultOpsDeps(), readStatus: platformStatusReader })
      .then(evaluateAlerts)
      .catch((err: unknown) => {
        logger.warn({ err }, "live-sync: alert evaluation failed");
        return [];
      });
    for (const a of alerts) {
      if (a.severity === "info") continue;
      logger[a.severity === "critical" ? "error" : "warn"](
        {
          event: "alert",
          alertId: a.id,
          severity: a.severity,
          title: a.title,
          detail: a.detail,
          runbook: a.runbook,
        },
        `alert: ${a.title}`,
      );
    }

    res.status(failures === LEAGUES.length ? 502 : 200).json({
      ok: failures < LEAGUES.length,
      breakers: activeBreakerState(),
      feeds: feedFreshnessSnapshot(),
      keeper,
      haltWatchdog,
      paperSettlement,
      priceSnapshot,
      positionAlerts,
      probabilityAlerts,
      alerts,
      leagues: results,
    });
  },
);
