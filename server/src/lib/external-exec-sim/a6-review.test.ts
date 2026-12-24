/**
 * Regression tests for the independent review of pull request A6: findings
 * B1, B2 and N1 to N8, and the checks its mutation run found untested. Each
 * numbered test fails on the code as reviewed. $10,000 of capital: a
 * position may cost $200, a game $300, a day $1,000 and a week $1,500.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import type { FeeParams } from "../costs/schedule.ts";
import type { ExposurePosition } from "../exposure/types.ts";
import { terms } from "../market-intel/fixtures-fake.ts";
import type { ContractTerms } from "../market-intel/terms.ts";
import { Executor, type ExecLimits, type SubmitOutcome } from "./executor.ts";
import { exposureAnswer, type RouterExposure } from "./order-gate.ts";
import {
  copyEvent,
  fold,
  memoryLog,
  snapshotIntent,
  type ExecEvent,
  type ExecLogStore,
} from "./order-log.ts";
import { gatherVenueInputs, intentsFor } from "./plan.ts";
import { plainCopy } from "./plain-copy.ts";
import { capsOf, committedPolicy, policyLimitsAt } from "./policy-limits.ts";
import {
  route as routeAt,
  type RouteDecision,
  type RouteRequest,
  type RouterVenueInput,
} from "./router.ts";
import type { SimulatedVenue } from "./sim-venue.ts";
import {
  account,
  ASKED,
  assertMatchesVenue,
  C,
  EQUIVALENT,
  executor,
  faultyLog,
  GAME,
  held,
  intent,
  lv,
  manualClock,
  routeNow as route,
  sportsFees,
  T0,
  USD,
  venue,
  WINDOW,
} from "./test-kit.ts";
import type { Level } from "./types.ts";
import { feeMicro, worstBuyMicro } from "./units.ts";

const wrong = (x: unknown): never => x as never;
const DAY = 86_400_000;
const CASH = 10_000n * USD;
/** None of the caller's own limits binds. */
const LOOSE: ExecLimits = {
  maxOrderNotionalMicro: null,
  maxOpenOrders: 1_000,
  maxOpenNotionalMicro: null,
  maxPositionContracts: 1_000_000_000n,
};
const loose = { limits: LOOSE };
const why = (o: SubmitOutcome): string => (o.accepted ? "accepted" : o.reason);
/** What a venue took for buys, fees included. */
const paid = (...vs: readonly SimulatedVenue[]): bigint =>
  vs
    .flatMap((v) => v.truth().fills)
    .filter((f) => f.side === "buy")
    .reduce((a, f) => a + f.priceMicro * f.qty + f.feeMicro, 0n);
const deep = (price: number): Level[] => lv([price, 1_000_000]);
const KX = terms("kalshi", "KX-1");

const quote = (
  venueId: string,
  t: ContractTerms,
  asks: Level[] = lv([420_000, 1_000]),
  over: Partial<RouterVenueInput["quote"]> = {},
): RouterVenueInput => ({
  quote: {
    venueId,
    mode: "simulation",
    contractId: t.spec.identity.contractId,
    bids: lv([400_000, 1_000]),
    asks,
    quotedAt: T0 - 100,
    expiresAt: T0 + 5_000,
    feeParams: sportsFees(),
    feeScheduleRef: "sports_fees_v3",
    settlementMs: 2_000,
    ...over,
  },
  terms: t,
  freeCashMicro: CASH,
  freePositionContracts: 1_000n,
});
const req = (over: Partial<RouteRequest> = {}): RouteRequest => ({
  user: { id: "u1", eligible: true },
  venueAllowlist: ["sim-a", "sim-b", "polymarket", "kalshi"],
  contractId: C,
  asked: ASKED,
  exposure: account(10_000),
  side: "buy",
  qty: 100n,
  limitPriceMicro: 500_000n,
  now: T0,
  venues: [quote("sim-a", ASKED)],
  maxQuoteAgeMs: 2_000,
  maxSlippageMicro: null,
  maxSettlementMs: null,
  allowPartial: false,
  minFillQty: 0n,
  minSplitBenefitMicro: 0n,
  ...over,
});
const codeOf = (d: RouteDecision): string => (d.kind === "route" ? "route" : d.code);
const detail = (d: RouteDecision, code: string): string =>
  d.reasons
    .filter((r) => r.code === code)
    .map((r) => r.detail)
    .join(" | ");
/** A position in another game's contract. */
const other = (n: number, over: Partial<ExposurePosition> = {}): ExposurePosition =>
  held({
    contractId: `other-${String(n)}`,
    gameId: `g${String(n)}`,
    teamKey: `t${String(n)}`,
    opponentKey: `u${String(n)}`,
    contracts: 400,
    ...over,
  });
/** An account holding these positions, with every game they name. */
const holding = (positions: readonly ExposurePosition[], equity = 10_000): RouterExposure => {
  const e = account(equity, positions);
  const games = positions
    .filter((p) => p.gameId !== GAME.gameId)
    .map((p) => ({ gameId: p.gameId, home: p.teamKey, away: p.opponentKey, week: p.week }));
  return { ...e, games: new Map([...e.games, ...games.map((g) => [g.gameId, g] as const)]) };
};

// ── B1 and N1: the worst case ────────────────────────────────────────────

void test("B1: the worst case covers the fee at every price up to the limit, also when the fee peaks below it, however the order is split into fills", () => {
  const schedules: FeeParams[] = [
    sportsFees(),
    { ...sportsFees(), takerRate: 0.01, takerOnly: false, makerRate: 0.07 },
    { ...sportsFees(), roundDecimals: 2 },
    { ...sportsFees(), minFeeUsd: 0.5 },
    { ...sportsFees(), takerRate: 0 },
  ];
  const qty = 666n;
  for (const p of schedules)
    for (const limit of [1n, 20_000n, 300_000n, 500_000n, 500_001n, 900_000n, 999_999n]) {
      let highest = 0n;
      // Every price near the limit and the middle, and every hundredth of a cent besides.
      for (
        let x = 1n;
        x <= limit;
        x += x > limit - 50n || (x > 499_950n && x < 500_050n) ? 1n : 100n
      )
        for (const type of ["taker", "maker"] as const) {
          const fee = feeMicro(p, qty, x, type);
          if (fee > highest) highest = fee;
        }
      const worst = worstBuyMicro(p, qty, limit);
      const slack = worst - (limit * qty + highest);
      const what = `limit ${String(limit)}, ${JSON.stringify(p)}`;
      assert.ok(slack >= 0n, `${what}: short by ${String(-slack)}`);
      // One contract at a time, each fee rounded on its own.
      for (const x of [limit, limit < 500_000n ? limit : 500_000n])
        assert.ok(limit * qty + qty * feeMicro(p, 1n, x, "taker") <= worst, what);
      // And not by more than the rounding: a cent and a bit for 666 contracts at five decimals.
      if (p.roundDecimals === 5 && p.minFeeUsd < 0.1) assert.ok(slack < 10_000n, what);
    }
  assert.ok(worstBuyMicro(sportsFees(), 100n, 900_000n) > 90n * USD + 1_240_000n);
  for (const bad of [{ takerRate: Number.NaN }, { takerRate: -1 }, { rounding: "up" }])
    assert.throws(
      () => worstBuyMicro({ ...sportsFees(), ...(bad as object) }, 1n, 500_000n),
      /fee/,
    );
  assert.throws(() => worstBuyMicro(sportsFees(), -1n, 500_000n), /quantity/);
  assert.throws(() => worstBuyMicro(sportsFees(), 1n, 1_000_000n), /price/);
  assert.equal(worstBuyMicro(sportsFees(), 0n, 500_000n), 0n);
});

