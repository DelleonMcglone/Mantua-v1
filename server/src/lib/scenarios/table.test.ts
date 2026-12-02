import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { costModel } from "../costs/model.ts";
import { fileVersions } from "../costs/schedule.ts";
import { evaluate } from "../ev/evaluate.ts";
import { AS_OF, inputs, samplesBetween } from "../ev/evaluate-fake.ts";
import { paperPortfolio } from "../sizing/portfolio.ts";
import { settings } from "../sizing/size-fake.ts";
import type { ScenarioContext } from "./apply.ts";
import { backCheck, NO_CASES_TODAY } from "./backcheck.ts";
import { validateOverrides } from "./schema.ts";
import { AWAY, HOME } from "./payout-rule-fake.ts";
import { ENUMERATE_UP_TO, INDEPENDENCE_FLAG, slatePnl, slateScenarios } from "./slate-pnl.ts";
import { standardScenarios, type StandardExtras } from "./standard.ts";
import { scenarioTable } from "./table.ts";

const costs = costModel(fileVersions);
const pf = paperPortfolio(10_000);
const v = settings();
const signal = (lo: number, hi: number) => ({
  source: "signal" as const,
  signal: "s",
  version: "1",
  pHome: (lo + hi) / 2,
  samples: samplesBetween(lo, hi),
  evidence: true,
  asOf: AS_OF - 1,
});
const consensus = {
  source: "consensus" as const,
  pHome: 0.44,
  asOf: AS_OF - 60_000,
  books: 5,
  bookProbs: [0.43, 0.44, 0.44, 0.45, 0.44],
};
const ctx = (
  probability: ReturnType<typeof signal> | typeof consensus,
  over: Partial<ScenarioContext> = {},
): ScenarioContext => ({
  inputs: inputs({
    size: 5,
    costs,
    priceRisk: null,
    reliability: { fragileShare: 0, refillShare: 1 },
    probability,
  }),
  consensus,
  info: null,
  nextFeesAt: null,
  ...over,
});
const extras = (over: Partial<StandardExtras> = {}): StandardExtras => ({
  spreadHigh: 0.03,
  slippageHighCents: 2,
  uncertainPlayers: [],
  bearishModelPHome: null,
  ...over,
});
const table = (c: ScenarioContext, x = extras()) =>
  scenarioTable(c, standardScenarios(c, evaluate(c.inputs), x), pf, v);

void describe("the standard scenario set (Task 019)", () => {
  void it("every kind is run or skipped with a reason; nothing is left out silently", () => {
    const c = ctx(signal(0.6, 0.66));
    const set = standardScenarios(c, evaluate(c.inputs), extras());
    assert.deepEqual(
      set.run.map((s) => s.id),
      [
        "market-is-right",
        "low-percentile",
        "price-plus-1c",
        "price-plus-3c",
        "price-plus-5c",
        "depth-halved",
        "spread-at-recent-high",
        "slippage-high",
        "contract-tie",
        "contract-postponed",
        "contract-void",
      ],
    );
    assert.deepEqual(
      set.skipped.map((s) => s.id),
      ["information", "most-bearish-model", "next-fee-schedule"],
    );
    assert.deepEqual(
      set.run.filter((s) => s.likely).map((s) => s.id),
      ["price-plus-1c", "spread-at-recent-high", "slippage-high"],
    );
  });
  void it("the consensus has no information or market-is-right scenario, and says why", () => {
    const c = ctx(consensus);
    const set = standardScenarios(
      c,
      evaluate(c.inputs),
      extras({ spreadHigh: null, slippageHighCents: null }),
    );
    assert.match(
      set.skipped.find((s) => s.id === "information")?.reason ?? "",
      /^the market consensus prices player status itself/,
    );
    assert.equal(
      set.skipped.find((s) => s.id === "market-is-right")?.reason,
      "the probability is already the market consensus",
    );
    assert.ok(
      set.skipped.some((s) => s.id === "slippage-high") &&
        set.skipped.some((s) => s.id === "spread-at-recent-high"),
    );
  });
  void it("several uncertain players on one team: each resolved each way", () => {
    const info = { id: "m", shift: () => -0.1 };
    const c = ctx(signal(0.6, 0.66), { info });
    const x = extras({
      uncertainPlayers: [
        { team: "nfl:BUF", player: "Josh Allen", qb: true },
        { team: "nfl:BUF", player: "Dion Dawkins", qb: false },
      ],
    });
    const ids = standardScenarios(c, evaluate(c.inputs), x)
      .run.filter((s) => s.kind === "information")
      .map((s) => s.id);
    assert.deepEqual(ids, [
      "josh-allen-plays",
      "josh-allen-out",
      "dion-dawkins-plays",
      "dion-dawkins-out",
    ]);
  });
});

