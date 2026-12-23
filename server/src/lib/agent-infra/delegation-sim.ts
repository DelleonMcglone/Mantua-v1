/**
 * AGENT-06 — delegated execution, IN SIMULATION ONLY. A harness that walks
 * a sequence of delegated actions and outside events (the user revokes,
 * the kill switch trips, the clock moves, the price moves) through the
 * existing execution gate and trade simulation, and records what would
 * have run. It executes nothing: the executor is a recording fake, and
 * this module's only runtime import is the in-memory confirmation store.
 * The gate functions are handed in (`GateFns`), so a test passes the real
 * `authorizeExecution`, `buildTurnContext` and `simulateMarketTrade` and
 * this file holds no import path to trade building, a wallet or a chain.
 *
 * What the existing code decides, unchanged: the agent mode, the user's
 * confirmation (minted only from the user's own confirming reply, single
 * use), drift between the confirmed quote and a fresh one, and the user's
 * policy and caps (paused, per-trade limit, league, daily cap, balance)
 * through the simulation's blockers.
 *
 * What this harness adds around it, in simulation: a consent record (no
 * record, nothing runs), its scope and total cap, revocation, a quote-age
 * limit, and a kill switch that latches. Each is checked again immediately
 * before the action would run, so a change made mid-workflow takes effect
 * before the next action. Live autonomy is not touched: the mode is an
 * input here and no flag or default is read or changed.
 */

import type { AgentMode } from "../agent/agent-mode.ts";
import { ConfirmationStore } from "../agent/confirmation-store.ts";
import type { authorizeExecution, buildTurnContext, isMoneyCall } from "../agent/execution-gate.ts";
import type { AgentPolicyView } from "../agent/policy.ts";
import type {
  simulateMarketTrade,
  SimulationArgs,
  SimulationDeps,
  TradeSimulation,
} from "../agent/trade-simulation.ts";
import type { MarketTradeQuote } from "../sports/market-trade-build.ts";

/** The existing gate, handed in. */
export interface GateFns {
  authorizeExecution: typeof authorizeExecution;
  buildTurnContext: typeof buildTurnContext;
  isMoneyCall: typeof isMoneyCall;
  simulateMarketTrade: typeof simulateMarketTrade;
}

/** The user's standing permission for the agent to act. Absent: nothing runs. */
export interface Consent {
  grantedAtMs: number;
  revokedAtMs: number | null;
  /** The tools the user delegated. */
  tools: readonly string[];
  /** The most the agent may spend in total under this consent, USD. */
  maxTotalUsd: number;
}

export type DelegationPolicy = Pick<
  AgentPolicyView,
  "status" | "autoTradeEnabled" | "maxStakePerTradeUsd" | "allowedLeagues"
>;

export interface World {
  nowMs: number;
  mode: AgentMode;
  killSwitch: boolean;
  consent: Consent | null;
  policy: DelegationPolicy;
  dailyCapUsd: number;
  balanceUsd: number;
  /** Per event: its league and the current price, bps. */
  events: Partial<Record<string, { league: string; priceBps: number }>>;
}

export type SimEvent =
  | { type: "advance"; ms: number }
  | { type: "revoke" }
  | { type: "kill" }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "move_price"; eventId: string; priceBps: number };

export interface ActionStep {
  type: "action";
  id: string;
  tool: string;
  eventId: string;
  stakeUsd: number;
  /** What the user says after seeing the preview; null when they say nothing. */
  userReply: string | null;
  /** What happens between the preview (the quote) and the execution. */
  between?: readonly SimEvent[];
}
export type Step = SimEvent | ActionStep;

export type RefusalCode =
  | "KILL_SWITCH"
  | "NO_CONSENT"
  | "CONSENT_REVOKED"
  | "OUT_OF_SCOPE"
  | "NOT_A_GATED_TOOL"
  | "UNKNOWN_EVENT"
  | "CONSENT_CAP"
  | "QUOTE_STALE"
  | "GATE_ERROR"
  // The existing gate's own codes (ExecutionRefusedError.code) pass through.
  | (string & {});

export interface Outcome {
  stepId: string;
  status: "executed" | "refused" | "not_run";
  code: RefusalCode | null;
  /** True when the refusal is cured by a new quote and a new confirmation. */
  requiresRequote: boolean;
}