void test("B1: a plan over two equivalent contracts is refused when its limits allow more than the position limit, although the books shown cost less", async () => {
  const clock = manualClock();
  const a = venue(clock, { cash: CASH / 2n });
  const b = venue(clock, { venueId: "sim-b", cash: CASH / 2n });
  const shown = lv([100_000, 350], [500_000, 30]);
  a.setBook(C, [], shown);
  b.setBook("KX-1", [], shown);
  const e = await executor(clock, [a, b], memoryLog(), loose);
  const known = new Map([
    ["sim-a", ASKED],
    ["sim-b", KX],
  ]);
  const { inputs } = await gatherVenueInputs([a, b], C, known);
  const d = route(req({ qty: 760n, venues: inputs }));
  assert.equal(codeOf(d), "exposure_limit");
  assert.match(detail(d, "exposure_limit"), /maximum per position.*389\.5/);
  // The most that is accepted costs no more than the limit, even when the books then jump to it.
  const small = route(
    req({ qty: 760n, venues: inputs, limitPriceMicro: 100_000n, allowPartial: true }),
  );
  assert.ok(small.kind === "route");
  a.setBook(C, [], deep(500_000));
  b.setBook("KX-1", [], deep(500_000));
  for (const i of intentsFor(small, "k", true)) await e.submit(i);
  assert.ok(paid(a, b) <= 200n * USD);
});

void test("B1: the game limit is held at the legs' limits too: $240 held and an order that can cost $205", () => {
  const e = holding([
    other(1, { gameId: GAME.gameId, teamKey: GAME.home, opponentKey: GAME.away, cost: 240 }),
  ]);
  const venues = [quote("sim-a", ASKED, lv([100_000, 390], [500_000, 10]))];
  const d = route(req({ qty: 400n, venues, exposure: e }));
  assert.equal(codeOf(d), "exposure_limit");
  assert.match(detail(d, "exposure_limit"), /maximum per game/);
  // Without the expensive level the leg's limit is 0.10 and the same account has room.
  assert.equal(codeOf(route(req({ qty: 390n, venues, exposure: e }))), "route");
});

void test("N1: the executor counts the highest fee an order can pay, in the order itself and in what is still open", async () => {
  const v = venue(manualClock(), { cash: CASH });
  v.setBook(C, [], deep(300_000));
  const e = await executor(manualClock(), [v], memoryLog(), loose);
  const at = { limitPriceMicro: 300_000n };
  assert.equal(why(await e.submit(intent("a", { ...at, qty: 666n }))), "limit:policy_position");
  assert.equal(why(await e.submit(intent("b", { ...at, qty: 644n }))), "accepted");
  assert.ok(paid(v) <= 200n * USD && paid(v) > 199n * USD);

  // Six at once, all in flight: what is open counts with its fees.
  const w = venue(manualClock(), { cash: CASH });
  const f = await executor(manualClock(), [w], memoryLog(), loose);
  const out = await Promise.all(
    [0, 1, 2, 3, 4, 5].map((n) => {
      const contractId = `x${String(n)}`;
      w.setBook(contractId, [], deep(100_000));
      return f.submit(intent(contractId, { contractId, qty: 1_900n, limitPriceMicro: 100_000n }));
    }),
  );
  assert.deepEqual(out.map(why), [
    ...Array.from({ length: 5 }, () => "accepted"),
    "limit:policy_day",
  ]);
  assert.ok(paid(w) <= 1_000n * USD);
});

void test("N1: a venue whose fee rules give no fee cannot be bought on", async () => {
  const feeParams = { ...sportsFees(), takerRate: Number.NaN };
  const v = venue(manualClock(), { cash: CASH, feeParams });
  const e = await executor(manualClock(), [v], memoryLog(), loose);
  assert.equal(why(await e.submit(intent("a"))), "limit:fees_unusable");
  assert.equal(v.truth().orders.length, 0);
  // The venue charges by a copy: the caller's object cannot change the rules afterwards.
  const mine = sportsFees();
  const w = venue(manualClock(), { feeParams: mine });
  mine.takerRate = 0;
  assert.equal(w.feeParams.takerRate, sportsFees().takerRate);
  assert.ok(Object.isFrozen(w.feeParams));
});

// ── B2: every venue in the log ───────────────────────────────────────────

/** Two venues, and a log in which only the first was bought on: 640 at 0.30. */
const twoVenues = async () => {
  const clock = manualClock();
  const a = venue(clock, { cash: CASH / 2n });
  const b = venue(clock, { venueId: "sim-b", cash: CASH / 2n });
  for (const v of [a, b]) v.setBook(C, [], deep(300_000));
  const e = await executor(clock, [a, b], memoryLog(), loose);
  const first = intent("a", { qty: 640n, limitPriceMicro: 300_000n });
  assert.equal(why(await e.submit(first)), "accepted");
  return { clock, a, b, log: await e.log.readAll() };
};

void test("B2: a restart that leaves out a venue the log knows is refused: by its baseline, an order or a fill", async () => {
  const { clock, a, b, log } = await twoVenues();
  const start = (venues: SimulatedVenue[], events: readonly ExecEvent[]): Promise<Executor> =>
    Executor.open({
      clock,
      log: memoryLog(events),
      venues,
      venueAllowlist: ["sim-a", "sim-b"],
      limits: LOOSE,
      maxAttempts: 1,
      landingWindowMs: WINDOW,
    });
  await assert.rejects(() => start([b], log), /the log holds venue sim-a/);
  await assert.rejects(() => start([a], log), /the log holds venue sim-b/);
  for (const type of ["baseline", "intent", "fill"])
    await assert.rejects(
      () =>
        start(
          [b],
          log.filter((x) => x.type === type),
        ),
      /the log holds venue sim-a/,
      type,
    );
  // With both, the first venue's spending still counts on the second.
  const e = await start([b, a], log);
  const second = intent("b", { venueId: "sim-b", qty: 330n, limitPriceMicro: 300_000n });
  assert.equal(why(await e.submit(second)), "limit:policy_position");
  assert.ok(paid(a, b) <= 200n * USD);
});