void describe("the scenario table: flips, break-evens, robustness", () => {
  void it("a wide edge is robust: net EV stays positive under every information, price and cost scenario", () => {
    const t = table(ctx(signal(0.6, 0.66)));
    assert.equal(t.robustness.label, "robust");
    assert.ok(
      t.flips.some(
        (f) =>
          f.scenario === "market-is-right" && f.what[0] === "label: positive → no approved signal",
      ),
    );
    assert.equal(t.rows.length, 11);
  });
  void it("a thin edge is fragile when a LIKELY scenario flips it, and the scenario is named", () => {
    const t = table(ctx(signal(0.45, 0.47)));
    assert.ok((t.base.netEvPerContract ?? 0) > 0);
    assert.equal(t.robustness.label, "fragile");
    assert.match(
      t.robustness.why,
      /^a likely scenario flips it: (price-plus-1c|spread-at-recent-high|slippage-high)/,
    );
  });
  void it("an edge only an unlikely scenario breaks is mixed, never robust", () => {
    const t = table(ctx(signal(0.47, 0.5)), extras({ spreadHigh: 0.02, slippageHighCents: 0.5 }));
    assert.equal(t.robustness.label, "mixed");
    assert.match(t.robustness.why, /price-plus-5c/);
  });
  void it("a base that is not positive has no robustness to lose", () => {
    const t = table(ctx(consensus));
    assert.deepEqual([t.robustness.label, t.breakEven.priceMoveCents], ["not applicable", null]);
  });
  void it("break-evens are the pipeline's own: at that price move, and at that probability, net EV is zero", () => {
    const c = ctx(signal(0.47, 0.5));
    const t = table(c);
    assert.ok(t.breakEven.priceMoveCents !== null && t.breakEven.probabilityShift !== null);
    const at = evaluate({
      ...c.inputs,
      book: {
        ...c.inputs.book,
        bids: [["0.40", "5"]],
        asks: [
          [String(0.42 + t.breakEven.priceMoveCents / 100), "3"],
          [String(0.45 + t.breakEven.priceMoveCents / 100), "7"],
        ],
        receivedAt: AS_OF - 30_000,
        venueTs: AS_OF - 31_000,
        stale: false,
        staleReasons: [],
      },
    });
    assert.ok(at.evaluable && at.netEv && Math.abs(at.netEv.perContract) < 0.002);
    assert.ok(t.breakEven.priceMoveCents > 3 && t.breakEven.priceMoveCents < 5);
    assert.ok(t.breakEven.probabilityShift < 0 && t.breakEven.probabilityShift > -0.06);
  });
  void it("an information scenario that flips the decision: fragile, and waiting for inactives resolves it", () => {
    const info = {
      id: "m",
      shift: (_t: string, _p: string | null, st: string) => (st === "out" ? -0.6 : 0),
    };
    const t = table(
      ctx(signal(0.47, 0.5), { info }),
      extras({ uncertainPlayers: [{ team: "nfl:BUF", player: "Josh Allen", qb: true }] }),
    );
    assert.equal(t.robustness.label, "fragile");
    assert.match(t.robustness.why, /josh-allen-out/);
    assert.match(
      t.wait ?? "",
      /^josh-allen-out would change the decision, and that information arrives at inactives/,
    );
  });
});

