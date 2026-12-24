/**
 * Shared fixtures for the simulation's tests: a manual clock, fee
 * parameters read from the reviewed Task 016 schedule file through the
 * costs module, and venue builders. Used only by `*.test.ts`.
 */

import assert from "node:assert/strict";
import { fileVersions, paramsFor, scheduleAt, type FeeParams } from "../costs/schedule.ts";
import type { ExposurePosition } from "../exposure/types.ts";
import { START, terms } from "../market-intel/fixtures-fake.ts";
import type { ContractTerms } from "../market-intel/terms.ts";
import { Executor, type ExecLimits, type ExecutorDeps } from "./executor.ts";
import {
  fold,
  memoryLog,
  type ExecEvent,
  type ExecLogStore,
  type OrderIntent,
} from "./order-log.ts";
import type { RouterExposure } from "./order-gate.ts";
import { route, type RouteDecision, type RouteRequest } from "./router.ts";
import { createSimulatedVenue, type SimulatedVenue, type SimVenueConfig } from "./sim-venue.ts";
import type { Clock, Level, Micro } from "./types.ts";

export const T0 = Date.UTC(2026, 10, 22, 12, 0, 0);
export const USD = 1_000_000n;

export interface ManualClock extends Clock {
  advance(ms: number): void;
}

/** A clock that moves only when told to. */
export function manualClock(start: number = T0): ManualClock {
  let t = start;
  return {
    now: () => t,
    advance: (ms) => {
      t += ms;
    },
  };
}

/** The reviewed sports fee parameters in force at T0 (Task 016 data). */
export function sportsFees(): FeeParams {
  const v = scheduleAt(fileVersions("polymarket"), T0);
  const p = v ? paramsFor(v, "sports_fees_v3") : null;
  if (!p?.ok) throw new Error("test-kit: no sports fee schedule on file");
  return p.params;
}

/** The same rules with another taker rate: a second simulated venue's schedule, as data. */
export const feesWithRate = (takerRate: number): FeeParams => ({ ...sportsFees(), takerRate });

/** Levels from [price in micro, quantity] pairs. */
export const lv = (...xs: readonly (readonly [number, number])[]): Level[] =>
  xs.map(([p, q]) => ({ priceMicro: BigInt(p), qty: BigInt(q) }));

export const C = "contract-home";

/** The synthetic terms of contract C as asked for (a home win), and an equivalent contract's. */
export const ASKED: ContractTerms = terms("polymarket", C);
export const EQUIVALENT: ContractTerms = terms("kalshi", C);

/** The game of contract C, as exposure reads it. */
export const GAME = {
  gameId: "synthetic-game-1",
  home: "syn:HOM",
  away: "syn:AWY",
  week: "2026 week 18",
};

/** An open position on contract C's home team, 10 contracts for $5. */
export const held = (over: Partial<ExposurePosition> = {}): ExposurePosition => ({
  accountId: "test",
  venue: "polymarket",
  contractId: C,
  gameId: GAME.gameId,
  teamKey: GAME.home,
  opponentKey: GAME.away,
  paysOnHome: true,
  week: GAME.week,
  kickoffMs: START,
  contractType: "moneyline",
  callType: "none",
  signal: "none",
  thesis: "none",
  settlementSource: "unknown",
  factors: null,
  contracts: 10,
  cost: 5,
  exitValue: 5,
  stale: false,
  pending: false,
  tiePayout: 0,
  voidRefund: 0.5,
  openedAt: T0 - 30 * 86_400_000,
  ...over,
});

/** An account for the router: this much equity, these positions, contract C's game. */
export const account = (
  equity = 1_000_000,
  positions: readonly ExposurePosition[] = [],
): RouterExposure => ({
  capital: { equity, cash: equity, available: equity },
  positions,
  games: new Map([[GAME.gameId, GAME]]),
  pHome: new Map([[GAME.gameId, 0.5]]),
  rules: new Map(),
});

/** The router with its clock at the request's own decision time. */
export const routeNow = (r: RouteRequest): RouteDecision => route(r, { now: () => r.now });

/** What `venue` starts with: enough that the policy's shares leave room for the tests' own limits. */
export const START_CASH = 100_000n * USD;

/** A simulated venue with $100,000 and a two-sided book on contract C. */
export function venue(
  clock: Clock,
  over: Partial<SimVenueConfig> & { cash?: Micro } = {},
): SimulatedVenue {
  const { cash, ...rest } = over;
  const v = createSimulatedVenue({
    venueId: "sim-a",
    clock,
    feeParams: sportsFees(),
    feeScheduleRef: "sports_fees_v3",
    settlementMs: 2_000,
    quoteTtlMs: 5_000,
    startingCashMicro: cash ?? START_CASH,
    ...rest,
  });
  v.setBook(C, lv([400_000, 100], [390_000, 200]), lv([420_000, 100], [450_000, 200]));
  return v;
}

export const LIMITS: ExecLimits & {
  readonly maxOrderNotionalMicro: Micro;
  readonly maxOpenNotionalMicro: Micro;
} = {
  maxOrderNotionalMicro: 500n * USD,
  maxOpenOrders: 10,
  maxOpenNotionalMicro: 2_000n * USD,
  maxPositionContracts: 5_000n,
};

