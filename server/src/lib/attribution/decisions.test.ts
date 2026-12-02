import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seededRandom } from "../calibration/random.ts";
import { micro, num } from "../pnl/dec.ts";
import { parts } from "../pnl/parts.ts";
import type { ScoredCall } from "../trade-quality/track.ts";
import { A1, call, trade } from "./attribution-fake.ts";
import { benchmarks, predictedCosts } from "./benchmarks.ts";
import { byCallType, selection, sizing } from "./decisions.ts";
import { processGrade } from "./grade.ts";
import { attribute } from "./identity.ts";
import { clvSignificance, evCalibration, realizedVsExpected, sampleSizeNeeded } from "./skill.ts";
import type { Trade } from "./types.ts";

const scored = (over: Partial<ScoredCall>): ScoredCall => ({
  call: "Actionable",
  predicted: 0.04,
  realized: 0.2,
  callId: 99,
  contracts: 50,
  at: A1.closedAt,
  ...over,
});

void describe("decisions and benchmarks (Task 025)", () => {
  void it("selection: the trades taken against every Actionable and every positive-EV call", () => {
    // A1 made 19.1 on 100: 0.191 per contract. The calls: 0.2, −0.1 Actionable; 0.3 a Pass with positive EV
    const calls = [
      scored({ realized: 0.2 }),
      scored({ realized: -0.1 }),
      scored({ call: "Pass", predicted: 0.01, realized: 0.3 }),
    ];
    const s = selection([A1], calls);
    assert.deepEqual(
      [
        s.taken.meanPerContract,
        s.allActionable.meanPerContract,
        s.allPositiveEv.meanPerContract,
        s.vsActionable,
        s.vsPositiveEv,
      ],
      [0.191, 0.05, 0.1333, 0.141, 0.0577],
    );
  });
  void it("sizing: against a flat stake and against Task 018's recommendation", () => {
    // flat stake 1% of 10,000 = 100 dollars at 0.50 = 200 contracts. Traded 100 at 0.191: (100 − 200) × 0.191 = −19.1
    const s = sizing([A1], 10_000);
    assert.deepEqual(
      [s.flatStakeUsd, s.vsFlat, s.vsRecommended, s.tradesNotAtRecommended],
      [100, -19.1, 0, 0],
    );
    const bigger = sizing([{ ...A1, entry: call({ recommendedContracts: 60 }) }], 10_000);
    // 40 more than recommended at 0.191 each
    assert.deepEqual([bigger.vsRecommended, bigger.tradesNotAtRecommended], [7.64, 1]);
  });
  void it("call type: Actionable, against the call, unattributed, and the Actionable calls not taken", () => {
    const against = trade(
      { q: 10, proceeds: 0, cost: 5, fees: 0.1, execution: 0.2 },
      { entry: call({ callId: 8, call: "Pass" }) },
    );
    const outside = trade(
      { q: 10, proceeds: 10, cost: 5, fees: 0.1, execution: 0 },
      { entry: null },
    );
    const c = byCallType(
      [A1, against, outside],
      [scored({ callId: 7 }), scored({ callId: 50, realized: -0.1, contracts: 30 })],
    );
    assert.deepEqual(
      [
        c.actionable.n,
        c.actionable.realized,
        c.againstTheCall.n,
        c.againstTheCall.realized,
        c.unattributed.n,
      ],
      [1, 19.1, 1, -5.1, 1],
    );
    // call 7 was traded; call 50 was not: −0.1 × 30 = −3
    assert.deepEqual([c.missedActionable.n, c.missedActionable.wouldHaveMade], [1, -3]);
  });
  void it("benchmarks: the trades, market only, flat stake and all Actionable calls, cumulative", () => {
    const b = benchmarks([A1], [scored({ realized: 0.2, contracts: 50 })], 10_000);
    // market only: −(0.512 − 0.48) × 100 = −3.2. Flat stake: 200 × 0.191 = 38.2. All Actionable: 0.2 × 50 = 10
    assert.deepEqual(
      [
        b.trades.at(-1)?.cumulative,
        b.marketOnly.at(-1)?.cumulative,
        b.flatStake.at(-1)?.cumulative,
        b.allActionable.at(-1)?.cumulative,
      ],
      [19.1, -3.2, 38.2, 10],
    );
    assert.equal(num(predictedCosts(A1)), 3.2);
  });
});

