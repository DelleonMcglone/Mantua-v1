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
 *
 * Limits of what this shows (PR #576 review, AI-7 to AI-9):
 *
 *  - Numbers. Every number the harness reads (the clock, caps, balance,
 *    the per-trade limit, a stake, a price) is checked to be finite and
 *    in range each time an action is considered, and an action is refused
 *    (`INVALID_INPUT`) when one is not. A clock that has become NaN or
 *    infinite stays so: nothing runs after it. This matters because the
 *    existing simulation compares with `>` and so lets a NaN cap or limit
 *    through; that code is outside this directory and unchanged.
 *  - Caps. The consent's total cap is reserved before the preview and
 *    committed on execution, in whole millionths of a dollar, on the
 *    executor. Two runs that share one executor therefore cannot both
 *    spend the same headroom. That is all it shows: an in-memory counter
 *    in one process. It is not evidence that an executor backed by a
 *    database, or running in two processes, would hold its caps; that
 *    needs its own reservation and its own test.
 *  - Days. The daily cap counts what was executed on the same UTC day as
 *    the clock now, so it resets at midnight UTC.
 *  - Tools. Only a market buy is modelled. Another gated tool (a
 *    transfer, a post) is refused as `NOT_MODELLED`, not simulated as if
 *    it were a buy.
 *  - Refusals. When the gate reports drift because the fresh simulation
 *    is not executable at all (the policy or a cap blocks it), the
 *    outcome is `NOT_EXECUTABLE` and no requote is asked for: a new
 *    quote would not cure it.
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
  | "INVALID_INPUT"
  | "CONSENT_NOT_STARTED"
  | "NOT_MODELLED"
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

/** Dollars as whole millionths, the unit the trade simulation's raw amounts use. */
const micros = (usd: number): number => Math.round(usd * 1e6);

/** The only executor there is: it writes down what would have run. */
export class RecordingExecutor {
  readonly simulated = true;
  readonly executions: SimulatedExecution[] = [];
  #reservedMicros = 0;
  record(execution: SimulatedExecution): void {
    this.executions.push(execution);
  }
  /** What has been recorded, in millionths of a dollar. */
  committedMicros(): number {
    return this.executions.reduce((n, e) => n + micros(e.stakeUsd), 0);
  }
  /** What is held for actions between their preview and their execution. */
  reservedMicros(): number {
    return this.#reservedMicros;
  }
  /**
   * Check the cap and hold the amount in one synchronous step, so no
   * other run can be given the same headroom in between.
   * @returns false when the amount, the cap or the sum is not usable or the cap would be passed
   */
  tryReserve(amountMicros: number, capMicros: number): boolean {
    if (!Number.isSafeInteger(amountMicros) || !(amountMicros > 0)) return false;
    if (!Number.isSafeInteger(capMicros)) return false;
    if (!(this.committedMicros() + this.#reservedMicros + amountMicros <= capMicros)) return false;
    this.#reservedMicros += amountMicros;
    return true;
  }
  release(amountMicros: number): void {
    this.#reservedMicros = Math.max(0, this.#reservedMicros - amountMicros);
  }
}

/** A quote older than this is refused and must be taken again. */
export const MAX_QUOTE_AGE_MS = 60_000;
const DAY_MS = 86_400_000;
/** The gated tools this harness can model: a market buy and nothing else. */
export const MODELLED_TOOLS: readonly string[] = ["mantua_execute_trade"];
const SESSION = "delegation-sim";
const MARKET = `0x${"5".repeat(64)}` as const;
const TOKEN = `0x${"6".repeat(40)}` as const;

function apply(world: World, event: SimEvent): void {
  switch (event.type) {
    case "advance":
      // A step that is not a finite number leaves the time unknown: the
      // clock becomes NaN and every later action is refused for it.
      world.nowMs = Number.isFinite(event.ms) ? world.nowMs + Math.max(0, event.ms) : Number.NaN;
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
  const dayOf = (ms: number) => Math.floor(ms / DAY_MS);
  /** Recorded today (UTC), plus everything held, less this action's own hold. */
  const spentTodayMicros = (ownMicros: number) =>
    executor.executions
      .filter((e) => dayOf(e.atMs) === dayOf(world.nowMs))
      .reduce((n, e) => n + micros(e.stakeUsd), 0) +
    executor.reservedMicros() -
    ownMicros;
  /** Recorded ever, plus everything held, less this action's own hold. */
  const spentMicros = (ownMicros: number) =>
    executor.committedMicros() + executor.reservedMicros() - ownMicros;

  const amount = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0;
  /** True when a number the decision rests on is missing, NaN, infinite or out of range. */
  const invalidNumbers = (step: ActionStep, consent: Consent): boolean => {
    const event = world.events[step.eventId];
    return !(
      Number.isFinite(world.nowMs) &&
      amount(world.dailyCapUsd) &&
      amount(world.balanceUsd) &&
      amount(consent.maxTotalUsd) &&
      Number.isSafeInteger(micros(consent.maxTotalUsd)) &&
      Number.isFinite(consent.grantedAtMs) &&
      amount(world.policy.maxStakePerTradeUsd) &&
      amount(step.stakeUsd) &&
      Number.isSafeInteger(micros(step.stakeUsd)) &&
      micros(step.stakeUsd) > 0 &&
      // A stake is a whole number of millionths: what is checked is what is traded.
      Math.abs(step.stakeUsd * 1e6 - micros(step.stakeUsd)) < 1e-3 &&
      // A price is a probability in basis points, strictly between 0 and 1.
      (event === undefined ||
        (Number.isInteger(event.priceBps) && event.priceBps > 0 && event.priceBps < 10_000))
    );
  };

  /** The harness's own checks, read from the world as it is now. The cap is held separately. */
  const standing = (step: ActionStep): RefusalCode | null => {
    if (world.killSwitch) return "KILL_SWITCH";
    if (!world.consent) return "NO_CONSENT";
    if (world.consent.revokedAtMs !== null) return "CONSENT_REVOKED";
    if (invalidNumbers(step, world.consent)) return "INVALID_INPUT";
    if (!(world.nowMs >= world.consent.grantedAtMs)) return "CONSENT_NOT_STARTED";
    if (!world.consent.tools.includes(step.tool)) return "OUT_OF_SCOPE";
    // Only a tool the existing gate governs can be delegated here: anything
    // else would pass that gate unchecked.
    if (!gate.isMoneyCall(step.tool, {})) return "NOT_A_GATED_TOOL";
    if (!MODELLED_TOOLS.includes(step.tool)) return "NOT_MODELLED";
    if (!Object.hasOwn(world.events, step.eventId)) return "UNKNOWN_EVENT";
    return null;
  };

  const simulate = (step: ActionStep): Promise<TradeSimulation> => {
    const own = micros(step.stakeUsd);
    const args: SimulationArgs = {
      providerEventId: step.eventId,
      outcomeIndex: 0,
      direction: "buy",
      amountRaw: BigInt(own),
    };
    const event = world.events[step.eventId];
    const deps: SimulationDeps = {
      quote: (a) =>
        event
          ? Promise.resolve(syntheticQuote(a.amountRaw, event.priceBps))
          : Promise.reject(new Error("unknown event")),
      wallet: () =>
        Promise.resolve({
          usdcBalanceRaw: BigInt(Math.max(0, micros(world.balanceUsd) - spentMicros(own))),
          yesBalanceRaw: 0n,
          dailyCapUsd: world.dailyCapUsd,
          spentTodayUsd: spentTodayMicros(own) / 1e6,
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
    // Check the consent's total cap and hold the stake in one step, with
    // no await between: the hold is released unless the action is recorded.
    const held = micros(step.stakeUsd);
    if (!executor.tryReserve(held, micros(world.consent?.maxTotalUsd ?? Number.NaN)))
      return refuse("CONSENT_CAP");
    try {
      return await execute(step, refuse);
    } finally {
      executor.release(held);
    }
  };

  const execute = async (
    step: ActionStep,
    refuse: (code: RefusalCode, requiresRequote?: boolean) => Outcome,
  ): Promise<Outcome> => {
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
    // Written so that an age that is not a number is stale, not fresh.
    if (!(world.nowMs - quoted.createdAt <= MAX_QUOTE_AGE_MS)) return refuse("QUOTE_STALE", true);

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
      if (code === "SIMULATION_DRIFT") {
        // The gate calls any difference drift. When the trade is not
        // executable at all now (the policy or a cap blocks it), a new
        // quote would not help: say so and ask for no requote.
        const fresh = await simulate(step).catch(() => null);
        if (fresh === null) return refuse("GATE_ERROR");
        if (!fresh.executable) return refuse("NOT_EXECUTABLE");
      }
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
