import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Explanation } from "../explain/explain.ts";
import { aggregate } from "./aggregate.ts";
import { fromExplanation } from "./explanation-part.ts";
import { canMove, STATES } from "./lifecycle.ts";
import { reviewThesis, type FactorCheck, type ReviewInput } from "./review.ts";
import { samples } from "./samples.ts";
import { input } from "./thesis-fake.ts";
import { changes, keyOf } from "./version.ts";

const settled = (over: Partial<ReviewInput> = {}): ReviewInput => ({
  contractId: "c1",
  side: "yes",
  disagreement: "valuation difference",
  paid: 1,
  entryPrice: 0.5,
  closingPrice: 0.54,
  traded: null,
  factors: [{ factor: "quarterback", check: "held", note: "he played" }],
  invalidated: null,
  risksOccurred: [],
  ...over,
});
const factor = (check: FactorCheck, name = "quarterback") => [{ factor: name, check, note: "" }];

void describe("thesis versions and lifecycle (Task 021)", () => {
  void it("the same key inputs make no change; a changed call or input is listed with its old and new value", () => {
    const a = keyOf(input());
    assert.deepEqual(changes(a, keyOf(input())), []);
    // a tick inside the same cent is not a version
    assert.deepEqual(
      changes(a, keyOf(input({ price: { average: 0.5004, effective: 0.512 } }))),
      [],
    );
    const wait = samples().find((s) => s.name.startsWith("W1"))?.input ?? input();
    const moved = changes(keyOf(wait), a);
    assert.deepEqual(
      moved.find((c) => c.field === "call"),
      { field: "call", from: "Wait", to: "Actionable" },
    );
    assert.ok(moved.some((c) => c.field === "contracts" && c.from === null && c.to === 400));
    assert.deepEqual(changes(a, keyOf(input({ price: { average: 0.53, effective: 0.54 } }))), [
      { field: "priceCents", from: 50, to: 53 },
    ]);
  });
  void it("lifecycle: the allowed moves, and no others", () => {
    const allowed = [
      [null, "draft"],
      ["draft", "active"],
      ["draft", "invalidated"],
      ["draft", "settled"],
      ["active", "invalidated"],
      ["active", "settled"],
      ["invalidated", "draft"],
      ["invalidated", "settled"],
      ["settled", "reviewed"],
    ];
    for (const from of [null, ...STATES])
      for (const to of STATES)
        assert.equal(
          canMove(from, to),
          allowed.some(([f, t]) => f === from && t === to),
          `${String(from)} → ${to}`,
        );
  });
});

void describe("the review of a settled thesis (Task 021)", () => {
  void it("each label by its rule", () => {
    const label = (o: Partial<ReviewInput>) => reviewThesis(settled(o)).label;
    assert.equal(label({ paid: 1, factors: factor("held") }), "right for the right reasons");
    assert.equal(label({ paid: 1, factors: factor("failed") }), "right for the wrong reasons");
    assert.equal(label({ paid: 0, factors: factor("held") }), "wrong but reasonable");
    assert.equal(label({ paid: 0, factors: factor("failed") }), "wrong reasoning");
    // one failed key assumption decides it, whatever else held
    assert.equal(
      label({ paid: 0, factors: [...factor("held", "rest"), ...factor("failed")] }),
      "wrong reasoning",
    );
    // a factor that cannot be checked afterwards, and no factor at all
    assert.equal(label({ factors: factor("unverifiable") }), "unverifiable");
    assert.equal(label({ factors: [] }), "unverifiable");
    // ties and voids
    assert.equal(label({ paid: 0.5 }), "no result (tie or void)");
  });
  void it("P&L only when traded, and closing line value toward or away from the view", () => {
    const r = reviewThesis(settled({ traded: { contracts: 100, price: 0.512 } }));
    // 100 × (1 − 0.512) = 48.8; the close 0.54 − the entry 0.5 = 0.04
    assert.deepEqual(
      [r.outcome, r.pnlUsd, r.closingLineValue, r.marketMovedToward],
      ["won", 48.8, 0.04, true],
    );
    const lost = reviewThesis(
      settled({ paid: 0, closingPrice: 0.46, traded: { contracts: 100, price: 0.512 } }),
    );
    assert.deepEqual(
      [lost.pnlUsd, lost.closingLineValue, lost.marketMovedToward],
      [-51.2, -0.04, false],
    );
    const none = reviewThesis(settled({ closingPrice: null }));
    assert.deepEqual(
      [none.pnlUsd, none.closingLineValue, none.marketMovedToward],
      [null, null, null],
    );
    assert.match(
      reviewThesis(settled({ factors: factor("failed") })).why,
      /^a key assumption failed: quarterback$/,
    );
    assert.deepEqual(reviewThesis(settled({ invalidated: ["stale data"] })).invalidated, [
      "stale data",
    ]);
  });
  void it("the aggregate: label counts, closing line value, by disagreement type and by factor", () => {
    const rs = [
      reviewThesis(settled()),
      reviewThesis(settled({ paid: 0, closingPrice: 0.48, factors: factor("failed") })),
      reviewThesis(
        settled({
          disagreement: "information timing",
          closingPrice: null,
          factors: factor("unverifiable"),
        }),
      ),
    ];
    const a = aggregate(rs);
    assert.deepEqual(
      [
        a.reviews,
        a.labels["right for the right reasons"],
        a.labels["wrong reasoning"],
        a.labels.unverifiable,
      ],
      [3, 1, 1, 1],
    );
    // CLV 0.04 and −0.02 → mean 0.01 on 2
    assert.deepEqual(a.closingLineValue, { n: 2, mean: 0.01 });
    assert.deepEqual(a.byDisagreement, [
      { disagreement: "information timing", n: 1, won: 1, lost: 0, meanClv: null, clvN: 0 },
      { disagreement: "valuation difference", n: 2, won: 1, lost: 1, meanClv: 0.01, clvN: 2 },
    ]);
    assert.deepEqual(a.byFactor, [
      {
        factor: "quarterback",
        held: 1,
        failed: 1,
        unverifiable: 1,
        wonWhenHeld: 1,
        wonWhenFailed: 0,
      },
    ]);
    assert.equal(aggregate([]).note, "no thesis has been reviewed yet");
  });
  void it("Task 009's explanation is read as it stands: gap in points, type, factors by size, record, timing move", () => {
    const e = {
      comparison: { rows: [{ name: "m1", gapPoints: 4.2 }] },
      models: [
        {
          model: "m1",
          gap: {
            byFactor: {
              qb: { model: 0.2, market: 0.1, diff: 0.1 },
              rest: { model: 0, market: 0, diff: 0 },
              strength: { model: 0.1, market: 0.4, diff: -0.3 },
            },
          },
          move: { net: -0.12 },
          classification: { labels: [{ category: "information timing" }] },
          records: [null, { n: 31, judgement: "market likely better informed" }],
        },
      ],
    } as unknown as Explanation;
    assert.deepEqual(fromExplanation(e, "m1"), {
      model: "m1",
      gapPoints: 4.2,
      category: "information timing",
      factors: [
        { factor: "strength", model: 0.1, market: 0.4, diff: -0.3 },
        { factor: "qb", model: 0.2, market: 0.1, diff: 0.1 },
      ],
      record: { n: 31, judgement: "market likely better informed" },
      marketMove: -0.12,
    });
    assert.equal(fromExplanation(e, "other"), null);
  });
});