void describe("override validation", () => {
  const vc = {
    teams: ["nfl:BUF", "nfl:MIA"],
    roster: { "nfl:BUF": ["Josh Allen"] },
    hasInformationModel: true,
    hasConsensus: true,
    hasNextFees: false,
  };
  void it("valid overrides pass; unknown fields and impossible values are rejected with a clear error", () => {
    assert.deepEqual(
      validateOverrides({ qb_status: { "nfl:BUF": "out" }, price_shift_cents: 4 }, vc),
      [],
    );
    assert.deepEqual(validateOverrides({ price_shift: 3 }, vc), ["unknown field: price_shift"]);
    assert.deepEqual(validateOverrides({ p_home_set: 1.2 }, vc), [
      "p_home_set: a probability must be strictly between 0 and 1",
    ]);
    assert.deepEqual(validateOverrides({ depth_multiplier: -1 }, vc), [
      "depth_multiplier: must be between 0 and 10",
    ]);
    assert.deepEqual(validateOverrides([], vc), ["overrides must be an object"]);
  });
  void it("a team not in the game, a player not on the roster, and a status with no model to translate it", () => {
    assert.deepEqual(validateOverrides({ qb_status: { "nfl:PHI": "out" } }, vc), [
      "qb_status: nfl:PHI is not a team in this game",
    ]);
    assert.deepEqual(validateOverrides({ player_status: { "nfl:BUF:Jalen Hurts": "out" } }, vc), [
      "player_status: Jalen Hurts is not on the nfl:BUF roster",
    ]);
    assert.match(
      validateOverrides(
        { qb_status: { "nfl:BUF": "out" } },
        { ...vc, hasInformationModel: false },
      )[0] ?? "",
      /^qb_status: no information model translates a player's status/,
    );
    assert.deepEqual(validateOverrides({ qb_status: { "nfl:BUF": "injured" } }, vc), [
      'qb_status: must map names to "out" or "plays"',
    ]);
  });
  void it("overrides that conflict, and ones the context cannot honour", () => {
    assert.match(
      validateOverrides({ p_home_set: 0.5, p_home_logit_shift: 0.2 }, vc)[0] ?? "",
      /^conflicting overrides: p_home_set fixes the probability/,
    );
    assert.deepEqual(validateOverrides({ fee_schedule: "next" }, vc), [
      "fee_schedule: no later fee schedule version has been announced",
    ]);
    assert.deepEqual(
      validateOverrides({ probability_source: "consensus" }, { ...vc, hasConsensus: false }),
      ["probability_source: no market consensus at as_of"],
    );
  });
});

