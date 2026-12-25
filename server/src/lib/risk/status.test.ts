import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { paperPortfolio } from "../sizing/portfolio.ts";
import { opp, settings } from "../sizing/size-fake.ts";
import { sizeOne } from "../sizing/size.ts";
import { assess } from "../trade-quality/call.ts";
import { facts, rules } from "../trade-quality/facts-fake.ts";
import { readPolicy } from "./policy.ts";
import { callWith, sizingWith } from "./responses.ts";
import { riskStatus, type StatusInput } from "./status.ts";

const v2 = readPolicy().versions.find((v) => v.version === 2);
assert.ok(v2);
const limits = { ...v2.limits, policyVersion: 2 };
const input = (over: Partial<StatusInput> = {}): StatusInput => ({
  accounts: 1,
  equity: 10_000,
  limits,
  positionLimits: [],
  capitalBy: { factor: [], signal: [], venue: [], settlementSource: [] },
  losses: {
    day: { pnl: 0, startEquity: 10_000 },
    week: { pnl: 0, startEquity: 10_000 },
    season: { pnl: 0, startEquity: 10_000 },
  },
  drawdownPct: 0,
  ...over,
});

void describe("risk_status (Task 026)", () => {
  void it("loss limits against the equity each period started from, with warnings and breaches", () => {
    // daily limit 3% of 10,000 = 300: a loss of 250 is 83%, past the 80% warning level; the week's 700 of 600 is breached
    const s = riskStatus(
      input({
        losses: {
          day: { pnl: -250, startEquity: 10_000 },
          week: { pnl: -700, startEquity: 10_000 },
          season: { pnl: -700, startEquity: 10_000 },
        },
      }),
    );
    const of = (n: string) => s.limits.find((l) => l.limit === n);
    assert.deepEqual(
      [
        of("daily loss limit")?.status,
        of("daily loss limit")?.share,
        of("NFL-week loss limit")?.status,
        of("season loss limit")?.status,
      ],
      ["warning", 0.8333, "breached", "ok"],
    );
    assert.deepEqual(s.responses, [
      { response: "stop_actionable", because: "the NFL-week loss limit is breached" },
    ]);
    assert.equal(s.policyVersion, 2);
  });
  void it("a loss on no money at all is a breach, not ok; no loss is ok", () => {
    const day = (pnl: number) => {
      const s = riskStatus(input({ losses: { ...input().losses, day: { pnl, startEquity: 0 } } }));
      return s.limits.find((l) => l.limit === "daily loss limit")?.status;
    };
    assert.deepEqual([day(-1), day(0), day(1)], ["breached", "ok", "ok"]);
  });
  void it("each drawdown level passed turns its response on", () => {
    const at = (dd: number) =>
      riskStatus(input({ drawdownPct: dd })).responses.map((r) => r.response);
    assert.deepEqual(
      [at(-0.05), at(-0.12), at(-0.25), at(-0.31)],
      [
        [],
        ["reduce_kelly"],
        ["reduce_kelly", "require_investigate"],
        ["reduce_kelly", "require_investigate", "stop_actionable"],
      ],
    );
    const s = riskStatus(input({ drawdownPct: -0.123 }));
    assert.deepEqual(
      [s.drawdown, s.responses.at(0)?.because, s.responses.at(0)?.kellyMultiplier],
      [{ currentPct: 0.123, level: 0.1 }, "drawdown 12.3% passed the 10% level", 0.5],
    );
  });
  void it("a capital floor reached stops new Actionable calls; with no account there is nothing to respond to", () => {
    const floor = { ...limits, capitalFloorUsd: 8000 };
    assert.deepEqual(
      riskStatus(input({ limits: floor, equity: 7900 })).responses.map((r) => r.because),
      ["equity 7900 is below the capital floor of 8000"],
    );
    assert.deepEqual(
      riskStatus(input({ limits: floor, accounts: 0, equity: 0, drawdownPct: -0.5 })).responses,
      [],
    );
  });
  void it("per-factor, signal, venue and settlement-source limits, when the policy sets them; position limits pass through", () => {
    const s = riskStatus(
      input({
        limits: { ...limits, maxPctPerFactor: 0.02 },
        capitalBy: {
          factor: [
            { name: "quarterback", capital: 250, contracts: ["c1", "c2"] },
            { name: "unattributed", capital: 900, contracts: ["c3"] },
          ],
          signal: [],
          venue: [],
          settlementSource: [],
        },
        positionLimits: [
          {
            limit: "maximum per game",
            scope: "g1",
            limitUsd: 300,
            usedUsd: 249,
            remainingUsd: 51,
            usedShare: 0.83,
            status: "warning",
            contracts: ["c1"],
          },
        ],
      }),
    );
    assert.deepEqual(
      s.breaches.map((b) => [b.limit, b.scope, b.contracts]),
      [["maximum per factor", "quarterback", ["c1", "c2"]]],
    );
    assert.deepEqual(
      s.warnings.map((w) => w.scope),
      ["g1"],
    );
  });
});

void describe("responses in Task 018 sizing and Task 020 calls (Task 026)", () => {
  const pf = paperPortfolio(10_000);
  void it("a reduced Kelly fraction sizes smaller and says so; a stop sizes nothing new", () => {
    const free = sizeOne(opp(), pf, settings());
    const cut = sizeOne(
      opp(),
      pf,
      sizingWith(settings(), riskStatus(input({ drawdownPct: -0.12 })).responses),
    );
    assert.ok(cut.contracts > 0 && cut.contracts < free.contracts);
    assert.equal(
      cut.bindingLimit,
      "limited by drawdown response (Kelly fraction × 0.5: drawdown 12% passed the 10% level)",
    );
    const stopped = sizeOne(
      opp(),
      pf,
      sizingWith(settings(), riskStatus(input({ drawdownPct: -0.31 })).responses),
    );
    assert.deepEqual(
      [stopped.contracts, stopped.bindingLimit],
      [0, "limited by drawdown response"],
    );
    assert.match(
      stopped.reason ?? "",
      /^risk policy: drawdown 31% passed the 30% level; no new positions are sized$/,
    );
    assert.deepEqual(sizingWith(settings(), []), settings());
  });
  void it("calls change to Investigate or Pass with the reason, and the original call is kept", () => {
    const a = assess(facts(), rules());
    assert.equal(a.call, "Actionable");
    const inv = callWith(a, riskStatus(input({ drawdownPct: -0.25 })).responses);
    assert.deepEqual(
      [inv.call, inv.toCheck.at(-1), inv.policy?.originalCall, inv.actionable],
      ["Investigate", "risk policy: drawdown 25% passed the 20% level", "Actionable", null],
    );
    assert.match(inv.summary, /^Call: Investigate/);
    const pass = callWith(a, riskStatus(input({ drawdownPct: -0.31 })).responses);
    assert.deepEqual(
      [pass.call, pass.reasons.at(-1), pass.policy?.originalCall],
      ["Pass", "risk policy: drawdown 31% passed the 30% level", "Actionable"],
    );
    // a Pass stays a Pass; with no response nothing changes
    const already = assess(
      facts({ signal: { approved: false, source: "the market consensus", evidence: false } }),
      rules(),
    );
    assert.deepEqual(
      [callWith(already, riskStatus(input({ drawdownPct: -0.31 })).responses), callWith(a, [])],
      [already, a],
    );
  });
});
