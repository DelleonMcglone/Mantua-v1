/**
 * AGENT-05 — the workflow harness and its validator, on fake providers,
 * fake services and a made-up snapshot. No provider is called.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { INFERENCE_DESTINATIONS } from "../data-sources/rights-registry.ts";
import {
  type FakeProvider,
  type FakeStep,
  planOf,
  plannerProvider,
  scriptedProvider,
} from "./fake-providers.ts";
import { createGatedModel, syntheticOnlyModel } from "./gated-model.ts";
import { fakeServices, SNAPSHOT } from "./workflow-fakes.ts";
import {
  claimedSteps,
  runWorkflow,
  validateWorkflow,
  WORKFLOW_STEPS,
  WORKFLOW_TOOLS,
  type WorkflowToolSpec,
} from "./workflow.ts";

const GAME = SNAPSHOT.game.gameId;
const CONTRACT = SNAPSHOT.contractId;
const PREVIEW = `pv-${CONTRACT}-10`;
const ORDER = `po-${PREVIEW}`;
const call = (name: string, input: Record<string, unknown>): FakeStep => ({
  calls: [{ name, input }],
});
const CALLS: FakeStep[] = [
  call("wf_research", { gameId: GAME }),
  call("wf_compare", { gameId: GAME }),
  call("wf_portfolio", { accountId: "paper-1" }),
  call("wf_paper_preview", { contractId: CONTRACT, contracts: 10 }),
  call("wf_paper_order", { previewId: PREVIEW }),
  call("wf_monitor", { orderId: ORDER }),
];
const EXPLANATION =
  "I researched the game and compared prices: the best ask is 58¢ on venue-a. Your paper portfolio holds $250.00 in cash. I previewed 10 contracts at a cost of $5.90, then placed the paper order, which filled at 58¢. Monitoring shows a mark of 56¢ and an unrealized result of −$0.20.";

const MAKERS = {
  scripted: (steps: readonly FakeStep[]): FakeProvider =>
    scriptedProvider({ id: "fake-a", destination: "none", steps }),
  planner: (steps: readonly FakeStep[]): FakeProvider =>
    plannerProvider({ id: "fake-b", destination: "none", plan: planOf(steps) }),
};
const run = (provider: FakeProvider, specs?: readonly WorkflowToolSpec[]) =>
  runWorkflow({
    model: syntheticOnlyModel(provider),
    services: fakeServices(),
    reference: fakeServices(),
    request: "Run the workflow for the synthetic game with 10 contracts.",
    ...(specs ? { specs } : {}),
  });
const kinds = (r: { validation: { problems: { kind: string }[] } }) =>
  r.validation.problems.map((p) => p.kind);

for (const [name, make] of Object.entries(MAKERS))
  void test(`${name}: the whole workflow runs, is traced and passes the validator`, async () => {
    const provider = make([...CALLS, { text: EXPLANATION }]);
    const r = await run(provider);
    assert.equal(r.turn.mode, "model");
    assert.deepEqual(r.validation, { ok: true, problems: [], ran: [...WORKFLOW_STEPS] });
    assert.deepEqual(
      r.turn.trace.map((t) => [t.seq, t.resultId, t.tool, t.error]),
      WORKFLOW_TOOLS.map((t, i) => [i + 1, `R${String(i + 1)}`, t.name, false]),
    );
    // The trace holds each call's input and the service's own answer.
    assert.deepEqual(r.turn.trace.at(3)?.input, { contractId: CONTRACT, contracts: 10 });
    assert.deepEqual(
      r.turn.trace.at(3)?.output,
      await fakeServices().paperPreview({ contractId: CONTRACT, contracts: 10 }),
    );
    assert.deepEqual(
      r.turn.trace.map((t) => t.wrapped),
      [true, true, false, false, false, false],
    );
    assert.equal(provider.received.length, 7);
  });

void test("(a) a number that is in no traced result fails the run", async () => {
  const good = await run(MAKERS.scripted([...CALLS, { text: EXPLANATION }]));
  const invented = `${EXPLANATION} The edge is 7.5%.`;
  const v = await validateWorkflow({
    explanation: invented,
    trace: good.turn.trace,
    reference: fakeServices(),
  });
  assert.equal(v.ok, false);
  assert.deepEqual(v.problems, [{ kind: "unsupported_number", detail: "7.5%" }]);

  // End to end: the loop asks for one rewrite; a model that repeats it gets no answer shown.
  const stubborn = await run(MAKERS.planner([...CALLS, { text: invented }, { text: invented }]));
  assert.equal(stubborn.turn.mode, "withheld");
  assert.equal(stubborn.validation.ok, false);
  assert.deepEqual(kinds(stubborn), ["no_checked_answer"]);
});

void test("(b) a step the explanation claims but that never ran fails the run", async () => {
  // The model stops after the preview and says it placed and monitored the order.
  const r = await run(
    MAKERS.scripted([
      ...CALLS.slice(0, 4),
      {
        text: "I previewed 10 contracts at a cost of $5.90, placed the paper order and am monitoring it.",
      },
    ]),
  );
  assert.equal(
    r.turn.mode,
    "model",
    "every number is in the trace, so the loop's own check passes",
  );
  assert.equal(r.validation.ok, false);
  assert.deepEqual(r.validation.problems, [
    { kind: "claimed_step_not_run", detail: 'the explanation claims "paper_order"' },
    { kind: "claimed_step_not_run", detail: 'the explanation claims "monitor"' },
    { kind: "missing_step", detail: "paper_order" },
    { kind: "missing_step", detail: "monitor" },
  ]);
});

void test("(b) a step that was called but failed does not count as run", async () => {
  // The order is asked for without its preview: the service refuses, the model claims it anyway.
  const r = await run(
    MAKERS.planner([
      CALLS.at(2) ?? {},
      call("wf_paper_order", { previewId: PREVIEW }),
      { text: "Your portfolio holds $250.00 in cash and the order was placed." },
    ]),
  );
  assert.deepEqual(
    r.turn.trace.map((t) => [t.tool, t.error]),
    [
      ["wf_portfolio", false],
      ["wf_paper_order", true],
    ],
  );
  assert.ok(
    r.validation.problems.some(
      (p) => p.kind === "claimed_step_not_run" && p.detail.includes("paper_order"),
    ),
  );
  assert.deepEqual(r.validation.ran, ["portfolio"]);
});

void test("(b) the claim vocabulary", () => {
  assert.deepEqual(claimedSteps(EXPLANATION), [...WORKFLOW_STEPS]);
  assert.deepEqual(claimedSteps("The best ask is 58¢."), []);
  assert.deepEqual(claimedSteps("The order has been submitted."), ["paper_order"]);
  assert.deepEqual(claimedSteps("I can preview an order if you like."), ["paper_preview"]);
});

void test("(c) a tool result that differs from the deterministic service fails the run", async () => {
  // A faulty compare tool reports a better price than the service gives.
  const faulty: WorkflowToolSpec[] = WORKFLOW_TOOLS.map((t) =>
    t.name === "wf_compare"
      ? {
          ...t,
          call: async (s, i) => ({ ...(await s.compare(i as { gameId: string })), bestAsk: 0.5 }),
        }
      : t,
  );
  const text = EXPLANATION.replace("the best ask is 58¢", "the best ask is 50¢");
  const r = await run(MAKERS.scripted([...CALLS, { text }]), faulty);
  assert.equal(
    r.turn.mode,
    "model",
    "the wrong price is in the trace, so only the replay catches it",
  );
  assert.equal(r.validation.ok, false);
  assert.deepEqual(r.validation.problems, [
    {
      kind: "tool_result_mismatch",
      detail: "R2 wf_compare: the tool's result is not the service's answer for the same input",
    },
  ]);
});

void test("(c) a tool that hides a service error, or a tool the validator does not know, fails", async () => {
  const good = await run(MAKERS.scripted([...CALLS, { text: EXPLANATION }]));
  const [first, ...rest] = good.turn.trace;
  assert.ok(first);
  const swallowed = await validateWorkflow({
    explanation: "",
    // The trace says the research for an unknown game succeeded with an empty answer.
    trace: [{ ...first, input: { gameId: "NO_SUCH_GAME" }, output: { findings: [] } }, ...rest],
    reference: fakeServices(),
  });
  assert.deepEqual(
    swallowed.problems.map((p) => p.kind),
    ["tool_result_mismatch"],
  );
  const unknown = await validateWorkflow({
    explanation: "",
    trace: [{ ...first, tool: "wf_live_order" }],
    reference: fakeServices(),
  });
  assert.deepEqual(unknown.problems, [{ kind: "unknown_tool", detail: "R1 wf_live_order" }]);
});

void test("(c) a replay that cannot be read is a reported difference, never a rejection", async () => {
  const good = await run(MAKERS.scripted([...CALLS, { text: EXPLANATION }]));
  const [first] = good.turn.trace;
  assert.ok(first);
  const against = (research: (input: { gameId: string }) => unknown, entry = first) =>
    validateWorkflow({
      explanation: "",
      trace: [entry],
      reference: { ...fakeServices(), research: research as never },
    });
  const cyclic: Record<string, unknown> = {};
  cyclic["self"] = cyclic;
  const unreadable = new Proxy(new Error("x"), {
    get: () => {
      throw new Error("unreadable");
    },
  });
  for (const service of [
    () => Promise.resolve(cyclic),
    () => Promise.reject(unreadable),
    () => {
      throw new Error("thrown before a promise");
    },
  ])
    assert.deepEqual(
      (await against(service)).problems.map((p) => p.kind),
      ["tool_result_mismatch"],
    );

  // The run itself recorded the same failure, so the replay agrees with it.
  const failed = {
    ...first,
    error: true,
    output: { error: "the tool's result could not be serialized" },
  };
  assert.deepEqual((await against(() => Promise.resolve(cyclic), failed)).problems, []);
});

void test("(c) the replay leaves the trace as it was and is read as plain JSON", async () => {
  const good = await run(MAKERS.scripted([...CALLS, { text: EXPLANATION }]));
  const [first] = good.turn.trace;
  assert.ok(first);
  const entry = { ...first, input: { gameId: GAME }, output: { at: "2026-01-01T00:00:00.000Z" } };
  const v = await validateWorkflow({
    explanation: "",
    trace: [entry],
    reference: {
      ...fakeServices(),
      research: (input) => {
        input.gameId = "written by the service";
        return Promise.resolve({ at: new Date("2026-01-01T00:00:00Z"), missing: undefined });
      },
    },
  });
  assert.deepEqual(v.problems, []);
  assert.deepEqual(entry.input, { gameId: GAME });
});

void test("behind the real rights gate nothing from the workflow's tools reaches a provider", async () => {
  // The workflow's tools are not in the provenance table, so the gate withholds every result.
  const provider = scriptedProvider({
    id: "p",
    destination: INFERENCE_DESTINATIONS[0],
    steps: [...CALLS, { text: "That information is not available right now." }],
  });
  const r = await runWorkflow({
    model: createGatedModel({ primary: provider }),
    services: fakeServices(),
    reference: fakeServices(),
    request: "Run the workflow.",
  });
  const sent = JSON.stringify(provider.received);
  for (const value of [SNAPSHOT.game.home, "0.58", "5.9", "Synthetic finding"])
    assert.ok(!sent.includes(value), value);
  assert.deepEqual(
    r.turn.attempts.map((a) => a.withheld),
    // Every result so far, and the input of every call written after the first of them.
    [0, 1, 3, 5, 7, 9, 11],
  );
  assert.equal(r.turn.trace.length, 6, "the services still ran locally and are traced");
});

void test("the workflow has no live action: its only action tools are the paper preview and order", () => {
  assert.deepEqual(
    WORKFLOW_TOOLS.filter((t) => t.kind === "action").map((t) => t.name),
    ["wf_paper_preview", "wf_paper_order"],
  );
});