void describe("the process grade, apart from the outcome (Task 025)", () => {
  const grade = (t: Trade) => processGrade(t, attribute(t), 0.01);
  void it("each rule, and a winner with a poor process and a loser with a good one", () => {
    // A1 settled: every check passes
    assert.deepEqual(
      [grade({ ...A1, kind: "settlement" }).grade, grade({ ...A1, kind: "settlement" }).why],
      ["A", "met the call rules, the limits, the cost prediction and the plan"],
    );
    // a sale with no thesis: the plan check does not apply
    assert.deepEqual(grade(A1).checks?.plan, "n/a");
    assert.equal(
      grade({ ...A1, thesis: { id: 1, reviewLabel: null, invalidatedBefore: false } }).checks?.plan,
      "fail",
    );
    assert.equal(
      grade({ ...A1, thesis: { id: 1, reviewLabel: null, invalidatedBefore: true } }).checks?.plan,
      "pass",
    );
    // the winner A1 traded against a Pass, at twice the size, with a fill 2¢ worse than predicted: D
    const poor: Trade = {
      ...trade({ q: 100, proceeds: 70, cost: 52, fees: 0.9, execution: 4 }),
      entry: call({ call: "Pass", recommendedContracts: 50 }),
      thesis: { id: 1, reviewLabel: null, invalidatedBefore: false },
    };
    assert.ok(poor.parts.total > 0n);
    assert.deepEqual(
      [grade(poor).grade, grade(poor).why],
      ["D", "callRules, limits, execution, plan"],
    );
    // a loser with a good process: A
    const unlucky = trade(
      { q: 100, proceeds: 0, cost: 50, fees: 1.2, execution: 2 },
      { kind: "settlement" },
    );
    assert.ok(unlucky.parts.total < 0n);
    assert.equal(grade(unlucky).grade, "A");
    // within the tolerance of 1¢ a contract the execution passes; a breach found by Task 024 fails the limits
    assert.equal(
      grade(trade({ q: 100, proceeds: 70, cost: 50.9, fees: 1.2, execution: 2.9 })).checks
        ?.execution,
      "pass",
    );
    assert.equal(grade({ ...A1, entry: call({ breachedLimits: true }) }).checks?.limits, "fail");
    assert.equal(grade({ ...A1, entry: null }).grade, "ungraded");
  });
});

/** Synthetic trades: 100 contracts bought at `price` on a contract that wins with probability `p`. */
function synthetic(
  n: number,
  p: number,
  price: number,
  seed: number,
): { t: Trade; a: ReturnType<typeof attribute> }[] {
  const rand = seededRandom(seed);
  return Array.from({ length: n }, (_, k) => {
    const won = rand() < p;
    const t: Trade = {
      ...A1,
      id: `s${String(k)}`,
      kind: "settlement",
      proceeds: micro(won ? 100 : 0),
      parts: parts(micro(won ? 100 : 0), micro(100 * price), 0n, 0n),
      entry: call({
        netEvPerContract: Math.round((p - price) * 1e4) / 1e4,
        averagePrice: price,
        effectivePrice: price,
        mid: price,
        payoutProbability: p,
      }),
    };
    return { t, a: attribute(t) };
  });
}

void describe("skill against luck on synthetic data (Task 025)", () => {
  void it("zero skill: buying at the true probability is consistent with zero skill, and its CLV is not significant", () => {
    const r = realizedVsExpected(synthetic(400, 0.5, 0.5, 1));
    assert.deepEqual([r.consistentWithZeroSkill, r.expected, r.zeroSkillBenchmark], [true, 0, 0]);
    assert.ok(r.luckInterval.lo < r.realized && r.realized < r.luckInterval.hi);
    const draw = seededRandom(2);
    assert.equal(
      clvSignificance(Array.from({ length: 400 }, () => (draw() - 0.5) * 0.1)).significant,
      false,
    );
  });
  void it("known skill: buying 8¢ under the true probability over 600 trades is not consistent with zero skill", () => {
    const r = realizedVsExpected(synthetic(600, 0.58, 0.5, 3));
    // expected 0.08 × 100 × 600 = 4800; luck sd √(600 × 100² × 0.58 × 0.42) = 1209
    assert.deepEqual([r.expected, r.consistentWithZeroSkill], [4800, false]);
    assert.ok(r.z !== null && r.z > 1.96);
    const draw = seededRandom(4);
    const clv = Array.from({ length: 400 }, () => 0.02 + (draw() - 0.5) * 0.1);
    const s = clvSignificance(clv);
    assert.ok(s.significant && s.ci !== null && s.ci.lo > 0 && Math.abs(s.mean - 0.02) < 0.005);
  });
  void it("EV calibration by bucket, and the sample size needed", () => {
    const cal = evCalibration(synthetic(600, 0.58, 0.5, 3));
    const b = cal.find((x) => x.n > 0);
    assert.ok(b);
    // 0.08 ÷ 0.50 = 16¢ per dollar: the top bucket, realized close to expected
    assert.equal(b.bucket, "10¢ or more per dollar");
    assert.ok(b.ci && b.ci.lo < 1 && b.ci.hi > 1 && b.realizedOverExpected !== null);
    // mean 0.02, sd 0.05: ((1.96 + 0.8416) × 0.05 ÷ 0.02)² = 49.06 → 50 trades
    const clv = Array.from({ length: 10 }, (_, k) =>
      k % 2 === 0 ? 0.02 + 0.05 * Math.sqrt(0.9) : 0.02 - 0.05 * Math.sqrt(0.9),
    );
    const s = sampleSizeNeeded(clv, { alpha: 0.05, power: 0.8 });
    assert.deepEqual(
      [s.have, s.needed, s.interim, s.why],
      [10, 50, true, "40 more trades are needed"],
    );
    assert.equal(sampleSizeNeeded([0.01], { alpha: 0.05, power: 0.8 }).interim, true);
  });
});