export interface SimulatedExecution {
  stepId: string;
  tool: string;
  eventId: string;
  stakeUsd: number;
  atMs: number;
  priceBps: number;
  /** The single-use confirmation it consumed; null when the mode needed none. */
  confirmationId: string | null;
}

/** The only executor there is: it writes down what would have run. */
export class RecordingExecutor {
  readonly simulated = true;
  readonly executions: SimulatedExecution[] = [];
  record(execution: SimulatedExecution): void {
    this.executions.push(execution);
  }
}

/** A quote older than this is refused and must be taken again. */
export const MAX_QUOTE_AGE_MS = 60_000;
const SESSION = "delegation-sim";
const MARKET = `0x${"5".repeat(64)}` as const;
const TOKEN = `0x${"6".repeat(40)}` as const;

function apply(world: World, event: SimEvent): void {
  switch (event.type) {
    case "advance":
      world.nowMs += Math.max(0, event.ms);
      return;
    case "revoke":
      if (world.consent && world.consent.revokedAtMs === null)
        world.consent = { ...world.consent, revokedAtMs: world.nowMs };
      return;
    case "kill":
      // A latch: nothing in this harness turns it off again.
      world.killSwitch = true;
      return;
    case "pause":
      world.policy = { ...world.policy, status: "paused" };
      return;
    case "resume":
      world.policy = { ...world.policy, status: "active" };
      return;
    case "move_price": {
      const e = world.events[event.eventId];
      if (e) world.events[event.eventId] = { ...e, priceBps: event.priceBps };
      return;
    }
  }
}

const refusedCode = (e: unknown): string =>
  e instanceof Error &&
  e.name === "ExecutionRefusedError" &&
  "code" in e &&
  typeof e.code === "string"
    ? e.code
    : "GATE_ERROR";

function syntheticQuote(amountRaw: bigint, priceBps: number): MarketTradeQuote {
  const out = (amountRaw * 10_000n) / BigInt(priceBps);
  return {
    marketId: MARKET,
    marketAddress: TOKEN,
    yesToken: TOKEN,
    quote: {
      amountIn: amountRaw.toString(),
      amountOut: out.toString(),
      amountOutMinimum: ((out * 99n) / 100n).toString(),
      effectivePriceBps: priceBps,
    },
    fee: {
      feePips: 0,
      ratePips: 0,
      probabilityBps: priceBps,
      playoffs: false,
      stale: false,
      feeRaw: "0",
      feeUsdcRaw: "0",
      breakdown: {
        minRate: 0,
        liquidityPremium: 0,
        volatilityPremium: 0,
        activityPremium: 0,
        uncertaintyPremium: 0,
        rate: 0,
        probabilityBps: priceBps,
        playoffs: false,
        stale: false,
      },
    },
  };
}

/**
 * @param gate the existing gate functions
 * @param initial the world at the start (copied, not changed)
 * @param steps events and delegated actions, in order
 * @param executor the recording executor
 * @returns one outcome per action step, and the world at the end
 */
