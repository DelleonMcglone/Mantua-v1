import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { assess } from "./call.ts";
import { checklist } from "./checklist.ts";
import { AS_OF, facts, INACTIVES, KICKOFF, rules } from "./facts-fake.ts";
import { readRules, rulesAt } from "./rules.ts";
import type { Facts, ItemId } from "./types.ts";

const result = (f: Facts, id: ItemId) => checklist(f, rules()).find((i) => i.id === id)?.result;
const base = facts();

void describe("the checklist (Task 020): each item's pass, fail and warning", () => {
  void it("ten items, in order, each with a value and a source; all pass on the clean fixture", () => {
    const items = checklist(base, rules());
    assert.deepEqual(
      items.map((i) => i.id),
      [
        "reliability",
        "contract",
        "data",
        "executable_price",
        "net_ev",
        "size",
        "robustness",
        "disagreement",
        "pending_information",
        "portfolio_fit",
      ],
    );
    assert.ok(
      items.every((i) => i.result === "pass" && i.value.length > 0 && i.source.startsWith("Task")),
    );
  });
  void it("1 reliability: no approved signal fails; an approved signal without evidence fails", () => {
    assert.equal(
      result(
        facts({ signal: { approved: false, source: "market consensus", evidence: false } }),
        "reliability",
      ),
      "fail",
    );
    assert.equal(
      result(
        facts({ signal: { approved: true, source: "synthesis@v9", evidence: false } }),
        "reliability",
      ),
      "fail",
    );
  });
  void it("2 contract: incomplete or missing fails; an unreviewed rule change warns", () => {
    assert.equal(
      result(facts({ spec: { ...base.spec, complete: false, missing: ["edge.tie"] } }), "contract"),
      "fail",
    );
    assert.equal(result(facts({ spec: { ...base.spec, present: false } }), "contract"), "fail");
    assert.equal(
      result(facts({ spec: { ...base.spec, unreviewedChange: true } }), "contract"),
      "warning",
    );
  });
  void it("3 data: stale fails; a quality flag warns", () => {
    assert.equal(
      result(
        facts({ data: { stale: true, staleReasons: ["feed_not_confirmed"], qualityFlags: [] } }),
        "data",
      ),
      "fail",
    );
    assert.equal(
      result(
        facts({ data: { stale: false, staleReasons: [], qualityFlags: ["extreme_spread"] } }),
        "data",
      ),
      "warning",
    );
  });
  void it("4 executable price: thin or not tradeable fails; a size that does not fill fails", () => {
    assert.equal(
      result(facts({ liquidity: { ...base.liquidity, label: "thin" } }), "executable_price"),
      "fail",
    );
    assert.equal(
      result(
        facts({ liquidity: { ...base.liquidity, label: "not tradeable" } }),
        "executable_price",
      ),
      "fail",
    );
    assert.equal(
      result(
        facts({ liquidity: { ...base.liquidity, executableAtSize: false } }),
        "executable_price",
      ),
      "fail",
    );
    assert.equal(
      result(facts({ liquidity: { ...base.liquidity, label: "adequate" } }), "executable_price"),
      "pass",
    );
  });
  void it("5 net EV: any label but positive fails; an interval reaching zero fails; under the owner's minimum fails; before costs fails", () => {
    for (const label of [
      "inconclusive",
      "negative",
      "no approved signal",
      "not evaluable",
    ] as const)
      assert.equal(result(facts({ ev: { ...base.ev, label } }), "net_ev"), "fail");
    assert.equal(result(facts({ ev: { ...base.ev, interval: [-0.001, 0.06] } }), "net_ev"), "fail");
    assert.equal(result(facts({ ev: { ...base.ev, perDollar: 0.01 } }), "net_ev"), "fail");
    assert.equal(result(facts({ ev: { ...base.ev, afterCosts: false } }), "net_ev"), "fail");
  });
  void it("6 size: none at the minimum order fails", () => {
    assert.equal(
      result(
        facts({
          size: {
            ...base.size,
            contracts: 0,
            dollars: 0,
            reason: "the size rounds to 2 contracts, under the minimum order of 5",
          },
        }),
        "size",
      ),
      "fail",
    );
  });
  void it("7 robustness: mixed and fragile warn; 8 disagreement: the named categories warn; 9 pending: flipping information warns", () => {
    assert.equal(
      result(facts({ robustness: { ...base.robustness, label: "mixed" } }), "robustness"),
      "warning",
    );
    assert.equal(
      result(facts({ robustness: { ...base.robustness, label: "fragile" } }), "robustness"),
      "warning",
    );
    assert.equal(
      result(
        facts({
          disagreement: {
            category: "information timing",
            note: "the market moved after our as_of",
          },
        }),
        "disagreement",
      ),
      "warning",
    );
    assert.equal(result(facts({ disagreement: null }), "disagreement"), "pass");
    assert.equal(
      result(
        facts({ pending: [{ what: "inactives", at: INACTIVES, wouldFlip: true }] }),
        "pending_information",
      ),
      "warning",
    );
    assert.equal(
      result(
        facts({ pending: [{ what: "inactives", at: INACTIVES, wouldFlip: false }] }),
        "pending_information",
      ),
      "pass",
    );
  });
  void it("10 portfolio fit: at an exposure limit warns; no capital fails", () => {
    assert.equal(
      result(
        facts({
          size: { ...base.size, bindingLimit: "limited by maximum per game at 80 contracts" },
        }),
        "portfolio_fit",
      ),
      "warning",
    );
    assert.equal(
      result(
        facts({ size: { ...base.size, contracts: 0, reason: "no available capital" } }),
        "portfolio_fit",
      ),
      "fail",
    );
  });
});

