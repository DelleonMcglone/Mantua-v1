import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { analyze, type AnalyzeInput } from "./analyze.ts";
import { A1, call, trade } from "./attribution-fake.ts";
import { APPROVAL } from "./findings.ts";
import { attributionSettingsAt } from "./settings.ts";

const settings = attributionSettingsAt(Date.parse("2026-12-01T00:00:00Z"));
const input = (over: Partial<AnalyzeInput> = {}): AnalyzeInput => ({
  accountType: "paper",
  trades: [A1],
  calls: [],
  capitalUsd: 10_000,
  tieOut: [{ accountId: "paper-1", ok: true, difference: 0 }],
  settings,
  open: [],
  groupBy: null,
  ...over,
});

void describe("the analysis of a period (Task 025)", () => {
  void it("no attribution when Task 023's tie-out fails", () => {
    const r = analyze(input({ tieOut: [{ accountId: "paper-1", ok: false, difference: -0.75 }] }));
    assert.deepEqual(
      [r.produced, r.produced ? "" : r.reason],
      [
        false,
        "Task 023's tie-out fails for paper-1 (difference -0.75): attribution is not produced",
      ],
    );
  });
  void it("parts sum exactly for the period; every grouping runs; the card keeps the grade apart from the outcome", () => {
    const outside = trade(
      { q: 10, proceeds: 10, cost: 5, fees: 0.1, execution: 0 },
      { id: "o", entry: null },
    );
    const r = analyze(input({ trades: [A1, outside] }));
    assert.ok(r.produced);
    assert.equal(r.exact, true);
    // 19.1 + 4.9
    assert.deepEqual(
      [
        r.attribution["realized"],
        r.attribution["unattributed"],
        r.attribution["expectedEdge"],
        r.trades,
      ],
      [24, 5, 4, 2],
    );
    assert.deepEqual(Object.keys(r.groups).length, 12); // Task 028 added previewCall
    assert.deepEqual(
      r.groups["grade"].map((g) => [g.group, g.trades]),
      [
        ["A", 1],
        ["ungraded", 1],
      ],
    );
    assert.deepEqual(
      r.groups["factor"].map((g) => g.group),
      ["unattributed"],
    );
    const card = r.cards.at(0);
    assert.deepEqual(
      [card?.outcome, card?.process.grade, card?.sources.call, card?.costs],
      ["won", "A", "trade_calls 7", { predicted: 3.2, actual: 2.9 }],
    );
    assert.equal(r.skill.interim, true);
    assert.equal(
      analyze(input({ groupBy: "venue" })).produced &&
        Object.keys(analyze(input({ groupBy: "venue" })).groups as object).length,
      1,
    );
  });
  void it("findings are proposals: a group of 20 with CLV wholly below zero, and one with mostly D grades", () => {
    const poor = Array.from({ length: 20 }, (_, k) =>
      trade(
        { q: 100, proceeds: 70, cost: 52, fees: 0.9, execution: 4 },
        {
          id: `p${String(k)}`,
          closingPrice: 0.45 - (k % 3) * 0.01,
          entry: call({ call: "Pass", signal: "model-x@v2", recommendedContracts: 50 }),
          thesis: { id: k, reviewLabel: null, invalidatedBefore: false },
        },
      ),
    );
    const r = analyze(input({ trades: poor }));
    assert.ok(r.produced);
    assert.ok(
      r.findings.some((f) =>
        /^Trades with signal "model-x@v2" have negative closing line value/.test(f),
      ),
    );
    assert.ok(
      r.findings.some((f) =>
        /^20 of 20 graded trades with callType "Pass" have a D process grade/.test(f),
      ),
    );
    assert.ok(r.findings.every((f) => f.endsWith(APPROVAL)));
    // fewer than 20: no finding
    const few = analyze(input({ trades: poor.slice(0, 19) }));
    assert.ok(few.produced && few.findings.length === 0);
  });
  void it("this module recalculates no EV, cost, size or P&L, and changes nothing", () => {
    const dir = new URL("./", import.meta.url);
    for (const f of readdirSync(dir).filter(
      (x) => x.endsWith(".ts") && !x.endsWith(".test.ts") && !x.endsWith("-fake.ts"),
    )) {
      const src = readFileSync(new URL(f, dir), "utf8");
      for (const banned of [
        "evaluate(",
        "estimateCosts",
        "evAtFill",
        "walkBook",
        "fillFee",
        "orderFee",
        "sizeOne(",
        "kellyStake",
        "payoutProbability(",
        "lotsAt(",
        "positionsAt(",
        "balancesAt(",
        ".insert(",
        ".update(",
        ".delete(",
        "writeFileSync",
        "placeOrder",
        "fetch(",
      ])
        assert.ok(!src.includes(banned), `${f} uses ${banned}`);
    }
  });
});
