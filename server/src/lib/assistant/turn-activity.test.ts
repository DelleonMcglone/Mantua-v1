/** B4 acceptance: the operator page's line for a turn, and the evidence it rests on. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { withheldSummary } from "../agent-infra/withholding.ts";
import { screenedNow, wasScreened } from "./operator-turn.ts";
import { turnLine } from "./turn-activity.ts";

const PLANTED = "SYNTHETIC-27-20";
const viewed = [
  { resultId: "R1", tool: "pnl", sources: ["polymarket-intl", "nflverse"], size: 10 },
  { resultId: "R2", tool: "create_preview", sources: ["polymarket-intl"], size: 5 },
  { resultId: "R3", tool: "pnl", sources: ["polymarket-intl"], size: 7 },
];

void test("the evidence: by tool, how much and from which sources", () => {
  assert.deepEqual(withheldSummary(viewed), [
    { tool: "pnl", sources: ["nflverse", "polymarket-intl"], results: 2, chars: 17 },
    { tool: "create_preview", sources: ["polymarket-intl"], results: 1, chars: 5 },
  ]);
});

void test("the line names the end, tools, effect and sources, and holds nothing that was read", () => {
  const line = turnLine("c-1", 2, {
    mode: "model",
    sources: viewed.map((v) => ({ ...v, input: { q: PLANTED }, data: PLANTED })),
    checks: { faithfulness: null, rules: [], withheld: withheldSummary(viewed) },
  });
  const said = JSON.stringify(line);
  assert.ok(!said.includes(PLANTED));
  assert.equal(line.key, "c-1 2");
  assert.match(said, /tools run: pnl, create_preview/);
  assert.match(said, /paper workflow only \(create_preview\)/);
  assert.match(said, /sources not cleared: nflverse, polymarket-intl/);
});

void test("only an answer written behind the gate on the new loop is told again to a model", () => {
  const on = { withheld: [] };
  assert.equal(wasScreened({ mode: "model", checks: on }), true);
  assert.equal(wasScreened({ mode: "table", checks: on }), false, "a table prints the results");
  for (const checks of [null, {}, { withheld: 1 }, "x"])
    assert.equal(wasScreened({ mode: "model", checks }), false, "the existing loop");
});

void test("D-205 rollback: an answer written from a source that is closed again is not sent back", () => {
  const src = [{ tool: "risk_status" }, { tool: "nfl_table" }];
  const turn = (withheld: unknown[]) => ({ mode: "model", checks: { withheld }, sources: src });
  const denied = (tool: string) => (tool === "risk_status" ? ["espn-site-api"] : []);
  const open = () => [];
  // Written while the source was open: nothing was withheld then.
  assert.equal(screenedNow(turn([]), open), true, "still open");
  assert.equal(screenedNow(turn([]), denied), false, "closed again");
  // Written while it was closed: the result was withheld, so the answer holds none of it.
  assert.equal(screenedNow(turn([{ tool: "risk_status" }]), denied), true);
  assert.equal(screenedNow({ mode: "table", checks: { withheld: [] }, sources: src }, open), false);
  assert.equal(screenedNow({ mode: "model", checks: { withheld: [] }, sources: "?" }, open), false);
  assert.equal(screenedNow({ mode: "model", checks: null, sources: src }, open), false);
});

void test("D-205 rollback: every answer written while the overrides were on is kept back once they are off", () => {
  // It read nothing itself: it summarised the answer before it.
  const follow = { mode: "model", checks: { withheld: [], founderOverrides: true }, sources: [] };
  const none = () => [];
  assert.equal(screenedNow(follow, none, true), true);
  assert.equal(screenedNow(follow, none, false), false);
  // An answer from before the overrides is sent as it always was.
  const before = { mode: "model", checks: { withheld: [] }, sources: [] };
  assert.equal(screenedNow(before, none, false), true);
});