void describe("the call: order and precedence", () => {
  void it("Actionable only when every item passes: the size, net EV, robustness and what would invalidate it", () => {
    const a = assess(base, rules());
    assert.deepEqual(
      [a.call, a.rulesVersion, a.reasons, a.toCheck, a.wait],
      ["Actionable", 4, [], [], null],
    );
    assert.deepEqual(
      [a.actionable?.contracts, a.actionable?.netEvPerContract, a.actionable?.robustness],
      [400, 0.04, "robust"],
    );
    assert.equal(a.actionable?.invalidatedIf[0], "the average fill price rises above 0.535");
    assert.equal(a.rankKey, 0.03);
  });
  void it("a blocking failure always produces Pass, whatever else is true, and every reason is given", () => {
    const blockers: Partial<Facts>[] = [
      { signal: { approved: false, source: "market consensus", evidence: false } },
      { ev: { ...base.ev, label: "inconclusive" } },
      { liquidity: { ...base.liquidity, label: "not tradeable" } },
      { size: { ...base.size, contracts: 0, dollars: 0, reason: "below the minimum" } },
    ];
    for (const b of blockers) {
      // even with an unreviewed spec change and flipping information pending, which alone would mean Investigate or Wait
      const a = assess(
        facts({
          spec: { ...base.spec, unreviewedChange: true },
          pending: [{ what: "inactives", at: INACTIVES, wouldFlip: true }],
          ...b,
        }),
        rules(),
      );
      assert.equal(a.call, "Pass");
      assert.equal(a.actionable, null);
    }
    const two = assess(
      facts({
        signal: { approved: false, source: "market consensus", evidence: false },
        ev: { ...base.ev, label: "no approved signal" },
      }),
      rules(),
    );
    assert.equal(two.reasons.length, 2);
    assert.match(two.reasons[0] ?? "", /^no approved signal/);
  });
  void it("Investigate, each reason: an unreviewed spec change, a quality flag, a named disagreement, a large gap, a likely flip", () => {
    const check = (over: Partial<Facts>) => {
      const a = assess(facts(over), rules());
      assert.equal(a.call, "Investigate");
      return a.toCheck[0] ?? "";
    };
    assert.match(
      check({ spec: { ...base.spec, unreviewedChange: true } }),
      /^the contract's rules \(spec version 3 has a rule change not yet reviewed\)/,
    );
    assert.match(
      check({ data: { stale: false, staleReasons: [], qualityFlags: ["extreme_spread"] } }),
      /^the market data \(data-quality flags: extreme_spread/,
    );
    assert.match(
      check({ disagreement: { category: "unexplained", note: "no source reaches 40%" } }),
      /^why Mantua and the market disagree \(unexplained/,
    );
    assert.match(
      check({ gap: { payoutProbability: 0.65, marketMid: 0.5 } }),
      /^the gap to the market: 15\.0 points, above the 10-point threshold/,
    );
    assert.match(
      check({
        robustness: {
          ...base.robustness,
          label: "fragile",
          why: "a likely scenario flips it: price-plus-1c",
        },
      }),
      /^the trade's robustness \(a likely scenario flips it/,
    );
  });
  void it("Wait, each reason: flipping information due before kickoff; liquidity usually much deeper later", () => {
    const info = assess(
      facts({
        robustness: { ...base.robustness, label: "fragile" },
        pending: [{ what: "inactives (kickoff − 90 min)", at: INACTIVES, wouldFlip: true }],
      }),
      rules(),
    );
    assert.deepEqual(
      [info.call, info.wait?.trigger, info.wait?.at],
      ["Wait", "inactives (kickoff − 90 min)", INACTIVES],
    );
    assert.ok((info.wait?.actionableIf.length ?? 0) > 0 && (info.wait?.passIf.length ?? 0) > 0);
    const liq = assess(
      facts({
        liquidity: {
          ...base.liquidity,
          depthNow: 1000,
          depthUsuallyLater: 2500,
          bestWindow: "final hour",
        },
      }),
      rules(),
    );
    assert.deepEqual([liq.call, liq.wait?.at], ["Wait", KICKOFF - 3_600_000]);
    // not twice as deep, or the window is already open: no wait
    assert.equal(
      assess(
        facts({
          liquidity: {
            ...base.liquidity,
            depthNow: 1000,
            depthUsuallyLater: 1500,
            bestWindow: "final hour",
          },
        }),
        rules(),
      ).call,
      "Actionable",
    );
    assert.equal(
      assess(
        facts({
          asOf: KICKOFF - 1_800_000,
          liquidity: {
            ...base.liquidity,
            depthNow: 1000,
            depthUsuallyLater: 2500,
            bestWindow: "final hour",
          },
        }),
        rules(),
      ).call,
      "Actionable",
    );
  });
  void it("Investigate comes before Wait; information already past, or after kickoff, is not a wait", () => {
    const both = assess(
      facts({
        spec: { ...base.spec, unreviewedChange: true },
        pending: [{ what: "inactives", at: INACTIVES, wouldFlip: true }],
      }),
      rules(),
    );
    assert.equal(both.call, "Investigate");
    assert.equal(
      assess(facts({ pending: [{ what: "inactives", at: AS_OF - 1, wouldFlip: true }] }), rules())
        .call,
      "Actionable",
    );
  });
  void it("a warning the rules do not list as non-blocking stops Actionable; listing it lets it through", () => {
    const f = facts({
      size: { ...base.size, bindingLimit: "limited by maximum per game at 80 contracts" },
    });
    assert.equal(assess(f, rules()).call, "Actionable");
    assert.equal(assess(f, rules({ nonBlockingWarnings: ["robustness"] })).call, "Investigate");
  });
});

void describe("summaries, rules versions, and what this module may not do", () => {
  void it("the summary states the call and its reasons from the assessment's own fields, and never tells the reader to trade", () => {
    const cases = [
      base,
      facts({ ev: { ...base.ev, label: "negative" } }),
      facts({ spec: { ...base.spec, unreviewedChange: true } }),
      facts({ pending: [{ what: "inactives", at: INACTIVES, wouldFlip: true }] }),
    ];
    for (const f of cases) {
      const a = assess(f, rules());
      assert.ok(a.summary.startsWith(`Call: ${a.call} (rules version 4`));
      for (const banned of [
        /\bbuy\b/i,
        /\bsell\b/i,
        /\byou should\b/i,
        /\bwe recommend\b/i,
        /\bplace (an|the) order\b/i,
      ])
        assert.ok(!banned.test(a.summary), a.summary);
      // every reason, check and number quoted in the summary is a field of the assessment
      for (const r of [...a.reasons, ...a.toCheck]) assert.ok(a.summary.includes(r));
      if (a.wait) assert.ok(a.summary.includes(a.wait.trigger));
      if (a.actionable)
        assert.ok(
          a.summary.includes(`${String(a.actionable.contracts)} contracts`) &&
            a.summary.includes("The decision is yours."),
        );
      assert.equal(
        a.note,
        "An assessment, not an instruction: you decide. No order is placed or prepared.",
      );
    }
  });
  void it("rules are versioned data: the version in force at as_of, none before the first, and a later one takes over", () => {
    const versions = readRules();
    const v1 = rulesAt(versions, Date.parse("2026-11-22T12:00:00Z"));
    assert.deepEqual(
      [v1?.version, v1?.thresholds.maxGapToMarket, v1?.thresholds.investigateDisagreements],
      [1, 0.1, ["information timing", "unexplained"]],
    );
    assert.equal(rulesAt(versions, Date.parse("2026-11-01T00:00:00Z")), null);
    const later = [
      ...versions,
      { ...versions[0], version: 2, validFrom: Date.parse("2026-12-01T00:00:00Z") },
    ];
    assert.equal(rulesAt(later, Date.parse("2026-12-02T00:00:00Z"))?.version, 2);
  });
  void it("this module computes no probability, EV, cost, size or scenario, and cannot place an order", () => {
    const dir = new URL("./", import.meta.url);
    const pure = ["types.ts", "rules.ts", "checklist.ts", "call.ts", "summary.ts"];
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
    for (const f of files) {
      const src = readFileSync(new URL(f, dir), "utf8");
      for (const banned of [
        "kellyStake",
        "evAtFill",
        "walkBook",
        "fillFee",
        "orderFee",
        "payoutProbability(",
        "simulate(",
        "placeOrder",
        "createOrder",
        "signTypedData",
        "sendTransaction",
      ])
        assert.ok(!src.includes(banned), `${f} uses ${banned}`);
      if (pure.includes(f))
        for (const dep of [
          "../ev/evaluate",
          "../costs/",
          "../sizing/size",
          "../scenarios/engine",
          "../uncertainty/",
        ])
          assert.ok(!src.includes(dep), `${f} imports ${dep}`);
    }
  });
});
