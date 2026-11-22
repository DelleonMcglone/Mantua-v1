import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { balance, bannedIn, check, unfaithful } from "./checks.ts";
import { generateThesis } from "./generate.ts";
import { samples } from "./samples.ts";
import { explanation, input } from "./thesis-fake.ts";
import { SECTION_IDS, type Thesis } from "./types.ts";

const made = (i = input()): Thesis => {
  const g = generateThesis(i);
  assert.ok(g.ok, g.ok ? "" : g.reason);
  return g.thesis;
};
const text = (t: Thesis, section: string): string =>
  t.sentences
    .filter((s) => s.section === section)
    .map((s) => s.text)
    .join(" ");

void describe("thesis sections from the assessment (Task 021)", () => {
  void it("an Actionable thesis has all ten sections, each with rows and prose, and carries the call and rules version", () => {
    const t = made();
    for (const s of SECTION_IDS) {
      assert.ok(t.sections[s].length > 0, `${s} has no row`);
      // the monitoring checklist is a list, not prose
      if (s !== "monitoring")
        assert.ok(
          t.sentences.some((x) => x.section === s),
          `${s} has no sentence`,
        );
    }
    assert.deepEqual(
      [t.call, t.rulesVersion, t.writer, t.schema],
      ["Actionable", 4, "template/1", "thesis/1"],
    );
    assert.equal(t.sources["thesisWriter"], "template/1");
  });
  void it("headline, view and why Mantua differs read from the fields", () => {
    const t = made();
    assert.equal(text(t, "headline"), "Bills YES at 50¢ — Actionable.");
    assert.match(
      text(t, "view"),
      /payout probability is 56\.0% \(interval 52\.0% to 60\.0%\); the fill price is 50¢\./,
    );
    assert.match(
      text(t, "view"),
      /net EV is 0\.04 per contract \(interval 0\.015 to 0\.065\), 0\.08 per dollar against your minimum of 0\.02; costs take 0\.012 per contract\./,
    );
    assert.match(
      text(t, "why_differs"),
      /Model synthesis@v9 is \+6 points from the market, classed as valuation difference\./,
    );
    assert.match(
      text(t, "why_differs"),
      /In log-odds, the largest factors are quarterback \(\+0\.12\) and team strength \(\+0\.06\)\./,
    );
  });
  void it("evidence says plainly when it is thin; the market's case gives the scenario results or why they were not run", () => {
    assert.match(
      text(made(), "evidence"),
      /Signal synthesis@v9 is approved for the all segment; its evidence flag is true\..*84 out-of-sample cases: no clear difference\./,
    );
    const thin = made(
      input({}, { explanation: explanation({ record: { n: 9, judgement: "too few to judge" } }) }),
    );
    assert.match(
      text(thin, "evidence"),
      /9 out-of-sample cases, too few to judge: the evidence is thin\./,
    );
    assert.match(
      text(made(input({}, { explanation: null })), "evidence"),
      /No disagreement type is recorded, so there is no out-of-sample record: the evidence is thin\./,
    );
    assert.match(
      text(made(input({}, { explanation: explanation({ record: null }) })), "evidence"),
      /no out-of-sample record, so the evidence is thin\./,
    );
    const m = text(made(), "market_case");
    assert.match(m, /The market prices this at 50¢, and may be right\./);
    assert.match(
      m,
      /If the market is right the EV label is negative \(net EV -0\.012\); under the most bearish eligible model the EV label is uncertain \(net EV 0\.006\)\./,
    );
    assert.match(m, /A price 3\.5 cents worse removes the edge\./);
    const none = made(
      input(
        {},
        { scenarios: [], skipped: [{ id: "market-is-right", reason: "no model is eligible" }] },
      ),
    );
    assert.match(
      text(none, "market_case"),
      /The scenario market-is-right could not be tested \(no model is eligible\)\./,
    );
  });
  void it("execution, risks, catalysts, plan and monitoring for an Actionable call", () => {
    const t = made();
    assert.match(text(t, "execution"), /Size: 400 contracts \(\$200\), sized by fractional Kelly/);
    assert.match(
      text(t, "execution"),
      /Liquidity is deep; conservative capacity is 1200 contracts on polymarket/,
    );
    assert.match(
      text(t, "risks"),
      /Scenario robustness is rated robust\. It stops being actionable if the average fill price rises above 0\.535, or on another listed condition\./,
    );
    assert.match(
      text(t, "risks"),
      /Under contract-tie the result is \$0; under contract-void the result is −\$4\.8\./,
    );
    assert.match(
      text(t, "plan"),
      /Hold to settlement by default; re-assess on an invalidation condition/,
    );
    assert.deepEqual(t.monitoring[0], {
      watch: "Fill price",
      threshold: "the average fill price rises above 0.535",
      source: "Tasks 019 and 020",
      field: "assessment.actionable.invalidatedIf.0",
    });
    assert.ok(t.monitoring.every((m) => m.source.length > 0 && m.threshold.length > 0));
  });
  void it("a Wait and an Investigate say what must happen first instead of a size; a Pass has no thesis", () => {
    const all = samples();
    const wait = made(all.find((s) => s.name.startsWith("W1"))?.input);
    assert.equal(wait.call, "Wait");
    assert.match(
      text(wait, "execution"),
      /No size applies yet\. It waits until 2026-11-29T16:30Z: inactives \(kickoff − 90 min\)\./,
    );
    assert.match(text(wait, "plan"), /It becomes actionable if /);
    assert.match(
      text(wait, "catalysts"),
      /is due at 2026-11-29T16:30Z and would flip the decision\./,
    );
    const inv = made(all.find((s) => s.name.startsWith("I1"))?.input);
    assert.equal(inv.call, "Investigate");
    assert.match(
      text(inv, "execution"),
      /No size applies yet\. A person first checks why Mantua and the market disagree/,
    );
    assert.match(
      text(inv, "market_case"),
      /The market moved −0\.14 in log-odds after Mantua's inputs were read/,
    );
    const pass = generateThesis(
      input({ signal: { approved: false, source: "the market consensus", evidence: false } }),
    );
    assert.deepEqual([pass.ok, pass.thesis], [false, null]);
  });
});

