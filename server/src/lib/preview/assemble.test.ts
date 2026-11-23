import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assemble } from "./assemble.ts";
import { at } from "./pick.ts";
import { frame, snapshot } from "./preview-fake.ts";
import { SECTION_IDS } from "./types.ts";

const nums = (p: ReturnType<typeof assemble>) => p.sections.flatMap((s) => s.numbers);

void describe("preview assembly (Task 028)", () => {
  void it("has the nine sections in screen order, each with a title", () => {
    const p = assemble(snapshot(), frame());
    assert.deepEqual(
      p.sections.map((s) => s.id),
      [...SECTION_IDS],
    );
    assert.ok(p.sections.every((s) => s.title.length > 0));
    assert.equal(p.live, false);
  });
  void it("carries every required number, each with its source task and path", () => {
    const keys = nums(assemble(snapshot(), frame())).map((n) => n.key);
    for (const k of [
      "average_fill",
      "worst_price",
      "mid",
      "consensus",
      "chosen_size",
      "recommended_size",
      "capacity",
      "total_cost",
      "max_loss",
      "max_payout",
      "net_ev",
      "net_ev_low",
      "net_ev_high",
      "break_even",
      "hurdle",
      "estimate",
      "fees",
      "spread",
      "impact",
      "delay",
      "available_after",
      "game_before",
      "game_after",
      "team_before",
      "team_after",
      "bad_week_change",
      "concentration_after",
    ])
      assert.ok(keys.includes(k), k);
    assert.ok(
      nums(assemble(snapshot(), frame())).every(
        (n) => n.source.task.length > 0 && n.source.path.length > 0,
      ),
    );
  });
  void it("computes nothing: every number is the snapshot's field at its path", () => {
    const s = snapshot();
    for (const n of nums(assemble(s, frame())))
      assert.equal(n.value, at(s, n.source.path) ?? null, n.key);
  });
  void it("has no arithmetic in the assembly code", () => {
    for (const f of [
      "assemble.ts",
      "sections-a.ts",
      "sections-size.ts",
      "sections-b.ts",
      "sections-c.ts",
      "pick.ts",
    ]) {
      const code = readFileSync(new URL(f, import.meta.url), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/.*$/gm, "")
        .replace(/`[^`]*`/g, "``")
        .replace(/"[^"\n]*"/g, '""');
      assert.doesNotMatch(code, /[\w)\]]\s*[+\-*/%]\s*[\w(]|Math\.|\+=|-=|\+\+|--/, f);
    }
  });
  void it("shows money at risk before expected value, and says what EV includes", () => {
    const p = assemble(snapshot(), frame());
    const order = p.sections.map((s) => s.id);
    assert.ok(order.indexOf("money") < order.indexOf("ev"));
    assert.match(p.sections.find((s) => s.id === "ev")?.numbers[0].includes ?? "", /after fees/);
    assert.deepEqual(p.confirm, {
      side: "buy",
      size: 100,
      limitPrice: 0.46,
      totalCostUsd: 46.5,
      maxLossUsd: 46.5,
    });
  });
  void it("puts a call that is not Actionable at the top, and a Pass needs an acknowledgement", () => {
    const pass = snapshot({
      call: {
        call: "Pass",
        reasons: ["no approved signal (D-163)"],
        toCheck: [],
        invalidatedIf: [],
        wait: null,
        summary: "Pass.",
      },
    });
    const p = assemble(pass, frame());
    assert.equal(p.callNotice, "Mantua's call is Pass, not Actionable: no approved signal (D-163)");
    assert.equal(p.needsPassAcknowledgement, true);
    assert.equal(assemble(snapshot(), frame()).callNotice, null);
  });
  void it("highlights non-standard rules, partial fills, stale data and limit breaches in words", () => {
    const s = snapshot({
      executable: {
        ...snapshot().executable,
        complete: false,
        filledContracts: 60,
        stale: true,
        staleReasons: ["book_stale"],
      },
      exposure: {
        ...(snapshot().exposure as NonNullable<ReturnType<typeof snapshot>["exposure"]>),
        breaches: ["maxPctPerGame (g1): 400 of 300 dollars"],
      },
    });
    const p = assemble(s, frame());
    const w = p.sections.flatMap((x) => x.warnings);
    assert.ok(w.includes("Non-standard rule: A tie pays 50¢ per contract."));
    assert.ok(
      w.includes("Partial fill: the book holds only 60 contracts at any price for this size."),
    );
    assert.ok(w.includes("Stale data: book_stale (Task 012)."));
    assert.ok(w.includes("Limit breach: maxPctPerGame (g1): 400 of 300 dollars (Task 024)"));
    assert.deepEqual(p.blocked, ["check_exposure: maxPctPerGame (g1): 400 of 300 dollars"]);
  });
  void it("is blocked by Task 027's pre-trade reasons and Task 026's breaches, and by a size that cannot fill", () => {
    const p = assemble(
      snapshot({
        preTrade: {
          reasons: ["below the venue's minimum order", "not enough paper capital"],
          warnings: [],
        },
        riskStatus: {
          ...(snapshot().riskStatus as NonNullable<ReturnType<typeof snapshot>["riskStatus"]>),
          breaches: ["loss limit per day"],
        },
        atSize: null,
      }),
      frame(),
    );
    assert.deepEqual(p.blocked, [
      "below the venue's minimum order",
      "not enough paper capital",
      "risk policy: loss limit per day",
      "this size cannot be evaluated or does not fill",
    ]);
    assert.equal(p.confirm.maxLossUsd, null);
  });
});
