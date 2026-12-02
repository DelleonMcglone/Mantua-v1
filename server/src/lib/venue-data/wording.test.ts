import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseWording, type WordingContext } from "./wording.ts";

interface FxMarket {
  sportsMarketType: string;
  description: string;
  line: number | null;
}
const fx = JSON.parse(
  readFileSync(new URL("./fixtures/polymarket/gamma-event.json", import.meta.url), "utf8"),
) as { markets: FxMarket[] };
const desc = (t: string): FxMarket => {
  const m = fx.markets.find((x) => x.sportsMarketType === t);
  if (!m) throw new Error(t);
  return m;
};
const ctx = (marketKind: WordingContext["marketKind"], line: number | null): WordingContext => ({
  marketKind,
  line,
  homeAlias: "Bills",
  awayAlias: "Dolphins",
});

void describe("parseWording — Polymarket moneyline (recorded wording)", () => {
  const w = parseWording(desc("moneyline").description, ctx("moneyline", null));
  void it("recognizes every sentence", () => {
    assert.deepEqual(w.unknown, []);
  });
  void it("finds both winner clauses, and the outcome each label pays on", () => {
    assert.deepEqual(w.outcomes, {
      Dolphins: { kind: "winner", team: "Dolphins" },
      Bills: { kind: "winner", team: "Bills" },
    });
  });
  void it("flags overtime, the tie at 50-50 and the no-result 50-50: not plain", () => {
    assert.deepEqual(w.flags, [
      "overtime_included",
      "tie_resolves_half",
      "outcome_stands_if_determined",
      "no_result_resolves_half",
    ]);
    assert.equal(w.plain, false);
  });
});

void describe("parseWording — spreads and totals (recorded wording)", () => {
  void it("spread: Dolphins (-1.5) pays YES on a win by 2 or more", () => {
    const m = desc("spreads");
    const w = parseWording(m.description, ctx("spread", m.line));
    assert.deepEqual(w.unknown, []);
    assert.deepEqual(w.outcomes, {
      Dolphins: { kind: "spread", team: "Dolphins", minMargin: 2, yes: "cover" },
      Bills: { kind: "spread", team: "Dolphins", minMargin: 2, yes: "fail" },
    });
    assert.ok(w.flags.includes("spread"));
    assert.ok(w.flags.includes("overtime_included"));
  });
  void it("total: silent on overtime, so it is flagged overtime_unstated", () => {
    const m = desc("totals");
    const w = parseWording(m.description, ctx("total", m.line));
    assert.deepEqual(w.unknown, []);
    assert.deepEqual(w.outcomes, {
      Over: { kind: "total", threshold: 25, yes: "over" },
      Under: { kind: "total", threshold: 25, yes: "under" },
    });
    assert.ok(w.flags.includes("overtime_unstated"));
    assert.ok(!w.flags.includes("overtime_included"));
  });
});

void describe("parseWording — tricky wording goes unrecognized, never guessed", () => {
  void it("a tie that resolves to one team is not the standard clause", () => {
    const raw = desc("moneyline").description.replace(
      "If the game ends in a tie, this market will resolve 50-50.",
      'If the game ends in a tie, this market will resolve to "Bills".',
    );
    const w = parseWording(raw, ctx("moneyline", null));
    assert.deepEqual(w.unknown, [
      'If the game ends in a tie, this market will resolve to "Bills".',
    ]);
  });
  void it("regulation-only wording is unrecognized", () => {
    const raw = `${desc("moneyline").description}\nOnly regulation time counts.`;
    assert.deepEqual(parseWording(raw, ctx("moneyline", null)).unknown, [
      "Only regulation time counts.",
    ]);
  });
  void it("a spread whose wording disagrees with its line is a mismatch", () => {
    const m = desc("spreads");
    const raw = m.description.replace("by 2 or more points", "by 4 or more points");
    const w = parseWording(raw, ctx("spread", m.line));
    assert.ok(w.problems.includes("line_mismatch"));
  });
  void it("a winner clause naming a team not in the game is unrecognized", () => {
    const raw = 'This market will resolve to "Jets" if Jets win the game.';
    assert.equal(parseWording(raw, ctx("moneyline", null)).unknown.length, 1);
  });
});

void describe("parseWording — plain wording and template identity", () => {
  void it("two winner sentences and nothing else is plain", () => {
    const raw =
      'This market will resolve to "Dolphins" if Dolphins win the game.\nThis market will resolve to "Bills" if Bills win the game.';
    const w = parseWording(raw, ctx("moneyline", null));
    assert.equal(w.plain, true);
    assert.deepEqual(w.flags, []);
  });
  void it("the same wording for another game, date and line has the same template id", () => {
    const a = parseWording(desc("moneyline").description, ctx("moneyline", null));
    const raw = desc("moneyline")
      .description.replaceAll("Dolphins", "Jets")
      .replaceAll("Bills", "Patriots")
      .replaceAll("November 22", "November 29")
      .replaceAll("November 24", "December 1");
    const b = parseWording(raw, {
      marketKind: "moneyline",
      line: null,
      homeAlias: "Patriots",
      awayAlias: "Jets",
    });
    assert.equal(b.templateId, a.templateId);
    assert.match(a.templateId, /^[0-9a-f]{16}$/);
  });
  void it("a changed clause changes the template id", () => {
    const a = parseWording(desc("moneyline").description, ctx("moneyline", null));
    const raw = desc("moneyline").description.replace("Overtime is included if played.\n", "");
    assert.notEqual(parseWording(raw, ctx("moneyline", null)).templateId, a.templateId);
  });
});
