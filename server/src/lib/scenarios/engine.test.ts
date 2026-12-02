import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { costModel } from "../costs/model.ts";
import { fileVersions } from "../costs/schedule.ts";
import { evaluate } from "../ev/evaluate.ts";
import { AS_OF, inputs, samplesBetween } from "../ev/evaluate-fake.ts";
import { paperPortfolio } from "../sizing/portfolio.ts";
import { settings } from "../sizing/size-fake.ts";
import { opportunityOf } from "../sizing/size-read.ts";
import { sizeOne } from "../sizing/size.ts";
import { applyOverrides, type ScenarioContext } from "./apply.ts";
import { BASE, runScenario } from "./engine.ts";
import type { Overrides } from "./schema.ts";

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
// the fake book: bid 0.40 × 5; asks 0.42 × 3 and 0.45 × 7; minimum order 5; the contract pays on the home team
const ctx = (over: Partial<ScenarioContext> = {}): ScenarioContext => ({
  inputs: inputs({
    size: 5,
    costs,
    priceRisk: null,
    reliability: { fragileShare: 0, refillShare: 1 },
    probability: signal(0.6, 0.66),
  }),
  consensus,
  info: null,
  nextFeesAt: null,
  ...over,
});
const run = (o: Overrides, c = ctx()) =>
  runScenario(c, { id: "test", version: 1, overrides: o }, pf, v);