void test("B2: a venue added after the first order raises no limit, and what is spent there counts", async () => {
  const clock = manualClock();
  const a = venue(clock, { cash: CASH });
  a.setBook(C, [], deep(300_000));
  const e = await executor(clock, [a], memoryLog(), loose);
  assert.equal(
    why(await e.submit(intent("a", { qty: 300n, limitPriceMicro: 300_000n }))),
    "accepted",
  );
  const b = venue(clock, { venueId: "sim-b", cash: 1_000_000n * USD });
  b.setBook(C, [], deep(300_000));
  const f = await executor(clock, [a, b], memoryLog(await e.log.readAll()), loose);
  const on = (key: string, venueId: string, qty: bigint) =>
    f.submit(intent(key, { venueId, qty, limitPriceMicro: 300_000n }));
  assert.equal(why(await on("b", "sim-b", 400n)), "limit:policy_position");
  assert.equal(why(await on("c", "sim-b", 300n)), "accepted");
  assert.equal(why(await on("d", "sim-a", 100n)), "limit:policy_position");
  assert.deepEqual(
    [...f.state().baselines.values()].map((x) => x.isCapital),
    [true, false],
  );
  await assertMatchesVenue(f, [a, b]);
});

void test("B2: the caller's own contract limit counts what is held on every venue of the log, a starting position included", async () => {
  const clock = manualClock();
  const a = venue(clock, { startingPositions: { [C]: 7n } });
  const b = venue(clock, { venueId: "sim-b" });
  const limits = { ...LOOSE, maxPositionContracts: 10n };
  const e = await executor(clock, [a, b], memoryLog(), { limits });
  assert.equal(
    why(await e.submit(intent("a", { venueId: "sim-b", qty: 4n }))),
    "limit:max_position",
  );
  assert.equal(why(await e.submit(intent("b", { venueId: "sim-b", qty: 3n }))), "accepted");
  await assert.rejects(
    async () =>
      Executor.open({
        clock,
        log: memoryLog(await e.log.readAll()),
        venues: [b],
        venueAllowlist: ["sim-b"],
        limits,
        maxAttempts: 1,
        landingWindowMs: WINDOW,
      }),
    /the log holds venue sim-a/,
  );
});

// ── N2: a stop is always recorded ────────────────────────────────────────

void test("N2: a stop is recorded whatever its reason is and whatever the clock does", async () => {
  const thrower = {
    toString(): string {
      throw new Error("no");
    },
  };
  for (const reason of [Object.create(null), thrower, Symbol("s"), null, undefined, {}]) {
    const e = await executor(manualClock(), [venue(manualClock())]);
    const report = await e.emergencyStop(wrong(reason));
    assert.ok(e.stopped);
    assert.deepEqual(report.unconfirmed, []);
    const logged = (await e.log.readAll()).at(-1);
    assert.ok(logged?.type === "stop" && typeof logged.reason === "string");
    assert.equal(report.reason, logged.reason);
  }
  let broken = false;
  const clock = {
    now: (): number => {
      if (broken) throw new Error("clock");
      return T0;
    },
  };
  const v = venue(manualClock());
  const e = await executor(clock, [v]);
  await e.submit(intent("open", { tif: "GTC", limitPriceMicro: 300_000n }));
  broken = true;
  assert.equal(why(await e.submit(intent("late"))), "clock_invalid");
  const report = await e.emergencyStop("test");
  assert.deepEqual([e.stopped, report.closed, report.unconfirmed], [true, ["open"], []]);
  assert.equal((await e.log.readAll()).find((x) => x.type === "stop")?.at, T0);
  // A key that throws when read is a refused order, not an exception.
  const out = await e.submit(
    wrong({
      get key(): string {
        throw new Error("k");
      },
    }),
  );
  assert.equal(why(out), "invalid_order");
});

// ── N3 and N4: the venue's fills ─────────────────────────────────────────

void test("N3: a fill the venue reports with no usable time is its own discrepancy; later fills are taken, submit works, and its order counts in full", async () => {
  const clock = manualClock();
  let bad = false;
  const v = venue({ now: () => (bad ? Number.NaN : clock.now()) }, { cash: CASH });
  const limits = { ...LOOSE, maxPositionContracts: 25n };
  let e = await executor(clock, [v], memoryLog(), { limits });
  const rest = { tif: "GTC" as const, limitPriceMicro: 410_000n, validUntil: T0 + 60_000 };
  await e.submit(intent("r", { ...rest, qty: 10n }));
  bad = true;
  v.setBook(C, [], lv([400_000, 10]));
  bad = false;
  v.setBook(C, [], lv([420_000, 100]));
  assert.equal(why(await e.submit(intent("next", { qty: 5n }))), "accepted");
  assert.equal(e.order("next")?.filledQty, 5n);
  const passes = async (): Promise<void> => {
    for (let n = 0; n < 2; n++) {
      const [r] = await e.reconcile();
      const own = r.discrepancies.filter((d) => d.code === "unreadable_record");
      assert.deepEqual(
        own.map((d) => d.key),
        ["r"],
      );
      assert.deepEqual([r.complete, r.balanced, r.newFills], [true, false, 0]);
      if (n > 0) assert.equal(r.duplicateRecords, 0);
    }
  };
  await passes();
  // Ten unread, five read: eleven more would pass 25, ten do not.
  assert.equal(why(await e.submit(intent("over", { qty: 11n }))), "limit:max_position");
  assert.deepEqual(e.state(), fold(await e.log.readAll()));
  // Still so after a restart from the log.
  e = await executor(clock, [v], memoryLog(await e.log.readAll()), { limits });
  await passes();
  assert.equal(why(await e.submit(intent("over2", { qty: 11n }))), "limit:max_position");
  assert.equal(why(await e.submit(intent("fits", { qty: 10n }))), "accepted");
  assert.equal(v.truth().fills.length, 3);
});

void test("N4: a venue clock a day or more behind cannot move today's spending to another day or out of the week", async () => {
  for (const late of [DAY, 9 * DAY]) {
    const clock = manualClock();
    const v = venue({ now: () => clock.now() - late }, { cash: CASH });
    const e = await executor(clock, [v], memoryLog(), loose);
    /** Buys a new contract at a time until one is refused. */
    const fillUp = async (day: string): Promise<string> => {
      for (let n = 0; n < 40; n++) {
        const contractId = `${day}${String(n)}`;
        v.setBook(contractId, [], deep(300_000));
        const o = await e.submit(
          intent(contractId, {
            contractId,
            qty: 600n,
            limitPriceMicro: 300_000n,
            validUntil: clock.now() + 1_000,
          }),
        );
        if (!o.accepted) return o.reason;
      }
      return "nothing stopped the buying";
    };
    assert.equal(await fillUp("a"), "limit:policy_day");
    assert.ok(paid(v) <= 1_000n * USD);
    clock.advance(DAY);
    assert.equal(await fillUp("b"), "limit:policy_week");
    assert.ok(paid(v) <= 1_500n * USD);
  }
});

// ── N5: a holding that contradicts the terms ─────────────────────────────