/** A buy of 10 at up to 0.45 on sim-a, IOC, valid for five seconds from T0. */
export const intent = (key: string, over: Partial<OrderIntent> = {}): OrderIntent => ({
  key,
  venueId: "sim-a",
  contractId: C,
  side: "buy",
  qty: 10n,
  limitPriceMicro: 450_000n,
  tif: "IOC",
  validUntil: T0 + 5_000,
  userEligible: true,
  ...over,
});

/** Let everything already under way go on until it waits for something outside: memory-log writes included. */
export const tick = async (): Promise<void> => {
  for (let i = 0; i < 200; i++) await Promise.resolve();
};

/** The landing window of the tests' executors. */
export const WINDOW = 1_000;

/** An executor over the venues, with baselines taken. */
export async function executor(
  clock: Clock,
  venues: readonly SimulatedVenue[],
  log: ExecLogStore = memoryLog([], clock),
  over: Partial<ExecutorDeps> = {},
): Promise<Executor> {
  const e = await Executor.open({
    clock,
    log,
    venues,
    venueAllowlist: venues.map((v) => v.venueId),
    limits: LIMITS,
    maxAttempts: 3,
    landingWindowMs: WINDOW,
    ...over,
  });
  assert.deepEqual(await e.init(), []);
  return e;
}

/**
 * The invariants every scenario must end in once the venue answers again:
 * at most one venue order per key, no overfill, no fill beyond a limit, and
 * local orders, fills, cash and positions equal to the venue's.
 */
export async function assertMatchesVenue(
  e: Executor,
  venues: readonly SimulatedVenue[],
): Promise<void> {
  for (const v of venues) {
    const t = v.truth();
    const perKey = new Map<string, number>();
    for (const o of t.orders) perKey.set(o.clientOrderId, (perKey.get(o.clientOrderId) ?? 0) + 1);
    for (const [k, n] of perKey) assert.equal(n, 1, `${v.venueId}: ${String(n)} orders under ${k}`);
    for (const o of t.orders) {
      assert.ok(o.filledQty <= o.qty, `${o.venueOrderId} overfilled`);
      const local = e.order(o.clientOrderId);
      assert.ok(local, `no local order for ${o.clientOrderId}`);
      assert.equal(local.status, o.status, `${o.clientOrderId} status`);
      assert.equal(local.filledQty, o.filledQty, `${o.clientOrderId} filled`);
      assert.equal(local.venueOrderId, o.venueOrderId);
      assert.ok(local.filledQty <= local.intent.qty);
    }
    for (const f of t.fills) {
      const o = t.orders.find((x) => x.venueOrderId === f.venueOrderId);
      assert.ok(o);
      assert.ok(
        f.side === "buy" ? f.priceMicro <= o.limitPriceMicro : f.priceMicro >= o.limitPriceMicro,
        `${f.fillId} beyond the limit`,
      );
    }
    for (const lo of e.orders().filter((o) => o.intent.venueId === v.venueId)) {
      if (!t.orders.some((o) => o.clientOrderId === lo.key)) {
        assert.ok(["pending", "not_placed"].includes(lo.status), `${lo.key} is ${lo.status}`);
        assert.equal(lo.filledQty, 0n);
      }
    }
    assert.deepEqual(e.expectedBalances(v.venueId), {
      cashMicro: t.cashMicro,
      positions: t.positions,
    });
  }
  assert.deepEqual(e.state(), fold(await e.log.readAll()));
}

/**
 * A log over `inner` that keeps the given clock's time of each event, for a
 * log with a clock of its own, which a test cannot move.
 * @param times shared by every handle on the same log
 */
export const clockedLog = (
  inner: ExecLogStore,
  clock: Clock,
  times: Map<number, number>,
): ExecLogStore => ({
  ...inner,
  append: async (e, seen, ticket) => {
    const now = clock.now();
    await inner.append(e, seen, ticket);
    times.set(seen + 1, now);
  },
  appendStop: async (e, ticket) => {
    const now = clock.now();
    const at = await inner.appendStop(e, ticket);
    if (at.written) times.set(at.place, now);
    return at;
  },
  age: (place) => {
    const at = times.get(place);
    return Promise.resolve(at === undefined ? null : clock.now() - at);
  },
});

/**
 * A log whose writes can go wrong: `before` runs ahead of each write and
 * `after` behind it, and either can throw. An error from `after` is a write
 * that is in the log and was never confirmed.
 */
export const faultyLog = (
  inner: ExecLogStore,
  on: { before?: (e: ExecEvent) => void; after?: (e: ExecEvent) => void },
): ExecLogStore => ({
  ...inner,
  append: async (e, seen, ticket) => {
    on.before?.(e);
    await inner.append(e, seen, ticket);
    on.after?.(e);
  },
  appendStop: async (e, ticket) => {
    on.before?.(e);
    const at = await inner.appendStop(e, ticket);
    on.after?.(e);
    return at;
  },
});