void describe("slate P&L across joint game outcomes", () => {
  const pos = (gameId: string, paysOnHome: boolean, price: number) => ({
    gameId,
    paysOnHome,
    contracts: 100,
    price,
    notRefunded: 0.01,
    rule: paysOnHome ? HOME : AWAY,
  });
  const two = [pos("g1", true, 0.5), pos("g2", false, 0.4)];
  const games = [
    { gameId: "g1", pHome: 0.6 },
    { gameId: "g2", pHome: 0.5 },
  ];
  void it("two games by enumeration, hand-computed with each contract's payout (Task 013): expected +19.97, P(loss) 0.2017, worst −90", () => {
    // t = 8/2383 ties, paying half. g1 (home @ 0.5, P(home | decided) 0.6): +50 at 0.6(1−t), 0 at t, −50 at 0.4(1−t).
    // g2 (away @ 0.4, 0.5): +60 at 0.5(1−t), +10 at t, −40 at 0.5(1−t). Nine joint outcomes.
    // E = 100 × (payout − price) per game = 9.966 + 10.0; a loss is g1 −50 unless g2 +60, or a g1 tie with g2 −40.
    const r = slatePnl(two, games);
    assert.deepEqual(
      [
        r.method,
        r.outcomes,
        r.expectedPnl,
        r.probabilityOfLoss,
        r.worstCase,
        r.badWeek,
        r.median,
        r.best,
      ],
      ["enumerated", 9, 19.97, 0.2017, -90, -90, 10, 110],
    );
    assert.deepEqual(r.flags, [INDEPENDENCE_FLAG]);
  });
  void it("simulation (seeded) agrees with enumeration on a small slate", () => {
    const [e, s] = [slatePnl(two, games), slatePnl(two, games, true)];
    assert.equal(s.method, "simulated");
    assert.ok(
      Math.abs(s.expectedPnl - e.expectedPnl) < 2 &&
        Math.abs(s.probabilityOfLoss - e.probabilityOfLoss) < 0.01,
    );
    assert.deepEqual([s.worstCase, s.best], [e.worstCase, e.best]);
    assert.deepEqual(slatePnl(two, games, true), s);
  });
  void it("positions on both sides of one game: one of them pays in every outcome", () => {
    const r = slatePnl([pos("g1", true, 0.5), pos("g1", false, 0.45)], games);
    assert.deepEqual([r.games, r.probabilityOfLoss, r.worstCase, r.best], [1, 0, 5, 5]);
  });
  void it("a very large slate is simulated, and stays fast", () => {
    const many = Array.from({ length: ENUMERATE_UP_TO + 4 }, (_, k) => ({
      gameId: `g${String(k)}`,
      pHome: 0.55,
    }));
    const r = slatePnl(
      many.map((g) => pos(g.gameId, true, 0.5)),
      many,
    );
    assert.deepEqual([r.method, r.games], ["simulated", 16]);
    assert.ok(r.expectedPnl > 0);
  });
  void it("slate scenarios: the model wrong on every game, and every price 3¢ worse", () => {
    const s = slateScenarios(two, games, { g1: 0.5, g2: 0.6 });
    assert.deepEqual(
      s.map((x) => x.id),
      ["base", "model-wrong-on-every-game", "all-prices-plus-3c"],
    );
    // at the market's 0.5 and 0.6: g1's payout is 0.5 → 0; g2's away payout is 0.4(1−t) + t/2 = 0.4 + 0.1t → +0.03
    // +3¢ costs 6 on 200 contracts
    assert.deepEqual([s[1]?.expectedPnl, s[2]?.expectedPnl], [0.03, 13.97]);
  });
  void it("no positions: nothing to lose", () => {
    assert.deepEqual(
      [slatePnl([], games).expectedPnl, slatePnl([], games).probabilityOfLoss],
      [0, 0],
    );
  });
});

void describe("the engine has no EV, cost or sizing math of its own, and writes nowhere", () => {
  void it("no scenario source file prices, sizes, or touches a live store (saved scenario definitions aside)", () => {
    const dir = new URL("./", import.meta.url);
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
    assert.ok(files.length >= 6);
    for (const f of files) {
      const src = readFileSync(new URL(f, dir), "utf8");
      for (const banned of ["kellyStake", "evAtFill", "walkBook", "fillFee", "orderFee", "capsFor"])
        assert.ok(!src.includes(banned), `${f} uses ${banned}`);
      if (f !== "saved.ts")
        for (const write of [".insert(", ".update(", ".delete(", "pgSink", "writeFileSync"])
          assert.ok(!src.includes(write), `${f} writes: ${write}`);
    }
  });
});

void describe("back-check of information scenarios against the closing market", () => {
  void it("predicted against actual shift: mean error, mean absolute error, and how often the direction matched", () => {
    const r = backCheck([
      { gameId: "g1", player: "A", predictedShift: -0.4, marketShift: -0.3 },
      { gameId: "g2", player: "B", predictedShift: -0.2, marketShift: -0.4 },
      { gameId: "g3", player: "C", predictedShift: 0.1, marketShift: -0.1 },
    ]);
    // errors −0.1, +0.2, +0.2 → mean 0.1, mean absolute 0.1667; two of three in the market's direction
    assert.deepEqual([r.n, r.meanError, r.meanAbsError, r.sameDirection], [3, 0.1, 0.1667, 0.6667]);
  });
  void it("no cases is said with its reason, not reported as zero error", () => {
    const r = backCheck([], NO_CASES_TODAY);
    assert.deepEqual([r.n, r.meanError], [0, null]);
    assert.match(r.note ?? "", /^no information model is wired/);
  });
});
