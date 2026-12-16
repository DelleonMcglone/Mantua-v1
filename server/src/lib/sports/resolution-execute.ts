/**
 * The on-chain half of one settlement pass, shared by the NFL pass and the
 * schedule-league pass (D-183) so both go through exactly the same steps:
 * drop markets that were never minted, load the store's own view of each
 * game (S-022), open or check the dispute window (D-104), run the executor
 * behind the criteria gate (S-025), and audit every window event and every
 * refusal. Moved out of routes/cron-resolution.ts unchanged.
 */
import { db } from "../../db/client.ts";
import { env } from "../../env.ts";
import { logAudit } from "../audit.ts";
import type { SupportedChainId } from "../chains.ts";
import { filterPlanToExistingMarkets } from "./markets-onchain.ts";
import { inArray } from "drizzle-orm";
import { marketRuleSnapshots } from "../../db/schema/index.ts";
import { gateByRuleSnapshots } from "../settlement-rules/gate.ts";
import type { RuleSnapshot } from "../settlement-rules/rulebook.ts";
import {
  type ExecutionSummary,
  type ResolutionLogWriter,
  type ResolutionPlan,
  type ResolutionSubmitter,
  executeResolution,
} from "./resolution.ts";
import {
  type ConfidenceSyncResult,
  drizzleDisputeWindow,
  loadDisputeWindows,
  loadStoredEvents,
} from "./resolution-store.ts";

export interface ExecutePlanOptions {
  plan: ResolutionPlan;
  submitter: ResolutionSubmitter;
  log: ResolutionLogWriter;
  chainId: SupportedChainId;
  /** The feed the plan was built from; also the store rows' provider. */
  provider: string;
  nowSeconds: number;
  /** This pass's confidence states (S-024). */
  reviews: Pick<ConfidenceSyncResult, "states">;
}

/** Track A3 — the recorded terms of the markets a pass wants to settle. */
async function loadRuleSnapshots(ids: readonly string[]): Promise<Map<string, RuleSnapshot>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({
      marketId: marketRuleSnapshots.marketId,
      ruleSetId: marketRuleSnapshots.ruleSetId,
      ruleVersion: marketRuleSnapshots.ruleVersion,
      ruleHash: marketRuleSnapshots.ruleHash,
    })
    .from(marketRuleSnapshots)
    .where(inArray(marketRuleSnapshots.marketId, [...ids]));
  return new Map(rows.map((r) => [r.marketId.toLowerCase(), r]));
}

export interface RuleGateSummary {
  /** Games held because a market's terms changed since it opened. */
  held: number;
  /** Submissions on markets created before snapshots existed. */
  legacy: number;
}

export async function executePlanOnChain(
  opts: ExecutePlanOptions,
): Promise<{ summary: ExecutionSummary; onChainMarkets: number; ruleGate: RuleGateSummary }> {
  const { chainId, nowSeconds } = opts;
  // Only settle markets that were actually minted — games that
  // finished before creation went live have nothing on-chain.
  const minted = await filterPlanToExistingMarkets(opts.plan, chainId);
  // Track A3 — never settle a market under terms it did not open with.
  const gate = gateByRuleSnapshots(
    minted,
    await loadRuleSnapshots(minted.submissions.map((s) => s.marketId)),
  );
  for (const h of gate.held) {
    await logAudit({
      action: "market_resolution",
      outcome: "rejected_other",
      reason: `rule snapshot: ${h.reason}`,
      params: { marketId: h.marketId, providerEventId: h.providerEventId },
      chainId,
    });
  }
  const live = gate.plan;
  // S-022 — reconciliation precheck inputs: the ingest store's own
  // view of every event this pass wants to settle.
  const liveEventIds = [...new Set(live.submissions.map((s) => s.providerEventId))];
  const stored = await loadStoredEvents(db, opts.provider, liveEventIds);
  // D-104 — the mandatory dispute window between the criteria
  // gate and the on-chain submit. Preloaded from the review rows;
  // the executor opens/checks it per game outcome.
  const windowGate = drizzleDisputeWindow(
    db,
    chainId,
    env.RESOLUTION_DISPUTE_WINDOW_SECONDS,
    await loadDisputeWindows(db, chainId, liveEventIds),
  );
  const summary = await executeResolution(live, opts.submitter, opts.log, opts.provider, {
    nowSeconds,
    confidenceOf: (id) => opts.reviews.states.get(id) ?? null,
    storedEventOf: (id) => stored.get(id) ?? null,
    disputeWindow: windowGate,
    onWindowEvent: async (evt) => {
      if (evt.kind === "awaiting") return; // informational — no ink
      const reasons = {
        opened: `dispute window opened — closes ${evt.closesAt.toISOString()}`,
        held: `operator hold active — not submitting: ${evt.holdNote ?? "(no note)"}`,
        elapsed: "dispute window elapsed and outcome still VERIFIED — submitting",
      } as const;
      await logAudit({
        action: "market_resolution",
        outcome: evt.kind === "held" ? "rejected_other" : "pending",
        reason: reasons[evt.kind],
        params: {
          providerEventId: evt.providerEventId,
          marketId: evt.marketId,
          disputeWindowOpensAt: evt.opensAt.toISOString(),
          disputeWindowClosesAt: evt.closesAt.toISOString(),
          windowSeconds: env.RESOLUTION_DISPUTE_WINDOW_SECONDS,
        },
        chainId,
      });
    },
    onRejected: async (rejection) => {
      await logAudit({
        action: "market_resolution",
        outcome: "rejected_other",
        reason: `criteria gate refused resolve: ${rejection.failed.map((c) => c.name).join(", ")}`,
        params: {
          marketId: rejection.marketId,
          providerEventId: rejection.providerEventId,
          failed: rejection.failed,
        },
        chainId,
      });
    },
  });
  return {
    summary,
    onChainMarkets: live.submissions.length + live.freezes.length,
    ruleGate: {
      held: new Set(gate.held.map((h) => h.providerEventId)).size,
      legacy: gate.legacy,
    },
  };
}