void test("N5: a held row for a known listing on another game or team is refused, for a buy and for a sell", () => {
  const rows: readonly Partial<ExposurePosition>[] = [
    { gameId: "another-game" },
    { teamKey: "HOM" },
    { opponentKey: "AWY" },
    { paysOnHome: false },
    { teamKey: GAME.away, opponentKey: GAME.home, paysOnHome: false },
  ];
  const venues = [quote("sim-a", ASKED), quote("sim-b", EQUIVALENT)];
  for (const side of ["buy", "sell"] as const) {
    const ask = (over: Partial<ExposurePosition>): RouteDecision =>
      route(
        req({
          side,
          venues,
          limitPriceMicro: side === "buy" ? 500_000n : 300_000n,
          exposure: holding([held({ contracts: 400, cost: 10, ...over })]),
        }),
      );
    assert.equal(codeOf(ask({})), "route", side);
    for (const over of rows) {
      const d = ask(over);
      assert.equal(codeOf(d), "exposure_unknown", `${side} ${JSON.stringify(over)}`);
      assert.match(detail(d, "exposure_unknown"), /another game or team/);
    }
  }
  // The equivalent listing's row is held to the same terms.
  const d = route(req({ venues, exposure: holding([held({ venue: "kalshi", teamKey: "HOM" })]) }));
  assert.equal(codeOf(d), "exposure_unknown");
});

// ── N6: what the log accepts ─────────────────────────────────────────────

void test("N6: holdings must be a plain object, a seed list has no holes, and a venue has one baseline", async () => {
  const base = { type: "baseline", venueId: "v", cashMicro: 1n, cursor: 9, at: 1 } as const;
  class Held {
    readonly c = 1n;
  }
  for (const positions of [new Map([[C, 5n]]), new Date(), new Set(), new Held(), [], null])
    assert.throws(() => copyEvent({ ...base, positions: wrong(positions) }), /not holdings/);
  const bare = Object.assign(Object.create(null) as Record<string, bigint>, { [C]: 5n });
  assert.ok(copyEvent({ ...base, positions: bare }).type === "baseline");
  const first: ExecEvent = { ...base, positions: {} };
  // eslint-disable-next-line no-sparse-arrays
  assert.throws(() => memoryLog(wrong([first, , { type: "stop", reason: "x", at: 1 }])), /refused/);
  assert.throws(() => memoryLog(wrong({ 0: first, length: 1 })), /not a list/);
  assert.throws(() => fold([first, { ...first, cashMicro: 999n, cursor: 0 }]), /second baseline/);
  assert.equal(fold([first, { ...first, venueId: "w" }]).baselines.size, 2);
  // Two calls to init at once record one baseline each, so the log can still be read.
  const v = venue(manualClock());
  const e = await Executor.open({
    clock: manualClock(),
    log: memoryLog(),
    venues: [v],
    venueAllowlist: ["sim-a"],
    limits: LOOSE,
    maxAttempts: 1,
    landingWindowMs: WINDOW,
  });
  assert.deepEqual(await Promise.all([e.init(), e.init()]), [[], []]);
  assert.deepEqual(e.state(), fold(await e.log.readAll()));
});

void test("N6: an intent's fields must be its own, at submit and in an event", async () => {
  const v = venue(manualClock());
  const e = await executor(manualClock(), [v]);
  assert.equal(why(await e.submit(wrong(Object.create(intent("n"))))), "invalid_order");
  const { userEligible: _e, ...rest } = intent("n");
  const lent: unknown = Object.assign(Object.create({ userEligible: true }) as object, rest);
  assert.equal(why(await e.submit(wrong(lent))), "eligibility_unknown");
  assert.equal(v.truth().orders.length, 0);
  for (const field of Object.keys(intent("A"))) {
    const { [field]: gone, ...own } = intent("A") as unknown as Record<string, unknown>;
    const inherited: unknown = Object.assign(Object.create({ [field]: gone }) as object, own);
    const event = { type: "intent", key: "A", intent: inherited, at: T0 };
    assert.throws(() => copyEvent(wrong(event)), /invalid intent/, field);
    if (field !== "userEligible") assert.equal(snapshotIntent(inherited), null, field);
  }
  const asEvent = Object.assign(Object.create({ at: T0 }) as object, { type: "stop", reason: "x" });
  assert.throws(() => copyEvent(wrong(asEvent)), /has no at/);
});

// ── N7: ids that name an inherited property ──────────────────────────────

void test("N7: a contract id such as __proto__ is a holding and a reservation like any other", async () => {
  for (const id of ["__proto__", "constructor", "toString"]) {
    const v = venue(manualClock());
    v.setBook(id, lv([400_000, 100]), lv([420_000, 100]));
    const e = await executor(manualClock(), [v]);
    await e.submit(intent("b", { contractId: id, qty: 5n }));
    assert.deepEqual(Object.entries(v.truth().positions), [[id, 5n]]);
    const sell = { contractId: id, side: "sell", qty: 2n, limitPriceMicro: 900_000n } as const;
    await e.submit(intent("s", { ...sell, tif: "GTC" }));
    const b = await v.getBalances();
    assert.ok(b.ok);
    assert.deepEqual(Object.entries(b.value.reservedPositions), [[id, 2n]]);
    const [r] = await e.reconcile();
    assert.deepEqual([r.balanced, r.discrepancies], [true, []], id);
    await assertMatchesVenue(e, [v]);
  }
});

// ── N8: the request ──────────────────────────────────────────────────────

void test("a venue whose fee schedule has a rounding rule the costs module does not apply is not used", () => {
  const up: FeeParams = { ...sportsFees(), ...({ rounding: "up" } as object) };
  const d = route(req({ venues: [quote("sim-a", ASKED, undefined, { feeParams: up })] }));
  assert.equal(codeOf(d), "no_usable_venue");
  assert.ok(detail(d, "fee_rules_invalid"));
});

void test("the router's copy of a request is frozen all the way down", () => {
  const c = plainCopy({ a: [{ b: 1 }], m: new Map([["k", { d: 1 }]]) });
  assert.ok([c, c.a, c.a[0], c.m.get("k")].every(Object.isFrozen));
});

void test("N8: whether a partial plan is allowed must be true or false", () => {
  const venues = [quote("sim-a", ASKED, lv([420_000, 30]))];
  for (const x of ["false", "true", 1, 0, null, undefined, {}])
    assert.equal(codeOf(route(req({ venues, allowPartial: wrong(x) }))), "invalid_request");
  assert.equal(codeOf(route(req({ venues, allowPartial: true }))), "route");
});

void test("N8: a decision time ahead of the router's clock, or long behind it, is refused: it cannot clear the day's spending", () => {
  // Spent today: $975 of $1,000.
  const e = holding([0, 1, 2, 3, 4].map((n) => other(n, { cost: 195, openedAt: T0 })));
  const on = (now: number, clock: unknown): string =>
    codeOf(
      routeAt(
        req({
          now,
          exposure: e,
          venues: [quote("sim-a", ASKED, undefined, { quotedAt: now, expiresAt: now + 5_000 })],
        }),
        wrong({ now: () => clock }),
      ),
    );
  assert.equal(on(T0, T0), "exposure_limit");
  assert.equal(on(T0 + DAY, T0), "invalid_request");
  assert.equal(on(T0 + 1, T0), "invalid_request");
  assert.equal(on(T0, T0 + 2_001), "invalid_request");
  assert.equal(on(T0, T0 + 2_000), "exposure_limit");
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -1, null, "now"])
    assert.equal(on(T0, bad), "invalid_request");
  const thrower = {
    now: (): number => {
      throw new Error("clock");
    },
  };
  assert.equal(codeOf(routeAt(req(), thrower)), "invalid_request");
});