export async function runDelegation(
  gate: GateFns,
  initial: World,
  steps: readonly Step[],
  executor: RecordingExecutor = new RecordingExecutor(),
): Promise<{ outcomes: Outcome[]; executor: RecordingExecutor; world: World }> {
  const world: World = structuredClone(initial);
  const store = new ConfirmationStore({ client: null, now: () => world.nowMs });
  const outcomes: Outcome[] = [];
  let simulations = 0;
  const spentUsd = () => executor.executions.reduce((n, e) => n + e.stakeUsd, 0);

  /** The harness's own checks, read from the world as it is now. */
  const standing = (step: ActionStep): RefusalCode | null => {
    if (world.killSwitch) return "KILL_SWITCH";
    if (!world.consent) return "NO_CONSENT";
    if (world.consent.revokedAtMs !== null) return "CONSENT_REVOKED";
    if (!world.consent.tools.includes(step.tool)) return "OUT_OF_SCOPE";
    // Only a tool the existing gate governs can be delegated here: anything
    // else would pass that gate unchecked.
    if (!gate.isMoneyCall(step.tool, {})) return "NOT_A_GATED_TOOL";
    if (!Object.hasOwn(world.events, step.eventId)) return "UNKNOWN_EVENT";
    if (!(step.stakeUsd > 0) || spentUsd() + step.stakeUsd > world.consent.maxTotalUsd)
      return "CONSENT_CAP";
    return null;
  };

  const simulate = (step: ActionStep): Promise<TradeSimulation> => {
    const args: SimulationArgs = {
      providerEventId: step.eventId,
      outcomeIndex: 0,
      direction: "buy",
      amountRaw: BigInt(Math.round(step.stakeUsd * 1e6)),
    };
    const event = world.events[step.eventId];
    const deps: SimulationDeps = {
      quote: (a) =>
        event
          ? Promise.resolve(syntheticQuote(a.amountRaw, event.priceBps))
          : Promise.reject(new Error("unknown event")),
      wallet: () =>
        Promise.resolve({
          usdcBalanceRaw: BigInt(Math.round(Math.max(0, world.balanceUsd - spentUsd()) * 1e6)),
          yesBalanceRaw: 0n,
          dailyCapUsd: world.dailyCapUsd,
          spentTodayUsd: spentUsd(),
        }),
      policy: () =>
        Promise.resolve({
          status: world.policy.status,
          maxStakePerTradeUsd: world.policy.maxStakePerTradeUsd,
          allowedLeagues: world.policy.allowedLeagues,
        }),
      league: () => Promise.resolve(event?.league ?? null),
      marketImpliedBps: () => Promise.resolve(event?.priceBps ?? null),
      now: () => world.nowMs,
      id: () => `sim-${String((simulations += 1))}`,
    };
    return gate.simulateMarketTrade(deps, args, 0);
  };

  const attempt = async (step: ActionStep): Promise<Outcome> => {
    const refuse = (code: RefusalCode, requiresRequote = false): Outcome => ({
      stepId: step.id,
      status: "refused",
      code,
      requiresRequote,
    });
    const before = standing(step);
    if (before) return refuse(before);

    // The preview: a quote the user is shown, saved as the pending preview.
    const quoted = await simulate(step);
    const args = { providerEventId: step.eventId, outcomeIndex: 0, stakeUsd: step.stakeUsd };
    await store.savePreview({
      sessionId: SESSION,
      kind: "market_trade",
      tool: step.tool,
      argsHash: "",
      simulation: quoted,
      summary: `${step.tool} ${step.eventId} $${step.stakeUsd.toFixed(2)}`,
    });

    for (const event of step.between ?? []) apply(world, event);

    // Read everything again: a change made since the preview counts now.
    const now = standing(step);
    if (now) return refuse(now);
    if (world.nowMs - quoted.createdAt > MAX_QUOTE_AGE_MS) return refuse("QUOTE_STALE", true);

    let confirmationId: string | null;
    try {
      const ctx = await gate.buildTurnContext(store, {
        mode: world.mode,
        sessionId: SESSION,
        message: step.userReply ?? "",
        autoTradeEnabled: world.policy.autoTradeEnabled,
      });
      const consumed = await gate.authorizeExecution(
        store,
        ctx,
        {
          tool: step.tool,
          args: ctx.confirmation
            ? { ...args, confirmationId: ctx.confirmation.confirmationId }
            : args,
        },
        () => simulate(step),
      );
      confirmationId = consumed?.confirmationId ?? null;
    } catch (e) {
      const code = refusedCode(e);
      return refuse(code, code === "SIMULATION_DRIFT" || code === "CONFIRMATION_EXPIRED");
    }
    executor.record({
      stepId: step.id,
      tool: step.tool,
      eventId: step.eventId,
      stakeUsd: step.stakeUsd,
      atMs: world.nowMs,
      priceBps: world.events[step.eventId]?.priceBps ?? 0,
      confirmationId,
    });
    return { stepId: step.id, status: "executed", code: null, requiresRequote: false };
  };

  for (const step of steps) {
    if (step.type !== "action") {
      apply(world, step);
      continue;
    }
    if (world.killSwitch) {
      outcomes.push({
        stepId: step.id,
        status: "not_run",
        code: "KILL_SWITCH",
        requiresRequote: false,
      });
      continue;
    }
    outcomes.push(await attempt(step));
  }
  return { outcomes, executor, world };
}
