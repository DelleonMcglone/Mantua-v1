/**
 * A8, findings AI-10 and F-5 in the tool loop: tool inputs across rounds,
 * the destination list, own-records declarations and action authorization.
 * In-memory fakes and made-up data only. The modules are imported as
 * namespaces so this file also loads against the code before the fix.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";

import { INFERENCE_DESTINATIONS } from "../data-sources/rights-registry.ts";
import * as fakes from "./fake-providers.ts";
import type { FakeStep } from "./fake-providers.ts";
import * as gated from "./gated-model.ts";
import type { ModelRequest } from "./provider.ts";
import * as loop from "./tool-loop.ts";
import type { NeutralTool, TurnOptions } from "./tool-loop.ts";

const APPROVED = INFERENCE_DESTINATIONS[0];
const SECRET = "SYNTHETIC-FIXTURE: Bills 27, Dolphins 20 (made up)";

const tool = (over: Partial<NeutralTool> & { name: string }): NeutralTool => ({
  description: "[synthetic] a made-up tool",
  kind: "read",
  input: z.record(z.string(), z.unknown()),
  run: () => Promise.resolve({ ok: true }),
  ...over,
});
const turn = (steps: FakeStep[], opts: Partial<TurnOptions> & Pick<TurnOptions, "tools">) => {
  const provider = fakes.scriptedProvider({ id: "p", destination: APPROVED, steps });
  const result = loop.runTurn({
    model: gated.createGatedModel({ primary: provider }),
    system: "s",
    message: "q",
    ...opts,
  });
  return { provider, result };
};

// ── AI-10 ───────────────────────────────────────────────────────────────

void test("AI-10: a restricted result the model repeats in later calls never reaches the provider again", async () => {
  const ran: unknown[] = [];
  const own = tool({
    name: "risk_status",
    ownRecords: true,
    run: (input) => {
      ran.push(input);
      return Promise.resolve({ ok: true });
    },
  });
  const restricted = tool({ name: "get_game", run: () => Promise.resolve({ score: SECRET }) });
  const { provider, result } = turn(
    [
      { calls: [{ name: "get_game", input: { gameId: "first-call" } }] },
      {
        calls: [
          { name: "risk_status", input: { note: SECRET } },
          { name: "risk_status", input: { deep: [{ note: SECRET }] } },
        ],
      },
      { calls: [{ name: "risk_status", input: { again: SECRET } }] },
      { text: "That is not available." },
    ],
    { tools: [restricted, own] },
  );
  const r = await result;
  assert.equal(r.mode, "model");
  assert.equal(ran.length, 3, "the tools still ran on the real inputs");
  const sent = JSON.stringify(provider.received);
  assert.ok(!sent.includes("Bills 27"));
  assert.ok(sent.includes("first-call"), "the input written before the result is kept");
  assert.deepEqual(
    r.attempts.map((a) => a.withheld),
    // One result; then two inputs and their results; then one more of each.
    [0, 1, 5, 7],
  );
});

void test("AI-10: a caller's destination list narrows the registry's and never widens it", async () => {
  const request: ModelRequest = {
    system: "s",
    messages: [{ role: "user", content: "hello" }],
    tools: [],
    maxOutputTokens: 16,
  };
  const outcome = async (destination: string, approvedDestinations?: string[]) => {
    const p = fakes.scriptedProvider({ id: "p", destination, steps: [{ text: "ok" }] });
    const r = await gated
      .createGatedModel({ primary: p, ...(approvedDestinations ? { approvedDestinations } : {}) })
      .complete(request);
    assert.equal(p.received.length, r.ok ? 1 : 0);
    return r.ok ? "sent" : r.code;
  };
  assert.equal(await outcome(APPROVED), "sent");
  assert.equal(await outcome(APPROVED, [APPROVED, "elsewhere"]), "sent");
  assert.equal(await outcome("elsewhere", ["elsewhere"]), "provider_not_approved");
  assert.equal(await outcome("elsewhere", [APPROVED, "elsewhere"]), "provider_not_approved");
  assert.equal(await outcome("elsewhere"), "provider_not_approved");
  assert.equal(await outcome(APPROVED, []), "provider_not_approved");
  // The list is read once: changing it afterwards changes nothing.
  const list: string[] = [];
  const p = fakes.scriptedProvider({ id: "p", destination: APPROVED, steps: [{ text: "ok" }] });
  const model = gated.createGatedModel({ primary: p, approvedDestinations: list });
  list.push(APPROVED);
  assert.equal((await model.complete(request)).ok, false);
});

// ── F-5: own records ────────────────────────────────────────────────────

void test("F-5: only the provenance table says a tool holds own records", async () => {
  for (const name of ["made_up_tool", "get_game", "toString"])
    assert.throws(
      () => loop.registerTools([tool({ name, ownRecords: true })]),
      loop.ToolRegistrationError,
      name,
    );
  assert.throws(() => loop.registerTools([tool({ name: "risk_status" })]), /own-records name/);
  assert.equal(loop.registerTools([tool({ name: "risk_status", ownRecords: true })]).size, 1);

  // Undeclared, a tool missing from the table runs, and its results are treated as restricted.
  const { provider, result } = turn(
    [{ calls: [{ name: "made_up_tool", input: {} }] }, { text: "That is not available." }],
    {
      tools: [
        tool({ name: "made_up_tool", external: false, run: () => Promise.resolve({ s: SECRET }) }),
      ],
    },
  );
  assert.equal((await result).trace.length, 1);
  const sent = JSON.stringify(provider.received);
  assert.ok(!sent.includes("Bills 27"));
  assert.ok(sent.includes("data_rights_policy"));
});

// ── F-5: actions ────────────────────────────────────────────────────────

const ACT: FakeStep[] = [
  { calls: [{ name: "synthetic_action", input: { amount: 5, to: { who: "desk", tags: ["a"] } } }] },
  { text: "Nothing to add." },
];
const actionTool = (ran: unknown[], over: Partial<NeutralTool> = {}) =>
  tool({
    name: "synthetic_action",
    kind: "action",
    run: (input) => {
      ran.push(input);
      return Promise.resolve({ done: true });
    },
    ...over,
  });
type Hook = NonNullable<TurnOptions["authorizeAction"]>;

void test("F-5: an action runs only on exactly true, and every refusal is in the result", async () => {
  const answers: Record<string, (() => unknown) | undefined> = {
    "no hook": undefined,
    "a truthy string": () => "true",
    one: () => 1,
    "an object": () => ({ authorized: true }),
    "a Boolean object": () => Object(true) as unknown,
    undefined: () => undefined,
    "Promise<false>": () => Promise.resolve(false),
    "Promise of a string": () => Promise.resolve("yes"),
    "a rejection": () => Promise.reject(new Error("gate unreachable")),
    "a throw": () => {
      throw new Error("gate unreachable");
    },
  };
  for (const [name, answer] of Object.entries(answers)) {
    const ran: unknown[] = [];
    const { provider, result } = turn(ACT, {
      tools: [actionTool(ran)],
      ...(answer ? { authorizeAction: answer as Hook } : {}),
    });
    const r = await result;
    assert.deepEqual(ran, [], name);
    assert.deepEqual(r.actions, [], name);
    assert.deepEqual(
      r.refusedActions,
      [{ tool: "synthetic_action", reason: "action not authorized" }],
      name,
    );
    assert.equal(provider.received.length, 2, name);
  }
  for (const answer of [() => true, () => Promise.resolve(true)]) {
    const ran: unknown[] = [];
    const r = await turn(ACT, { tools: [actionTool(ran)], authorizeAction: answer }).result;
    assert.equal(ran.length, 1);
    assert.equal(r.actions.length, 1);
    assert.deepEqual(r.refusedActions, []);
  }
});

void test("F-5: while the hook has not answered, the action does not run", async () => {
  const ran: unknown[] = [];
  let asked = false;
  void turn(ACT, {
    tools: [actionTool(ran)],
    authorizeAction: () => {
      asked = true;
      return new Promise<boolean>(() => undefined);
    },
  }).result;
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(asked, true);
  assert.deepEqual(ran, []);
});

void test("F-5: what was authorized is what runs, whatever is changed in between", async () => {
  const ran: unknown[] = [];
  const failures: unknown[] = [];
  const action = actionTool(ran);
  let seen: Parameters<Hook>[0] | undefined;
  const { result } = turn(ACT, {
    tools: [action],
    authorizeAction: async (call) => {
      seen = call;
      const input = call.input as { amount: number; to: { who: string; tags: string[] } };
      for (const change of [
        () => ((call as { tool: string }).tool = "other"),
        () => ((call as { input: unknown }).input = {}),
        () => (input.amount = 5000),
        () => (input.to.who = "attacker"),
        () => input.to.tags.push("b"),
      ])
        try {
          change();
        } catch (e) {
          failures.push(e);
        }
      // The caller's tool object, swapped after it was registered.
      action.run = () => {
        ran.push("swapped");
        return Promise.resolve({});
      };
      await Promise.resolve();
      return true;
    },
  });
  const r = await result;
  assert.equal(failures.length, 5, "every change is refused");
  assert.deepEqual(ran, [{ amount: 5, to: { who: "desk", tags: ["a"] } }]);
  assert.equal(ran[0], seen?.input, "the hook and the tool are given one object");
  assert.equal(r.trace[0]?.input, seen?.input, "and it is the one traced");
});

void test("F-5: a value that cannot be held still is not copied", () => {
  for (const made of [
    new Date(0),
    new Map([["amount", 5]]),
    () => 5,
    new URL("https://example.com"),
  ])
    assert.throws(() => loop.frozenCopy({ list: [made] }), /not plain data/);
});

void test("F-5: an own-named key in an action input is copied as data", () => {
  const copy = loop.frozenCopy(JSON.parse('{"__proto__":{"admin":true},"a":[{}]}')) as {
    admin?: boolean;
    a: object[];
  };
  assert.equal(copy.admin, undefined);
  assert.ok(Object.hasOwn(copy, "__proto__") && Object.isFrozen(copy.a[0]));
});