void test("N8: a quote under a real venue's name needs that venue's terms, and one listing under two venue ids is used for neither", () => {
  const named = (venueId: string, t: ContractTerms): string =>
    codeOf(route(req({ venues: [quote(venueId, t)] })));
  assert.equal(named("polymarket", ASKED), "route");
  assert.equal(named("kalshi", EQUIVALENT), "route");
  assert.equal(named("polymarket", EQUIVALENT), "no_usable_venue");
  assert.equal(named("kalshi", ASKED), "no_usable_venue");
  const twice = [quote("sim-a", ASKED), quote("sim-b", ASKED)];
  const d = route(req({ venues: twice }));
  assert.equal(codeOf(d), "no_usable_venue");
  assert.equal(d.reasons.filter((r) => r.code === "duplicate_listing").length, 2);
  // A third venue with its own listing is still used.
  const one = route(req({ venues: [...twice, quote("kalshi", KX)] }));
  assert.ok(one.kind === "route");
  assert.deepEqual(
    one.legs.map((l) => l.venueId),
    ["kalshi"],
  );
});

void test("N8: an order of less than half a cent on a limit already used up is refused", () => {
  const dust = { qty: 1n, venues: [quote("sim-a", ASKED, lv([4_000, 1_000]))] };
  const full = (cost: number): RouterExposure =>
    holding([other(1, { gameId: GAME.gameId, teamKey: GAME.home, opponentKey: GAME.away, cost })]);
  assert.equal(codeOf(route(req({ ...dust, exposure: full(300) }))), "exposure_limit");
  assert.equal(codeOf(route(req({ ...dust, exposure: full(299) }))), "route");
  // The same for the day, whose limit names no game.
  const today = [0, 1, 2, 3, 4].map((n) => other(n, { cost: 200, openedAt: T0 }));
  const d = route(req({ ...dust, exposure: holding(today) }));
  assert.match(detail(d, "exposure_limit"), /maximum per day/);
});

void test("N8: a Kelly cap that would bind, or a weekly risk budget, is refused as a limit nothing here checks", () => {
  const p = committedPolicy();
  const after = Date.UTC(2026, 11, 1);
  const withLimits = (over: object): typeof p => ({
    ...p,
    versions: p.versions.map((v) => ({ ...v, limits: { ...v.limits, ...over } })),
  });
  // As committed, neither cap can bind: the position and day limits are at or below them.
  assert.equal(policyLimitsAt(p, after).maxKellyStake, 0.1);
  for (const [k, by] of [
    ["maxKellyStake", "maxPctPerPosition"],
    ["totalKellyBudget", "maxPctPerDay"],
  ] as const) {
    const at = p.versions[0]?.limits[by] ?? 0;
    assert.ok(policyLimitsAt(withLimits({ [k]: at }), after));
    assert.ok(policyLimitsAt(withLimits({ [k]: null }), after));
    for (const bad of [at * 0.99, Number.NaN, "0.5", undefined])
      assert.throws(() => policyLimitsAt(withLimits({ [k]: bad }), after), /cannot check/);
  }
  assert.throws(
    () => policyLimitsAt(withLimits({ weeklyRiskBudgetPct: 0.05 }), after),
    /cannot check/,
  );
});

// ── Checks the mutation run found untested ───────────────────────────────

void test("each intent is for its own leg's contract, venue, size and limit", () => {
  const venues = [quote("sim-a", ASKED, lv([420_000, 60])), quote("sim-b", KX, lv([430_000, 60]))];
  const d = route(req({ venues, exposure: account() }));
  assert.ok(d.kind === "route");
  assert.deepEqual(
    intentsFor(d, "k", true).map((i) => [i.key, i.venueId, i.contractId, i.qty, i.limitPriceMicro]),
    [
      ["k:sim-a", "sim-a", C, 60n, 420_000n],
      ["k:sim-b", "sim-b", "KX-1", 40n, 430_000n],
    ],
  );
});

const AWAY = terms("polymarket", "AW", {}, (s) => ({
  ...s,
  identity: { ...s.identity, outcome: { kind: "winner", teamKey: GAME.away } },
}));

void test("buying the away side counts on the away team: against its team limit, and with what is held of it", () => {
  const buy = (exposure: RouterExposure): RouteDecision =>
    route(req({ contractId: "AW", asked: AWAY, venues: [quote("sim-a", AWAY)], exposure }));
  assert.equal(codeOf(buy(holding([]))), "route");
  // $480 on the away team in another game: the team limit is $500. On the home team it is not touched.
  const elsewhere = (teamKey: string): RouterExposure =>
    holding([
      other(1, { teamKey, cost: 160 }),
      other(2, { teamKey, cost: 160 }),
      other(3, { teamKey, cost: 160 }),
    ]);
  const d = buy(elsewhere(GAME.away));
  assert.equal(codeOf(d), "exposure_limit");
  assert.match(detail(d, "exposure_limit"), /maximum per team \(syn:AWY\)/);
  assert.equal(codeOf(buy(elsewhere(GAME.home))), "route");
  const mine = { contractId: "AW", teamKey: GAME.away, opponentKey: GAME.home, paysOnHome: false };
  assert.equal(codeOf(buy(holding([held({ ...mine, cost: 100, contracts: 300 })]))), "route");
  assert.equal(
    codeOf(buy(holding([held({ ...mine, cost: 180, contracts: 300 })]))),
    "exposure_limit",
  );
});

/** The gate asked directly, for what the router's own checks would stop first. */
const gate = (
  exposure: RouterExposure,
  over: { asked?: ContractTerms; side?: "buy" | "sell"; qty?: bigint; worstMicro?: bigint } = {},
) => {
  const asked = over.asked ?? ASKED;
  const { venue: v, contractId } = asked.spec.identity;
  const listing = { venue: v, contractId };
  return exposureAnswer(
    {
      side: over.side ?? "buy",
      asked,
      legs: [{ listing, qty: over.qty ?? 100n, worstMicro: over.worstMicro ?? 50n * USD }],
      listings: [listing],
    },
    exposure,
    T0,
  );
};

void test("the day and week limits count what was opened in them, the order included; an old position is in neither", () => {
  const five = (openedAt: number, n = 5): ExposurePosition[] =>
    Array.from({ length: n }, (_, k) => other(k, { cost: 195, openedAt }));
  const midnight = Math.floor(T0 / DAY) * DAY;
  assert.match(gate(holding(five(midnight))).detail, /maximum per day/);
  assert.equal(gate(holding(five(midnight - 1))).code, "exposure_ok");
  assert.match(gate(holding(five(T0 - 7 * DAY, 8))).detail, /maximum per week/);
  assert.equal(gate(holding(five(T0 - 7 * DAY - 1, 8))).code, "exposure_ok");
});

