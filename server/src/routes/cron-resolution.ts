import { guardSourceUse } from "../lib/data-sources/use-check.ts";
import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { logAudit } from "../lib/audit.ts";
import { drizzleLeaseStore, RESOLUTION_LEASE, withJobLease } from "../lib/job-lease.ts";
import { logger } from "../lib/logger.ts";
import { providerChainFor, providerFor } from "../lib/sports/active-provider.ts";
import { planResolution } from "../lib/sports/resolution.ts";
import { executePlanOnChain } from "../lib/sports/resolution-execute.ts";
import { checkFeedFreshness } from "../lib/sports/resolution-freshness.ts";
import { liveResolutionSubmitter } from "../lib/sports/markets-onchain.ts";
import { ARC_CHAIN_ID, type SupportedChainId } from "../lib/chains.ts";
import { drizzleResolutionLog, syncConfidenceReviews } from "../lib/sports/resolution-store.ts";
import type { LeagueSlug, ProviderSlate, SportsDataProvider } from "../lib/sports/provider.ts";
import { runComboSettlement } from "../lib/combos/combo-resolution-run.ts";
import { EspnScheduleFeed } from "../lib/schedule/espn-schedule.ts";
import { runScheduleSettlement } from "../lib/schedule/market-run.ts";
import { requireCronSecret } from "../middleware/cron-auth.ts";
import { parseDates } from "./sports-slate.ts";

export const cronResolutionRouter = Router();

/** One feed instance so its cache and breaker survive across invocations. */
const scheduleFeed = new EspnScheduleFeed();

const LEAGUES: readonly LeagueSlug[] = ["nfl"];

/**
 * D-104 — settlement reads the SAME canonical provider routing as every
 * other consumer: `providerFor(league)` (Sportradar where configured and
 * covering the league, ESPN only as the configured fallback). The previous
 * direct `new EspnProvider()` meant finals settled off the prototyping
 * fallback even where the licensed provider was configured — and off a
 * different provider than the ingest store the S-022 reconciliation
 * precheck compares against. Exported so tests can pin the routing.
 */
export function resolutionProviderFor(league: LeagueSlug): SportsDataProvider {
  return providerFor(league);
}

/**
 * Fetch the settlement slate. The optional `?dates=` backfill window is an
 * ESPN-adapter capability (`EspnProvider.getSlate(league, dates?)`) that the
 * `SportsDataProvider` interface does not carry; passing it through the
 * structural call below is a no-op for adapters that ignore it, and we warn
 * loudly rather than pretend a Sportradar-served league was backfilled.
 */