void describe("the scenario engine (Task 019)", () => {
  void it("the base scenario is the live result exactly: same inputs, same EV, same size", () => {
    const c = ctx();
    assert.equal(applyOverrides(c, {}).book, c.inputs.book);
    assert.equal(applyOverrides(c, {}).probability, c.inputs.probability);
    const base = runScenario(c, BASE, pf, v);
    const live = sizeOne(opportunityOf(c.inputs), pf, v);
    const ev = evaluate({ ...c.inputs, size: Math.max(live.contracts, 5) });
    assert.ok(ev.evaluable && ev.netEv);
    assert.deepEqual(
      [
        base.recommendedContracts,
        base.recommendedDollars,
        base.bindingLimit,
        base.netEvPerContract,
        base.netEvInterval,
        base.label,
        base.payoutProbability,
      ],
      [
        live.contracts,
        live.dollars,
        live.bindingLimit,
        ev.netEv.perContract,
        [ev.netEv.interval.low, ev.netEv.interval.high],
        ev.label,
        ev.payout.probability,
      ],
    );
    assert.deepEqual([base.hypothetical, base.scenario.id, base.baseAsOf], [false, "base", AS_OF]);
  });
  void it("the price moves 3¢ against us: every level is 3¢ higher and net EV falls by about 3¢", () => {
    const c = ctx();
    const moved = applyOverrides(c, { price_shift_cents: 3 });
    assert.deepEqual(
      [moved.book?.bids, moved.book?.asks],
      [
        [["0.43", "5"]],
        [
          ["0.45", "3"],
          ["0.48", "7"],
        ],
      ],
    );
    assert.deepEqual(c.inputs.book?.asks, [
      ["0.42", "3"],
      ["0.45", "7"],
    ]);
    const [base, s] = [run({}), run({ price_shift_cents: 3 })];
    const drop = (base.netEvPerContract ?? 0) - (s.netEvPerContract ?? 0);
    assert.ok(drop > 0.029 && drop < 0.032, String(drop));
    assert.equal(s.hypothetical, true);
  });
  void it("depth halves: sizes halve; depth to zero leaves nothing to trade, and no size", () => {
    assert.deepEqual(applyOverrides(ctx(), { depth_multiplier: 0.5 }).book?.asks, [
      ["0.42", "1.5"],
      ["0.45", "3.5"],
    ]);
    const gone = run({ depth_multiplier: 0 });
    assert.deepEqual(
      [gone.evaluable, gone.recommendedContracts, gone.liquidityLabel],
      [false, 0, "not tradeable"],
    );
  });
  void it("the spread widens to 6¢: the bid falls and the asks rise by 2¢ each", () => {
    const b = applyOverrides(ctx(), { spread_widen_to: 0.06 }).book;
    assert.deepEqual(
      [b?.bids, b?.asks],
      [
        [["0.38", "5"]],
        [
          ["0.44", "3"],
          ["0.47", "7"],
        ],
      ],
    );
    assert.deepEqual(applyOverrides(ctx(), { spread_widen_to: 0.01 }).book?.asks, [
      ["0.42", "3"],
      ["0.45", "7"],
    ]);
  });
  void it("the market is right: the probability becomes the consensus, so nothing is sized", () => {
    const s = run({ probability_source: "consensus" });
    assert.deepEqual([s.label, s.recommendedContracts], ["no approved signal", 0]);
    assert.ok((s.payoutProbability ?? 1) < 0.45);
  });
  void it("the probability set outright, or shifted in log-odds, moves the signal's samples with it", () => {
    const set = applyOverrides(ctx(), { p_home_set: 0.5 }).probability;
    assert.ok(set && set.source === "signal");
    assert.equal(set.pHome, 0.5);
    assert.ok(
      Math.abs((set.samples.at(0) ?? 0) - 0.4674) < 0.001 &&
        Math.abs((set.samples.at(-1) ?? 0) - 0.5326) < 0.001,
    );
    const shifted = applyOverrides(ctx(), { p_home_logit_shift: -0.5 }).probability;
    // logit(0.63) − 0.5 = 0.0322 → 0.508
    assert.ok(Math.abs((shifted?.pHome ?? 0) - 0.508) < 0.001);
  });
  void it("a low percentile of the payout distribution becomes the scenario's central probability", () => {
    const base = evaluate(ctx().inputs);
    assert.ok(base.evaluable);
    const s = run({ payout_percentile: 10 });
    assert.ok(
      Math.abs((s.payoutProbability ?? 0) - base.payout.uncertainty.intervals["80"][0]) < 0.001,
    );
    assert.ok((s.payoutProbability ?? 1) < (run({ payout_percentile: 25 }).payoutProbability ?? 0));
  });
  void it("a player's status goes through the information model: the QB out lowers the home probability", () => {
    const info = {
      id: "test-model",
      shift: (team: string, _p: string | null, st: string) =>
        team === "nfl:BUF" && st === "out" ? -0.6 : 0,
    };
    const s = run({ qb_status: { "nfl:BUF": "out" } }, ctx({ info }));
    assert.ok((s.payoutProbability ?? 1) < (run({}).payoutProbability ?? 0) - 0.1);
    assert.equal(s.sources.informationModel, "test-model");
  });
  void it("the next fee schedule: costs are asked as of its start, and the model id says so", () => {
    const higher = fileVersions("polymarket");
    const last = higher.at(-1);
    assert.ok(last);
    const next = {
      ...last,
      version: 9,
      validFrom: AS_OF + 86_400_000,
      feeTypes: {
        sports_fees_v3: { ...(last.feeTypes["sports_fees_v3"] ?? ({} as never)), takerRate: 0.1 },
      },
    };
    const model = costModel(() => [...higher, next]);
    const c = ctx({ nextFeesAt: next.validFrom });
    c.inputs = { ...c.inputs, costs: model };
    const [now, later] = [run({}, c), run({ fee_schedule: "next" }, c)];
    assert.ok((later.netEvPerContract ?? 0) < (now.netEvPerContract ?? 0) - 0.01);
    assert.equal(later.sources.costModel, "costs-016/1+next-fees");
  });
  void it("contract outcomes, with their P&L: a void loses only the fees; a tie pays what the spec says", () => {
    const voided = run({ contract_outcome: "void" });
    assert.ok(voided.outcome && voided.outcome.pnlUsd !== null);
    assert.ok(
      voided.outcome.pnlUsd < 0 && voided.outcome.pnlUsd > -0.15 * voided.outcome.contracts,
    );
    const tie = run({ contract_outcome: "tie" });
    assert.match(tie.outcome?.rule ?? "", /^tie: (pays|the contract voids)/);
  });
});