void test("a sell counts only what is held of that venue's contract and is not pending", () => {
  const sell = { side: "sell", qty: 100n } as const;
  assert.equal(gate(holding([held({ contracts: 100 })]), sell).code, "exposure_ok");
  assert.equal(gate(holding([held({ contracts: 99 })]), sell).code, "exposure_unknown");
  const pending = [held({ contracts: 60 }), held({ contracts: 60, pending: true })];
  assert.equal(gate(holding(pending), sell).code, "exposure_unknown");
  assert.equal(
    gate(holding([held({ venue: "kalshi", contracts: 100 })]), sell).code,
    "exposure_unknown",
  );
});

void test("what is already held of the contract is counted once with the order, not twice", () => {
  // $120 held and $50 more: $170 of $200 on the position and of $300 on the game. Twice held, $290.
  const e = holding([held({ cost: 120, contracts: 400 })]);
  assert.equal(gate(e).code, "exposure_ok");
  assert.equal(gate(holding([held({ cost: 145, contracts: 400 })])).code, "exposure_ok");
  assert.match(gate(holding([held({ cost: 151, contracts: 400 })])).detail, /maximum per position/);
  // Adding to an old position does not make the old part count as opened today: $900 and $50.
  const today = [0, 1, 2, 3, 4].map((n) => other(n, { cost: 180, openedAt: T0 }));
  assert.equal(gate(holding([held({ cost: 120, contracts: 400 }), ...today])).code, "exposure_ok");
});

void test("the game given must have both of the contract's teams, and the contract must be a moneyline", () => {
  for (const over of [{ home: "x" }, { away: "x" }, { week: "" }, { gameId: "x" }]) {
    const games = new Map([[GAME.gameId, { ...GAME, ...over }]]);
    assert.equal(gate({ ...holding([]), games }).code, "exposure_unknown", JSON.stringify(over));
  }
  const spread = terms("polymarket", C, {}, (s) => ({
    ...s,
    identity: { ...s.identity, marketKind: wrong("spread") },
  }));
  assert.match(gate(holding([]), { asked: spread }).detail, /does not pay on one team winning/);
});

void test("a figure in the check that is not a finite number is a refusal", () => {
  const huge = holding([
    other(1, { cost: 1e308, openedAt: T0 }),
    other(2, { cost: 1e308, openedAt: T0 }),
  ]);
  const a = gate(huge);
  assert.deepEqual([a.ok, a.code], [false, "exposure_unknown"]);
  assert.match(a.detail, /not a number/);
});

/**
 * Run with the policy file read as one whose every version also sets these
 * limits. No caller can give a policy, so the file's text is changed on the way in.
 */
function underPolicy<T>(over: object, run: () => T): T {
  const original = JSON.parse.bind(JSON);
  JSON.parse = (text: string): unknown => {
    const doc = original(text) as { versions?: { limits?: object }[] };
    for (const x of doc.versions ?? []) if (x.limits) Object.assign(x.limits, over);
    return doc;
  };
  try {
    return run();
  } finally {
    JSON.parse = original;
  }
}

void test("the router refuses a buy when equity is under the policy's capital floor, and not at it", () => {
  const at = (equity: number, side: "buy" | "sell" = "buy"): string =>
    underPolicy({ capitalFloorUsd: 10_000 }, () =>
      gate(holding([held({ contracts: 100, cost: 1 })], equity), { side }),
    ).code;
  assert.deepEqual([at(10_000), at(9_999.99)], ["exposure_ok", "exposure_limit"]);
  assert.equal(at(9_999.99, "sell"), "exposure_ok");
});

void test("the capital floor: at the floor the caps are the shares, a cent under it they are zero", () => {
  const p = committedPolicy();
  const l = {
    ...policyLimitsAt(p, T0),
    capitalFloorUsd: 10_000,
  };
  assert.equal(capsOf(l, CASH).position, 200n * USD);
  assert.equal(capsOf(l, CASH - 10_000n).position, 0n);
});

void test("the executor's position limit is exact: an order whose worst case is the last of the room fits, one micro of price more does not", async () => {
  const qty = 640n;
  // The highest price at which 640 contracts still fit $200, fees included.
  let price = 312_500n;
  while (worstBuyMicro(sportsFees(), qty, price) > 200n * USD) price -= 1n;
  const v = venue(manualClock(), { cash: CASH });
  const e = await executor(manualClock(), [v], memoryLog(), loose);
  const rest = { tif: "GTC" as const, qty };
  assert.equal(
    why(await e.submit(intent("over", { ...rest, limitPriceMicro: price + 1n }))),
    "limit:policy_position",
  );
  assert.equal(
    why(await e.submit(intent("fits", { ...rest, limitPriceMicro: price }))),
    "accepted",
  );
});

/** Executor state built by hand: one venue, the policy's capital, and buys with chosen times and fees. */
const FEE_FREE: FeeParams = { ...sportsFees(), takerRate: 0, roundDecimals: 12 };
const history = async (
  buys: readonly { at: number; contractId: string; cost: bigint; fee?: bigint }[],
  now = T0,
) => {
  const clock = manualClock(now);
  const v = venue(clock, { cash: CASH, feeParams: FEE_FREE });
  const events: ExecEvent[] = [
    { type: "baseline", venueId: "sim-a", cashMicro: CASH, positions: {}, cursor: 0, at: 0 },
    ...buys.map(
      ({ at, contractId, cost, fee = 0n }, n): ExecEvent => ({
        type: "fill",
        venueId: "sim-a",
        key: null,
        at,
        fill: {
          fillId: `h${String(n)}`,
          venueOrderId: `h${String(n)}`,
          clientOrderId: "",
          contractId,
          side: "buy",
          qty: cost / 500_000n,
          priceMicro: 500_000n,
          feeMicro: fee,
          liquidity: "taker",
          at,
        },
      }),
    ),
  ];
  const e = await executor(clock, [v], memoryLog(events), loose);
  /** Whether an order that can cost exactly this much is refused, and by what. */
  const costs = async (micro: bigint, contractId = "new"): Promise<string> => {
    // One contract, so that its worst case is its price and the rounding allowance.
    const spare = worstBuyMicro(FEE_FREE, 1n, 500_000n) - 500_000n;
    const o = intent(`${contractId}-${String(micro)}`, {
      contractId,
      tif: "GTC",
      qty: 1n,
      limitPriceMicro: micro - spare,
      validUntil: now + 1_000,
    });
    return why(await e.submit(o));
  };
  return { costs, e };
};
const spread = (total: bigint, at: number): { at: number; contractId: string; cost: bigint }[] =>
  Array.from({ length: 10 }, (_, n) => ({ at, contractId: `h${String(n)}`, cost: total / 10n }));

