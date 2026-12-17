/**
 * One settlement pass over a schedule league's games (D-183).
 *
 * Builds the same `ResolutionPlan` the NFL pass builds, so the one
 * executor, criteria gate, dispute window and resolution log take it. Only
 * games that already have unsettled markets are looked at: a league with
 * no market plans nothing.
 *
 * Two reads must agree before a game resolves. The feed is read fresh for
 * this pass, and the stored game (written earlier by the schedule sync)
 * must already be final with the same score and the same ending. A game
 * the store has not caught up on is held for the next pass.
 *
 * PURE. The route (cron-resolution.ts) does the reads and the writes.
 */
import { computeMarketId } from "../market-id.ts";
import { MAX_EVENT_DURATION_SECONDS } from "../sports/provider.ts";
import type { LeagueSlug, ProviderEvent } from "../sports/provider.ts";
import { OUTCOME_NO, OUTCOME_YES } from "../sports/resolution.ts";
import type { MarketSubmission, ResolutionPlan, SettlementContext } from "../sports/resolution.ts";
import type { ScheduleEvent } from "./espn-schedule.ts";
import { isThreeWay } from "./market-plan.ts";
import { decideScheduleSettlement } from "./market-settle.ts";
import type { RegistryLeague } from "./registry.ts";

/** The feed the schedule sync reads. One source, so single-source policy. */
export const SCHEDULE_PROVIDER = "espn";

/** A stored game with unsettled markets, as the pass needs it. */
export interface OpenGame {
  providerEventId: string;
  /** The outcome of each unsettled market: 0 home, 1 away, 2 draw. */
  outcomes: readonly number[];
  status: string;
  homeScore: number | null;
  awayScore: number | null;
  finalDetail: string | null;
}

export interface ScheduleResolutionInput {
  league: Pick<RegistryLeague, "leagueId" | "sportId">;
  /** This pass's fresh read of the feed. */
  events: readonly ScheduleEvent[];
  fetchedAt: number;
  /** The read came from a stale cache: freeze, never settle. */
  delayed: boolean;
  open: readonly OpenGame[];
  nowSeconds: number;
  chainId?: number;
}

const idOf = (providerEventId: string, outcomeIndex: number, chainId?: number) =>
  computeMarketId({
    providerEventId,
    marketType: "moneyline",
    outcomeIndex,
    ...(chainId !== undefined ? { chainId } : {}),
  });

/** The feed's game in the shape the gate and the evidence record read.
 *  `league` is typed for the two original leagues; the id is carried as it
 *  is, and nothing on the settlement path branches on it. */
function asProviderEvent(e: ScheduleEvent, leagueId: string): ProviderEvent {
  return {
    providerEventId: e.providerEventId,
    league: leagueId as LeagueSlug,
    startsAt: e.startsAt,
    status: e.status,
    home: e.home,
    away: e.away,
    ...(e.homeScore !== undefined ? { homeScore: e.homeScore } : {}),
    ...(e.awayScore !== undefined ? { awayScore: e.awayScore } : {}),
  };
}

const sameEnding = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? "").trim() === (b ?? "").trim();

export function planScheduleResolution(input: ScheduleResolutionInput): ResolutionPlan {
  const plan: ResolutionPlan = { freezes: [], submissions: [], held: [], assessments: [] };
  const { league, nowSeconds, chainId } = input;
  const drawOutcome = isThreeWay(league);
  const byId = new Map(input.events.map((e) => [e.providerEventId, e]));
  const slate = { provider: SCHEDULE_PROVIDER, fetchedAt: input.fetchedAt, delayed: input.delayed };

  for (const game of input.open) {
    const fresh = byId.get(game.providerEventId);
    if (!fresh) {
      plan.held.push({
        providerEventId: game.providerEventId,
        reason: "not in this pass's feed read",
      });
      continue;
    }
    const ids = game.outcomes.map((o) => ({
      outcome: o,
      marketId: idOf(game.providerEventId, o, chainId),
    }));

    // D-103, as for the NFL: close on the final or the 12 h backstop, never
    // at the start.
    const kickedOff = fresh.startsAt <= nowSeconds;
    const pastBackstop = fresh.startsAt + MAX_EVENT_DURATION_SECONDS <= nowSeconds;
    if ((kickedOff && fresh.status === "final") || pastBackstop) {
      plan.freezes.push(...ids.map((m) => m.marketId));
    }

    const finalDetail = fresh.finalDetail ?? null;
    const settlement = decideScheduleSettlement(
      {
        providerEventId: fresh.providerEventId,
        status: fresh.status,
        homeScore: fresh.homeScore ?? null,
        awayScore: fresh.awayScore ?? null,
        finalDetail,
      },
      league.sportId,
      input.delayed,
    );
    const event = asProviderEvent(fresh, league.leagueId);
    const context: SettlementContext = {
      event,
      secondaryEvent: null,
      corroboration: null,
      policy: "single-source",
      slate,
      secondarySlate: null,
      rules: { drawOutcome, finalDetail },
    };

    if (settlement.kind === "wait") {
      if (fresh.status === "final" && !input.delayed) {
        plan.assessments.push({
          providerEventId: fresh.providerEventId,
          event,
          settlement,
          corroboration: null,
          policy: "single-source",
        });
      }
      if (fresh.status === "final" || fresh.status === "unknown") {
        plan.held.push({ providerEventId: fresh.providerEventId, reason: settlement.reason });
      }
      continue;
    }

    if (settlement.kind === "void") {
      // Review F-3: the second read — the stored game must already say the
      // same, as for a resolve. One feed read never voids.
      if (game.status !== fresh.status) {
        plan.held.push({
          providerEventId: fresh.providerEventId,
          reason: `void not confirmed: the stored game says ${game.status}`,
        });
        continue;
      }
      plan.submissions.push(
        ...ids.map((m) => ({
          marketId: m.marketId,
          providerEventId: fresh.providerEventId,
          kind: "void" as const,
          context,
        })),
      );
      continue;
    }

    // The second read: the stored game must already say the same thing.
    const storeAgrees =
      game.status === "final" &&
      game.homeScore === fresh.homeScore &&
      game.awayScore === fresh.awayScore &&
      sameEnding(game.finalDetail, finalDetail);
    if (!storeAgrees) {
      plan.held.push({
        providerEventId: fresh.providerEventId,
        reason: "the stored game does not yet match the feed's final",
      });
      continue;
    }

    plan.assessments.push({
      providerEventId: fresh.providerEventId,
      event,
      settlement,
      corroboration: null,
      policy: "single-source",
    });
    plan.submissions.push(
      ...ids.map(
        (m): MarketSubmission => ({
          marketId: m.marketId,
          providerEventId: fresh.providerEventId,
          kind: "resolve",
          outcome: m.outcome === settlement.winningOutcomeIndex ? OUTCOME_YES : OUTCOME_NO,
          marketOutcomeIndex: m.outcome,
          // Review F-4: the dispute window is keyed on the game's winner.
          gameWinner: settlement.winningOutcomeIndex,
          context,
        }),
      ),
    );
  }
  return plan;
}