async function resolutionSlateFor(
  league: LeagueSlug,
  dates: string | null,
): Promise<ProviderSlate> {
  // R-012: the primary first, ESPN behind it. A stored event polled under
  // the fallback's id still resolves to the same row (provider_ids), so
  // the S-022 reconciliation precheck keeps its footing.
  let lastErr: unknown = null;
  for (const provider of providerChainFor(league)) {
    // Track D4 — settlement reads finals only from a source the registry allows
    // (enforced only under DATA_USE_ENFORCE; otherwise logged).
    if (!guardSourceUse(provider.name, "ingest_store", "settlement")) {
      lastErr = new Error(`data use refused for ${provider.name}`);
      continue;
    }
    if (dates !== null && provider.name !== "espn") {
      logger.warn(
        { league, provider: provider.name, dates },
        "resolution: ?dates= backfill is only honoured by the espn adapter — sweeping the current slate",
      );
    }
    const getSlate: (league: LeagueSlug, dates?: string) => Promise<ProviderSlate> =
      provider.getSlate.bind(provider);
    try {
      return await getSlate(league, dates ?? undefined);
    } catch (err) {
      lastErr = err;
      logger.warn({ league, provider: provider.name, err }, "resolution: slate provider failed");
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

/**
 * A6 (owner, 2026-12-16): the second source that checks a final before it
 * settles is the other feed in the league's chain — ESPN when Sportradar
 * served the slate. Only the providers AFTER the one that served are tried:
 * a provider that just failed is not asked again, and with ESPN serving
 * (Sportradar down or unset) there is no second source.
 *
 * None on a `?dates=` backfill: only the ESPN adapter honours past dates,
 * so a second source would read the current slate, miss every backfilled
 * game and hold it for good. A backfill stays single-source, as before A6,
 * and says so in its evidence (policy `single-source`).
 */
export function secondaryCandidates(
  chain: readonly SportsDataProvider[],
  primaryProvider: string,
  dates: string | null,
): SportsDataProvider[] {
  if (dates !== null) return [];
  const at = chain.findIndex((p) => p.name === primaryProvider);
  return at < 0 ? [] : chain.slice(at + 1);
}

/**
 * The second source's slate, or null for single-source settlement. A
 * second source that fails is logged loudly. Review F-5 replaces the A6
 * fallback (settle on the primary alone): planResolution holds that pass
 * for any league with two feeds configured. A slate that loads but lacks
 * the game, or is not yet final, also holds that game.
 */
async function secondarySlateFor(
  league: LeagueSlug,
  primaryProvider: string,
  dates: string | null,
): Promise<ProviderSlate | null> {
  for (const provider of secondaryCandidates(providerChainFor(league), primaryProvider, dates)) {
    if (!guardSourceUse(provider.name, "ingest_store", "settlement corroboration")) continue;
    try {
      return await provider.getSlate(league);
    } catch (err) {
      logger.error(
        { league, primary: primaryProvider, secondary: provider.name, err },
        "resolution: second source failed — holding settlement this pass (review F-5)",
      );
    }
  }
  return null;
}

/**
 * GET /api/cron/resolution — B4-003's settlement sweep, hardened by task 040.
 *
 * Reads each covered league's slate, plans freezes / resolves / voids, and —
 * once the Resolver contract is deployed and a signer configured — executes
 * them via `executeResolution` and records each action in the `resolutions`
 * table (B4-006), now with the full S-026 evidence bundle.
 *
 * Task-040 pipeline, in order:
 *  1. S-022 stale-data breaker: a slate that is delayed or older than
 *     MAX_RESOLUTION_FEED_AGE_MS is demoted to `delayed` before planning —
 *     freezes still sweep (finality is monotonic, so a stale `final` cannot
 *     close a market that is still live), settlement holds — with a loud log
 *     + audit row.
 *  2. S-024: each final's assessment advances the persisted confidence state
 *     machine (`resolution_reviews`); timed-out PENDING rows escalate to
 *     MANUAL_REVIEW; DISPUTED/MANUAL_REVIEW never reach the submitter.
 *  3. S-025: every resolve passes `assertResolutionCriteria` inside
 *     `executeResolution` — refusals surface as `rejected` with the failed
 *     criteria, audited as `rejected_other`.
 *  4. D-104 (task 044): a mandatory dispute window
 *     (`RESOLUTION_DISPUTE_WINDOW_SECONDS`) separates the gate passing from
 *     the on-chain submit. The first pass that clears the gate opens the
 *     window (audited, no submit); later passes submit only once it has
 *     elapsed, the outcome is still VERIFIED, and no operator hold (ops
 *     route) is set. A DISPUTED escalation cancels the window. Voids are
 *     window-exempt (B4-005).
 *
 * **Live when `MARKET_SIGNER_PRIVATE_KEY` is configured** (the Resolver
 * deployed 2026-08-17). Without the signer this stays a 503
 * RESOLUTION_DISABLED dry run — cron monitoring sees settlement as down
 * rather than silently succeeding at nothing, and the computed plan rides
 * along so operators can see what *would* have settled.
 *
 * A6 / DM-107: the second source is the other feed in the chain
 * (`secondarySlateFor`). Only agreement resolves. Review F-5: a league with
 * two feeds configured holds every resolve and void on a pass without the
 * second (one feed down, ESPN serving, or a `?dates=` backfill); its reviews
 * stay PENDING_RECONCILIATION until the timeout hands them to a person, who
 * settles through the audited override. A league configured with ESPN alone
 * stays single-source, recorded as such in the evidence.
 */
cronResolutionRouter.get(
  "/api/cron/resolution",
  requireCronSecret,
  // Track A2 — the daily cron and the resolution-backfill workflow both hit
  // this route; the lease keeps two sweeps (or a sweep and an override)
  // from submitting at once. A second caller gets 409 JOB_BUSY.
  withJobLease({ ...RESOLUTION_LEASE, store: () => drizzleLeaseStore(db) }),
  async (req: Request, res: Response) => {
    // Optional ?dates=YYYYMMDD-YYYYMMDD: settle games from a past window
    // that already rotated off the provider's current scoreboard (e.g. the
    // sweep was down over their game day). Same validation as the slate.
    const dates = parseDates(req.query.dates);
    if (dates !== null && typeof dates === "object") {
      res.status(400).json({ error: dates.error, code: "BAD_DATES" });
      return;
    }
    const plans: Record<string, unknown> = {};
    let failures = 0;

    const chains: SupportedChainId[] = [ARC_CHAIN_ID];

    for (const league of LEAGUES) {
      try {
        const slate = await resolutionSlateFor(league, dates);
        const nowMs = Date.now();
        const nowSeconds = Math.floor(nowMs / 1000);

        // S-022 — the stale-data circuit breaker. Not fresh → treat exactly
        // like a delayed slate: the D-103 freeze sweep proceeds (it closes on
        // a `final` or the 12 h backstop, and neither can be wrong on stale
        // data the way a settlement can — finals do not un-happen and the
        // backstop is pure clock), settlement refuses, and the refusal is
        // loud.
        const freshness = checkFeedFreshness(slate, nowMs);
        if (!freshness.fresh) {
          logger.error(
            { league, provider: slate.provider, lagMs: freshness.lagMs, reason: freshness.reason },
            "resolution: stale-data breaker tripped — holding all settlement this pass",
          );
          await logAudit({
            action: "market_resolution",
            outcome: "rejected_other",
            reason: `stale-feed breaker (${league}): ${freshness.reason ?? "not fresh"}`,
            params: { league, provider: slate.provider, lagMs: freshness.lagMs },
          });
        }
        const effectiveSlate = freshness.fresh ? slate : { ...slate, delayed: true };
        const secondary = await secondarySlateFor(league, slate.provider, dates);

        const perChain: Record<string, unknown> = {};
        for (const chainId of chains) {
          const submitter = liveResolutionSubmitter(chainId);
          const log = submitter ? drizzleResolutionLog(db, chainId) : null;
          // Review F-5: a league with two feeds configured never settles on one.
          const plan = planResolution(effectiveSlate, secondary, nowSeconds, chainId, {
            secondaryRequired: providerChainFor(league).length > 1,
          });

          // S-024 — advance the persisted confidence machine on this pass's
          // assessments and sweep the reconciliation timeout. Runs in dry-run
          // mode too: disputes must be recorded even when nothing can sign.
          const reviews = await syncConfidenceReviews(db, plan.assessments, {
            chainId,
            now: new Date(nowMs),
          });

          const planned = {
            delayed: effectiveSlate.delayed,
            // A6: which feed checked the finals this pass (null = single-source).
            secondary: secondary?.provider ?? null,
            feed: { lagMs: freshness.lagMs, fresh: freshness.fresh, reason: freshness.reason },
            freezes: plan.freezes.length,
            resolves: plan.submissions.filter((s) => s.kind === "resolve").length,
            voids: plan.submissions.filter((s) => s.kind === "void").length,
            held: plan.held,
            reviews: {
              changed: reviews.changed,
              escalated: reviews.escalated,
            },
          };
          if (submitter && log) {
            const { summary, onChainMarkets, ruleGate } = await executePlanOnChain({
              plan,
              submitter,
              log,
              chainId,
              provider: slate.provider,
              nowSeconds,
              reviews,
            });
            failures += summary.failures.length;
            perChain[String(chainId)] = {
              ...planned,
              onChainMarkets,
              ruleGate,
              executed: summary,
            };
          } else {
            perChain[String(chainId)] = planned;
          }
        }
        plans[league] = perChain;
      } catch (err) {
        failures += 1;
        logger.error({ league, err }, "resolution: pass failed");
        plans[league] = { error: err instanceof Error ? err.message : String(err) };
      }
    }

    // D-183 — markets on the schedule leagues settle from the stored
    // schedule and a fresh feed read, by each sport's rules, through the
    // same executor and gate. Before the combos, whose legs these can be.
    // Nothing is read from the feed when no such market is unsettled.
    const schedule: Record<string, unknown> = {};
    for (const chainId of chains) {
      try {
        const run = await runScheduleSettlement(db, scheduleFeed, chainId, Date.now());
        failures += run.failures;
        schedule[String(chainId)] = run.leagues;
      } catch (err) {
        failures += 1;
        logger.error({ chainId, err }, "resolution: schedule pass failed");
        schedule[String(chainId)] = { error: err instanceof Error ? err.message : String(err) };
      }
    }
    plans["schedule"] = schedule;

    // Task 072 (CB-007) — combo markets settle from their legs' on-chain
    // outcomes, after the leg pass above; the stamps land even without a
    // signer, the resolver actions report as the dry-run plan.
    const combos: Record<string, unknown> = {};
    for (const chainId of chains) {
      try {
        combos[String(chainId)] = await runComboSettlement(
          db,
          chainId,
          Math.floor(Date.now() / 1000),
          liveResolutionSubmitter(chainId),
        );
      } catch (err) {
        failures += 1;
        logger.error({ chainId, err }, "resolution: combo pass failed");
        combos[String(chainId)] = { error: err instanceof Error ? err.message : String(err) };
      }
    }
    plans["combos"] = combos;

    // Disabled only when NO chain has a settlement submitter: the Circle
    // wallet (D-187) or the raw key. Keyed on the raw key alone, a
    // Circle-signed sweep would report 503 after settling.
    if (!chains.some((c) => liveResolutionSubmitter(c) !== null)) {
      res.status(503).json({
        error: "Resolution submission disabled — no chain has an authorised signer key",
        code: "RESOLUTION_DISABLED",
        dryRun: plans,
      });
      return;
    }
    res.status(failures > 0 ? 207 : 200).json({ ok: failures === 0, leagues: plans });
  },
);