void test("the day and the week are exact at their boundaries: the last micro of room fits, and midnight and seven days ago are inside", async () => {
  const midnight = Math.floor(T0 / DAY) * DAY;
  const half = 500_000n;
  // All but half a dollar of the day's $1,000 spent at midnight exactly.
  const day = [
    ...spread(995n * USD, midnight),
    { at: midnight, contractId: "z", cost: 4_500_000n },
  ];
  assert.equal(await (await history(day)).costs(half + 1n), "limit:policy_day");
  assert.equal(await (await history(day)).costs(half), "accepted");
  const before = day.map((x) => ({ ...x, at: midnight - 1 }));
  assert.equal(await (await history(before)).costs(half + 1n), "accepted");
  // The same for the week's $1,500, spent seven days ago to the millisecond.
  const weekAgo = T0 - 7 * DAY;
  const week = [
    ...spread(1_495n * USD, weekAgo),
    { at: weekAgo, contractId: "z", cost: 4_500_000n },
  ];
  assert.equal(await (await history(week)).costs(half + 1n), "limit:policy_week");
  assert.equal(await (await history(week)).costs(half), "accepted");
  const older = week.map((x) => ({ ...x, at: weekAgo - 1 }));
  assert.equal(await (await history(older)).costs(half + 1n), "accepted");
  // And for the total of $2,500, whenever it was spent.
  const all = [...spread(2_495n * USD, 0), { at: 0, contractId: "z", cost: 4_500_000n }];
  assert.equal(await (await history(all)).costs(half + 1n), "limit:policy_total");
  assert.equal(await (await history(all)).costs(half), "accepted");
});

void test("fees already paid count: in the day, and in what a position cost, up to a dollar a contract plus the fees", async () => {
  const day = spread(990n * USD, T0).map((x) => ({ ...x, fee: USD }));
  assert.equal(await (await history(day)).costs(500_000n), "limit:policy_day");
  // $190 at 0.50 with $9.80 of fees leaves 20 cents of the position's $200.
  const one = [{ at: 0, contractId: "p", cost: 190n * USD, fee: 9_800_000n }];
  assert.equal(await (await history(one)).costs(200_001n, "p"), "limit:policy_position");
  assert.equal(await (await history(one)).costs(200_000n, "p"), "accepted");
  // Mostly sold: what is left counts at a dollar each, and the fees paid still count.
  const h = await history([{ at: 0, contractId: "p", cost: 190n * USD, fee: 150n * USD }]);
  const sold = intent("s", { contractId: "p", side: "sell", qty: 330n, limitPriceMicro: 1n });
  const s = await h.e.log.readAll();
  const fill = s.find((x) => x.type === "fill");
  assert.ok(fill?.type === "fill" && why(await h.e.submit(sold)) === "accepted");
  const log = memoryLog([
    ...s,
    { ...fill, fill: { ...fill.fill, fillId: "sold", side: "sell", qty: 330n, feeMicro: 0n } },
  ]);
  const v = venue(manualClock(), { cash: CASH, feeParams: FEE_FREE });
  const e = await executor(manualClock(), [v], log, loose);
  // 50 contracts left at a dollar and $150 of fees: all of the $200 is used.
  const more = intent("m", { contractId: "p", tif: "GTC", qty: 1n, limitPriceMicro: 1n });
  assert.equal(why(await e.submit(more)), "limit:policy_position");
});

void test("a policy the executor cannot use refuses every buy, and lets a sell through", async () => {
  // The policy is read once, when the executor is made.
  const v = venue(manualClock(), { cash: CASH, startingPositions: { [C]: 5n } });
  const e = await underPolicy({ maxPctPerVenue: 0.5 }, () =>
    Executor.open({
      clock: manualClock(),
      log: memoryLog(),
      venues: [v],
      venueAllowlist: ["sim-a"],
      limits: LOOSE,
      maxAttempts: 1,
      landingWindowMs: WINDOW,
    }),
  );
  await e.init();
  assert.equal(why(await e.submit(intent("a"))), "limit:policy_unusable");
  assert.equal(v.truth().orders.length, 0);
  const sell = intent("s", { side: "sell", qty: 5n, limitPriceMicro: 300_000n });
  assert.equal(why(await e.submit(sell)), "accepted");
});

void test("after a restart the last usable time comes from the log, so a stop under a broken clock is not logged at zero", async () => {
  const v = venue(manualClock());
  const first = await executor(manualClock(), [v]);
  const e = await executor({ now: () => Number.NaN }, [v], memoryLog(await first.log.readAll()));
  await e.emergencyStop("test");
  assert.equal(e.state().stopped?.at, T0);
});

void test("the executor keeps its own clock and log: replacing the caller's changes nothing", async () => {
  const v = venue(manualClock());
  const log = memoryLog();
  const deps = {
    clock: manualClock(),
    log,
    venues: [v],
    venueAllowlist: ["sim-a"],
    limits: LOOSE,
    maxAttempts: 1,
    landingWindowMs: WINDOW,
  };
  const e = await Executor.open(deps);
  await e.init();
  deps.log = memoryLog();
  deps.clock = manualClock(T0 + DAY);
  assert.equal(why(await e.submit(intent("a"))), "accepted");
  assert.equal(e.log, log);
  assert.ok((await log.readAll()).some((x) => x.type === "fill"));
  assert.deepEqual(await deps.log.readAll(), []);
});

void test("the log refuses a fill quantity above the most there can be, and a fill for an order with an empty key", () => {
  const fill = {
    fillId: "f",
    venueOrderId: "o",
    clientOrderId: "A",
    contractId: C,
    side: "buy",
    qty: 1_000_000_000n,
    priceMicro: 1n,
    feeMicro: 0n,
    liquidity: "taker",
    at: T0,
  } as const;
  const event = { type: "fill", venueId: "v", key: "A", fill, at: T0 } as const;
  assert.ok(copyEvent(event));
  assert.throws(() => copyEvent({ ...event, fill: { ...fill, qty: 1_000_000_001n } }), /refused/);
  assert.throws(() => copyEvent({ ...event, key: "" }), /refused/);
  assert.ok(copyEvent({ ...event, key: null }));
});

// ── The second review ────────────────────────────────────────────────────

/** A log whose writes fail while `down` is set. */
const fullDisk = () => {
  const state = { down: false };
  const log = faultyLog(memoryLog(), {
    before: () => {
      if (state.down) throw new Error("the disk is full");
    },
  });
  return { log, state };
};
const kinds = async (l: ExecLogStore): Promise<string[]> => (await l.readAll()).map((x) => x.type);

void test("R1: a stop the log refused is written by a later stop call, and reported until then", async () => {
  const { log, state } = fullDisk();
  const v = venue(manualClock());
  const e = await executor(manualClock(), [v], log);
  state.down = true;
  for (let n = 0; n < 2; n++) {
    const r = await e.emergencyStop("halt");
    assert.deepEqual(
      [r.unconfirmed, r.reason, e.stopped],
      [["log:stop_not_recorded"], "halt", true],
    );
  }
  assert.ok(!(await kinds(log)).includes("stop"));
  state.down = false;
  assert.deepEqual((await e.emergencyStop("another reason")).unconfirmed, []);
  await e.emergencyStop("halt");
  assert.deepEqual(
    (await log.readAll()).filter((x) => x.type === "stop"),
    [{ type: "stop", reason: "halt", at: T0 }],
  );
  assert.deepEqual(e.state(), fold(await log.readAll()));
  const next = await executor(manualClock(), [v], memoryLog(await log.readAll()));
  assert.equal(why(await next.submit(intent("z"))), "emergency_stop");
  assert.equal(v.truth().orders.length, 0);
});