void describe("faithfulness, balance and banned language (Task 021)", () => {
  void it("all twenty samples pass every check, across the three call types, within the length target", () => {
    const all = samples().map((s) => ({ name: s.name, g: generateThesis(s.input) }));
    assert.equal(all.length, 20);
    for (const { name, g } of all) {
      assert.ok(g.ok, `${name}: ${g.ok ? "" : g.reason}`);
      assert.ok(
        g.thesis.words >= 120 && g.thesis.words <= 265,
        `${name}: ${String(g.thesis.words)} words`,
      );
    }
    assert.deepEqual([...new Set(all.map((x) => x.g.thesis?.call))].sort(), [
      "Actionable",
      "Investigate",
      "Wait",
    ]);
  });
  void it("every sentence maps to a field, and a number that is in no mapped field is caught", () => {
    const i = input();
    const t = made(i);
    assert.ok(t.sentences.every((s) => s.fields.length > 0));
    assert.deepEqual(unfaithful(t.sentences, i), []);
    const wrong = t.sentences.map((s) =>
      s.section === "view" ? { ...s, text: s.text.replace("56.0%", "58.0%") } : s,
    );
    assert.match(unfaithful(wrong, i).join(" "), /"58\.0" is in no mapped field/);
    assert.match(
      unfaithful([{ section: "view", text: "The market is wrong.", fields: [] }], i).join(" "),
      /no field/,
    );
    const time = t.sentences.concat({
      section: "catalysts",
      text: "Due at 2026-11-29T17:00Z.",
      fields: ["facts.kickoffMs"],
    });
    assert.match(unfaithful(time, i).join(" "), /2026-11-29T17:00Z/);
  });
  void it("the market's case is never shorter than Mantua's: factors are dropped from the prose until it is not", () => {
    for (const s of samples()) {
      const t = made(s.input);
      assert.ok(
        t.checks.balance.ok && t.checks.balance.marketWords >= t.checks.balance.mantuaWords,
        s.name,
      );
    }
    const t = made();
    const short = t.sentences.filter((s) => s.section !== "market_case");
    assert.deepEqual(balance(short).ok, false);
    assert.equal(check(short, input()).ok, false);
    // a one-factor thesis still gives the market's side of that factor
    const one = made(samples().find((s) => s.name.startsWith("A2"))?.input);
    assert.match(
      text(one, "why_differs"),
      /The whole difference rests on one factor: quarterback, \+0\.24 in log-odds\./,
    );
    assert.match(
      text(one, "market_case"),
      /In log-odds, the market has quarterback at \+0\.06 \(model \+0\.3\)\./,
    );
  });
  void it("banned language is caught, and a thesis that contains it is refused", () => {
    for (const bad of [
      "This is a lock.",
      "Guaranteed profit",
      "You can't lose",
      "free money",
      "You must bet this",
      "you should buy",
      "Bet now",
      "a sure thing",
      "risk-free",
      "Place your bet",
    ])
      assert.ok(bannedIn(bad).length > 0, bad);
    assert.deepEqual(bannedIn("The lockup lasts until settlement; the block trade cleared."), []);
    for (const s of samples()) assert.deepEqual(made(s.input).checks.banned, [], s.name);
    const g = generateThesis(input({}, { label: "Bills, a lock" }));
    assert.ok(!g.ok);
    assert.match(g.reason, /banned language: lock/);
  });
  void it("this module computes no probability, EV, cost, size or scenario, uses no language model and cannot place an order", () => {
    const dir = new URL("./", import.meta.url);
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts") && !x.endsWith(".test.ts"))) {
      const src = readFileSync(new URL(f, dir), "utf8");
      for (const banned of [
        "kellyStake",
        "evAtFill",
        "walkBook",
        "fillFee",
        "orderFee",
        "payoutProbability(",
        "simulate(",
        "runScenario(",
        "placeOrder",
        "createOrder",
        "signTypedData",
        "sendTransaction",
        "anthropic",
        "openai",
        "fetch(",
      ])
        assert.ok(!src.includes(banned), `${f} uses ${banned}`);
    }
  });
});
