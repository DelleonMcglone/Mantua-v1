/** B4: which of Mantua's own fields are taken from a result, with restricted values planted beside them. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { TOOLS_WITH_FIELDS, modelView, VIEW_STEPS } from "../inference-gate/model-view.ts";
import { STEP_KINDS } from "../decisions/state.ts";
import { limitsAt } from "../risk/policy.ts";
import { SPORTS_AGENT_VIEWS } from "../sports-agent/own-fields.ts";
import { ownFieldsOf, VIEWED_TOOLS } from "./model-views.ts";

const NOW = Date.parse("2026-12-29T15:00:00Z");
const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const D = `D-${ID}`;
const openIn = `/ops/flow?d=${D}`;
const preview = {
  id: `pv-${ID}`,
  expiresAt: "2026-12-29T18:00:00.000Z",
  confirmIn: `/ops/preview?id=pv-${ID}`,
  blocked: ["LEAK price moved"],
  price: 0.4242,
};
const view = (tool: string, output: unknown) =>
  modelView(tool, "R1", "done", ownFieldsOf(tool, output, NOW));
const DECISION = {
  decision: { id: D, gameId: "2026_17_LEAK_LEAK", contractId: "4242" },
  status: "settled",
  next: "call",
  openIn,
  timeline: [
    { at: "2026-12-29T10:00:00.000Z", kind: "opened", summary: "LEAK" },
    { at: "2026-12-29T11:00:00.000Z", kind: "event", summary: "LEAK" },
    { at: "2026-12-29T12:00:00.000Z", kind: "settled", summary: "LEAK" },
  ],
  previews: [{ id: preview.id, expiresAt: preview.expiresAt, expired: false, price: 0.4242 }],
};

void test("the gate's list of tools is the assistant's and the Sports Agent's, and no tool is on both", () => {
  // Compared as lists, so a tool written by two surfaces would show twice.
  assert.deepEqual([...VIEWED_TOOLS, ...SPORTS_AGENT_VIEWS].sort(), [...TOOLS_WITH_FIELDS].sort());
});

void test("the steps a view names are the user's own: a source's news is not among them", () => {
  assert.deepEqual(
    STEP_KINDS.filter((k) => !(VIEW_STEPS as readonly string[]).includes(k)),
    ["event", "settled", "review"],
  );
});

void test("a decision: its id, the user's steps and previews, not that it settled", () => {
  for (const [tool, output] of [
    ["decisions", DECISION],
    ["open_decision", { resumed: true, ...DECISION }],
  ] as const) {
    const v = view(tool, output);
    assert.ok(v.data, tool);
    assert.doesNotMatch(v.content, /LEAK|4242|settled|"event"/);
    assert.match(v.content, /"kind":"opened"/);
  }
  const list = view("decisions", {
    decisions: [{ id: D, status: "settled", next: null, openIn, game: "LEAK" }],
  });
  assert.deepEqual(list.data, { decisions: [{ id: D, next: null, openIn }] });
});

void test("a preview: its id, time and link, never that it is blocked or at what price", () => {
  const v = view("create_preview", preview);
  assert.deepEqual(v.data, {
    id: preview.id,
    expiresAt: preview.expiresAt,
    confirmIn: preview.confirmIn,
  });
});

void test("a decision step: that it was recorded; one that was refused is not called done", () => {
  const ran = { decisionId: D, step: "preview", openIn, result: preview };
  const v = view("decision_step", ran);
  assert.doesNotMatch(v.content, /LEAK|4242/);
  assert.match(v.content, /"status":"done"/);
  assert.match(view("decision_step", { ...ran, refused: "LEAK" }).content, /done_with_error/);
  const broken = view("decision_step", { ...ran, result: { error: "LEAK" } });
  assert.match(broken.content, /done_with_error/, "a step whose module failed is not done");
});

void test("paper orders: the user's own ids and sides, never a state, price or fill", () => {
  const v = view("paper_orders", {
    orders: [
      { id: 7, side: "yes", kind: "limit", state: "filled", filled: 4242, contract: "LEAK" },
    ],
  });
  assert.deepEqual(v.data, { orders: [{ id: 7, side: "yes", kind: "limit", previewId: null }] });
});

void test("the risk policy is read from its file, whatever the result says", () => {
  const { data } = view("risk_status", { limits: { maxPctPerPosition: 0.99 }, equityUsd: 4242 });
  const { policy } = data as { policy: Record<string, unknown> };
  const l = limitsAt(NOW);
  assert.equal(policy["policyVersion"], l.policyVersion);
  assert.equal(policy["maxPctPerPosition"], l.maxPctPerPosition);
  assert.ok(!JSON.stringify(data).includes("4242"));
});

void test("governance: no model signal is approved, and the consensus is not counted as one", () => {
  assert.deepEqual(view("assess_contract", { call: "LEAK" }).data, { approvedModelSignals: 0 });
});

void test("a result of any other tool gives nothing", () => {
  for (const tool of ["pnl", "exposure", "compare_game", "constructor"])
    assert.equal(ownFieldsOf(tool, { id: 1 }, NOW), undefined);
});