void test("R1: a stop the log refused is written before the next event of any other kind", async () => {
  const { log, state } = fullDisk();
  const v = venue(manualClock());
  const e = await executor(manualClock(), [v], log);
  state.down = true;
  await e.emergencyStop("halt");
  await assert.rejects(e.submit(intent("a")), /disk is full/);
  assert.ok(e.stopped);
  state.down = false;
  assert.equal(why(await e.submit(intent("b"))), "emergency_stop");
  assert.deepEqual(await kinds(log), ["baseline", "stop", "blocked"]);
  assert.deepEqual((await e.emergencyStop("halt")).unconfirmed, []);
  assert.deepEqual(await kinds(log), ["baseline", "stop", "blocked"]);
});

void test("R3: a quote's expiry and age are judged by the router's clock, not by the decision time given", () => {
  const at = (late: number, over: Partial<RouterVenueInput["quote"]>): string => {
    const d = routeAt(req({ venues: [quote("sim-a", ASKED, undefined, over)] }), {
      now: () => T0 + late,
    });
    return d.kind === "route" ? "route" : (d.reasons.find((r) => r.stage === "quote")?.code ?? "");
  };
  assert.equal(at(1_500, { expiresAt: T0 + 1 }), "quote_expired");
  assert.equal(at(1_500, { expiresAt: T0 + 1_500 }), "quote_expired");
  assert.equal(at(1_500, { expiresAt: T0 + 1_501 }), "route");
  // Dated after the decision time is dated in the future, although the clock has reached it.
  assert.equal(at(1_500, { quotedAt: T0 + 1 }), "quote_from_future");
  assert.equal(at(1_500, { quotedAt: T0 }), "route");
  // Within the age at the decision time, over it by the clock.
  assert.equal(at(1_500, { quotedAt: T0 - 501 }), "quote_stale");
  assert.equal(at(1_500, { quotedAt: T0 - 500 }), "route");
});

void test("the policy version, day and week are those of the router's clock, not of an old decision time", () => {
  // Ten years back no policy version was in force: read at that time, no limit could be found.
  const TEN_YEARS = 10 * 365 * 86_400_000;
  const old = T0 - TEN_YEARS;
  const r = req({
    now: old,
    maxQuoteAgeMs: 2 * TEN_YEARS,
    venues: [quote("sim-a", ASKED, undefined, { quotedAt: old, expiresAt: T0 + 60_000 })],
  });
  assert.equal(routeAt(r, { now: () => old }).kind, "no_trade");
  const d = routeAt(r, { now: () => T0 });
  assert.equal(d.kind, "route", JSON.stringify(d.reasons));
});

void test("R5: cash on a venue no order may be sent to raises no limit; what is spent and held there still counts", async () => {
  const clock = manualClock();
  const a = venue(clock, { cash: CASH });
  const rich = venue(clock, { venueId: "rich", cash: 1_000_000n * USD });
  for (const v of [a, rich]) v.setBook(C, [], deep(300_000));
  const on = (venueAllowlist: string[], log = memoryLog()) =>
    executor(clock, [a, rich], log, { ...loose, venueAllowlist });
  const buy = (venueId: string, qty: bigint) => ({ venueId, qty, limitPriceMicro: 300_000n });
  const e = await on(["sim-a"]);
  assert.equal(why(await e.submit(intent("over", buy("sim-a", 666n)))), "limit:policy_position");
  assert.equal(why(await e.submit(intent("fits", buy("sim-a", 600n)))), "accepted");
  // Bought on the other venue while it was allowed: it still counts once only the first one is.
  const f = await on(["sim-a", "rich"]);
  assert.equal(why(await f.submit(intent("r", buy("rich", 600n)))), "accepted");
  const g = await on(["sim-a"], memoryLog(await f.log.readAll()));
  assert.equal(why(await g.submit(intent("s", buy("sim-a", 60n)))), "limit:policy_position");
});

void test("R5: a refused order does not fix the capital: a venue recorded after it still counts", async () => {
  const clock = manualClock();
  const a = venue(clock, { cash: CASH });
  const e = await executor(clock, [a], memoryLog(), loose);
  assert.equal(why(await e.submit(intent("no", { qty: 10_000n }))), "limit:policy_position");
  const b = venue(clock, { venueId: "sim-b", cash: CASH });
  const f = await executor(clock, [a, b], memoryLog(await e.log.readAll()), loose);
  assert.deepEqual(
    [...f.state().baselines.values()].map((x) => x.isCapital),
    [true, true],
  );
});

void test("the worst case covers an order filled one contract at a time, each fee rounded up on its own", () => {
  let closest = 1n << 60n;
  for (const roundDecimals of [2, 3, 4, 5]) {
    const p: FeeParams = { ...sportsFees(), roundDecimals };
    for (let x = 1_000n; x <= 500_000n; x += 137n) {
      const slack = worstBuyMicro(p, 1_000n, x) - 1_000n * (x + feeMicro(p, 1n, x, "taker"));
      assert.ok(slack >= 0n, `${String(roundDecimals)} decimals at ${String(x)}`);
      if (roundDecimals === 2 && slack < closest) closest = slack;
    }
  }
  // At two decimals the allowance is five dollars: some price uses nearly all of it.
  assert.ok(closest < 100_000n, String(closest));
});

void test("the caller's own contract limit counts a holding on a venue that is not allowlisted", async () => {
  const clock = manualClock();
  const a = venue(clock, { startingPositions: { [C]: 7n } });
  const b = venue(clock, { venueId: "sim-b" });
  const e = await executor(clock, [a, b], memoryLog(), {
    limits: { ...LOOSE, maxPositionContracts: 10n },
    venueAllowlist: ["sim-b"],
  });
  const buy = (key: string, qty: bigint) => e.submit(intent(key, { venueId: "sim-b", qty }));
  assert.equal(why(await buy("a", 4n)), "limit:max_position");
  assert.equal(why(await buy("b", 3n)), "accepted");
});

void test("a fill dated ahead by the venue's clock counts until that day is over: it blocks buying, it never makes room", async () => {
  const clock = manualClock();
  const v = venue({ now: () => clock.now() + DAY }, { cash: CASH });
  const e = await executor(clock, [v], memoryLog(), loose);
  const buy = (contractId: string) => {
    v.setBook(contractId, [], deep(300_000));
    const at = { contractId, qty: 600n, limitPriceMicro: 300_000n, validUntil: clock.now() + 1 };
    return e.submit(intent(contractId, at));
  };
  for (const c of ["a", "b", "c", "d", "e"]) assert.equal(why(await buy(c)), "accepted");
  assert.equal(why(await buy("f")), "limit:policy_day");
  clock.advance(DAY);
  assert.equal(why(await buy("g")), "limit:policy_day");
  clock.advance(DAY);
  assert.equal(why(await buy("h")), "accepted");
});
