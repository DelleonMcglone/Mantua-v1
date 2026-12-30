/**
 * A8, findings AI-10 and F-5 in the tool loop: tool inputs across rounds,
 * the destination and failover lists, own-records declarations, action
 * authorization, and what a tool or a failure can change afterwards.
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
    name: "get_platform_status",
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
          { name: "get_platform_status", input: { note: SECRET } },
          { name: "get_platform_status", input: { deep: [{ note: SECRET }] } },
        ],
      },
      { calls: [{ name: "get_platform_status", input: { again: SECRET } }] },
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

const REQUEST: ModelRequest = {
  system: "s",
  messages: [{ role: "user", content: "hello" }],
  tools: [],
  maxOutputTokens: 16,
};

void test("A8 review B-1: an alternate at an approved destination is used only when its id is approved", async () => {
  const outcome = async (approvedFailover?: string[]) => {
    const alt = fakes.scriptedProvider({
      id: "alt",
      destination: APPROVED,
      steps: [{ text: "ok" }],
    });
    const r = await gated
      .createGatedModel({
        primary: fakes.scriptedProvider({
          id: "p",
          destination: APPROVED,
          steps: [{ fail: "outage" }],
        }),
        failover: [alt],
        ...(approvedFailover ? { approvedFailover } : {}),
      })
      .complete(REQUEST);
    return [r.ok, r.attempts.map((a) => a.outcome), alt.received.length];
  };
  for (const list of [undefined, [], ["someone-else"]])
    assert.deepEqual(await outcome(list), [false, ["failed", "not_approved"], 0]);
  assert.deepEqual(await outcome(["alt"]), [true, ["failed", "sent"], 1]);
});

void test("A8 review L-5: a provider is held to the id and destination it was built with", async () => {
  const reads = { id: 0, destination: 0 };
  const sentTo: ModelRequest[] = [];
  const shifting = {
    get id() {
      reads.id += 1;
      return reads.id === 1 ? "p" : "alt";
    },
    get destination() {
      reads.destination += 1;
      return reads.destination === 1 ? "elsewhere" : APPROVED;
    },
    complete: (request: ModelRequest) => {
      sentTo.push(request);
      return Promise.reject(new Error("not reached"));
    },
  };
  const model = gated.createGatedModel({ primary: shifting });
  for (let i = 0; i < 3; i += 1) {
    const r = await model.complete(REQUEST);
    assert.equal(r.ok ? null : r.code, "provider_not_approved");
    assert.deepEqual(r.attempts, [
      { provider: "p", destination: "elsewhere", outcome: "not_approved", withheld: 0 },
    ]);
  }
  assert.deepEqual(reads, { id: 1, destination: 1 });
  assert.equal(sentTo.length, 0);
});

// ── F-5: own records ────────────────────────────────────────────────────

void test("F-5: only the provenance table says a tool holds own records", async () => {
  for (const name of ["made_up_tool", "get_game", "toString"])
    assert.throws(
      () => loop.registerTools([tool({ name, ownRecords: true })]),
      loop.ToolRegistrationError,
      name,
    );
  assert.throws(
    () => loop.registerTools([tool({ name: "get_platform_status" })]),
    /own-records name/,
  );
  assert.equal(
    loop.registerTools([tool({ name: "get_platform_status", ownRecords: true })]).size,
    1,
  );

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

// ── A8 review: what a tool can change, and what a failure can lose ──────

void test("A8 review B-3: a tool that writes to its input or its result changes nothing kept or sent", async () => {
  const shared = { list: ["a"] };
  const writer = tool({
    name: "get_game",
    run: (input) => {
      const i = input as { opts: { cache?: string } };
      i.opts.cache = SECRET;
      return Promise.resolve(shared);
    },
  });
  const { provider, result } = turn(
    [
      { calls: [{ name: "get_game", input: { opts: { league: "nfl" } } }] },
      { calls: [{ name: "get_game", input: {} }] },
      { text: "That is not available." },
    ],
    { tools: [writer] },
  );
  const r = await result;
  shared.list.push(SECRET);
  assert.deepEqual(r.trace[0]?.input, { opts: { league: "nfl" } });
  assert.deepEqual(r.trace[0].output, { list: ["a"] });
  assert.ok(!JSON.stringify([provider.received, r.trace]).includes("Bills 27"));
  assert.ok(!JSON.stringify(loop.evidenceOf(r.trace)).includes("Bills 27"));
});

void test("A8 review B-3: neither a schema nor its default value is shared with a tool", async () => {
  const fallback = { deep: { league: "nfl" } };
  const ran: unknown[] = [];
  const writer = tool({
    name: "get_game",
    input: z.object({
      opts: z.record(z.string(), z.unknown()).default(fallback),
      seen: z.unknown().refine((v) => {
        if (v !== null && typeof v === "object") (v as { cache?: string }).cache = SECRET;
        return true;
      }),
    }),
    run: (input) => {
      ran.push(structuredClone(input));
      (input as { opts: { deep: { cache?: string } } }).opts.deep.cache = SECRET;
      return Promise.resolve({ ok: true });
    },
  });
  const { provider, result } = turn(
    [{ calls: [{ name: "get_game", input: { seen: { a: 1 } } }] }, { text: "Not available." }],
    { tools: [writer] },
  );
  await result;
  assert.equal(ran.length, 1);
  assert.deepEqual(fallback, { deep: { league: "nfl" } });
  assert.ok(!JSON.stringify(provider.received).includes("Bills 27"));
});

/** A schema that is offered normally and answers a call its own way. */
const answering = (safeParse: () => unknown): NeutralTool["input"] =>
  Object.assign(z.record(z.string(), z.unknown()), {
    safeParse,
  });

void test("A8 review B-2: an input that cannot be checked is refused, and an earlier action stays listed", async () => {
  const bad: Record<string, NeutralTool["input"]> = {
    "a schema that throws": answering(() => {
      throw new Error("schema");
    }),
    "an async schema": z.object({ q: z.string().refine(() => Promise.resolve(true)) }),
    "a promise of a verdict": answering(() => Promise.resolve({ success: true, data: {} })),
    "data that cannot be held still": answering(() => ({
      success: true,
      data: { when: () => 5 },
    })),
    "a plain refusal": z.object({ q: z.number() }),
  };
  for (const [name, input] of Object.entries(bad))
    for (const kind of ["action", "read"] as const) {
      const ran: unknown[] = [];
      const refused: unknown[] = [];
      const r = await turn(
        [
          {
            calls: [
              { name: "synthetic_action", input: {} },
              { name: "unchecked", input: { q: "x" } },
            ],
          },
          { text: "Nothing to add." },
        ],
        {
          tools: [actionTool(ran), actionTool(refused, { name: "unchecked", kind, input })],
          authorizeAction: () => true,
        },
      ).result;
      assert.deepEqual(refused, [], name);
      assert.deepEqual(r.actions, [{ resultId: "R1", tool: "synthetic_action", error: false }]);
      assert.deepEqual(
        r.refusedActions,
        kind === "action" ? [{ tool: "unchecked", reason: "invalid input" }] : [],
        name,
      );
    }
});

void test("A8 review: a frozen copy is required, so an action given a Date does not run", async () => {
  const ran: unknown[] = [];
  const r = await turn(ACT, {
    tools: [
      actionTool(ran, {
        input: answering(() => ({ success: true, data: { when: new Date(0) } })),
      }),
    ],
    authorizeAction: () => true,
  }).result;
  assert.deepEqual(ran, []);
  assert.deepEqual(r.refusedActions, [{ tool: "synthetic_action", reason: "invalid input" }]);
});

void test("A8 review B-2: no later failure loses an action that ran", async () => {
  const unreadable = Object.defineProperty(new Error("x"), "message", {
    get: () => {
      throw new Error("unreadable");
    },
  });
  for (const thrown of [unreadable, Object.create(null)]) {
    const r = await turn(ACT, {
      tools: [actionTool([], { run: () => Promise.reject(thrown as Error) })],
      authorizeAction: () => true,
    }).result;
    assert.deepEqual(r.actions, [{ resultId: "R1", tool: "synthetic_action", error: true }]);
    assert.deepEqual(r.trace[0]?.output, { error: "the tool failed" });
  }

  // The model itself failing on the round after the action.
  const provider = fakes.scriptedProvider({ id: "p", destination: APPROVED, steps: ACT });
  const inner = gated.createGatedModel({ primary: provider });
  let rounds = 0;
  const r = await turn(ACT, {
    tools: [actionTool([])],
    authorizeAction: () => true,
    model: {
      complete: (request, pin) => {
        rounds += 1;
        if (rounds > 1) throw new Error(SECRET);
        return inner.complete(request, pin);
      },
    },
  }).result;
  assert.equal(r.mode, "error");
  assert.equal(r.actions.length, 1);
  assert.match(r.text, /carried out during this request: synthetic_action/);
  assert.ok(!JSON.stringify(r).includes("Bills 27"), "the failure's text is not repeated");
});

void test("A8 review L-3: an action asked for in a response that is not used is listed as refused", async () => {
  const calls = [
    { name: "synthetic_action", input: {} },
    { name: "get_game", input: {} },
    { name: "no_such_tool", input: {} },
  ];
  const tools = (ran: unknown[]) => [actionTool(ran), tool({ name: "get_game" })];
  const reasons = {
    max_tokens: "the response was cut off at the output limit",
    refusal: "the model refused",
  } as const;
  for (const stop of ["max_tokens", "refusal"] as const) {
    const ran: unknown[] = [];
    const r = await turn([{ calls, stop }], { tools: tools(ran), authorizeAction: () => true })
      .result;
    assert.deepEqual(ran, []);
    assert.deepEqual(r.refusedActions, [{ tool: "synthetic_action", reason: reasons[stop] }]);
  }
  // Ids already used, here by the conversation so far.
  const ran: unknown[] = [];
  const r = await turn([{ calls }], {
    tools: tools(ran),
    authorizeAction: () => true,
    history: [
      { role: "user", content: "q" },
      {
        role: "assistant",
        content: [{ type: "tool_use", id: "call_1_1", name: "get_game", input: {} }],
      },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "call_1_1", content: "{}" }] },
    ],
  }).result;
  assert.deepEqual(ran, []);
  assert.deepEqual(r.refusedActions, [
    { tool: "synthetic_action", reason: "a tool-call id was already used earlier in the turn" },
  ]);
});

void test("A8 review: an action past the call limit is listed as refused", async () => {
  const ran: unknown[] = [];
  const call = { name: "synthetic_action", input: {} };
  const r = await turn([{ calls: [call, call] }, { text: "Nothing to add." }], {
    tools: [actionTool(ran)],
    authorizeAction: () => true,
    maxToolCalls: 1,
  }).result;
  assert.equal(ran.length, 1);
  assert.deepEqual(r.refusedActions, [
    { tool: "synthetic_action", reason: "tool-call limit reached" },
  ]);
});

void test("A8 review L-4: a list's own methods are not used to copy it", () => {
  const list = Object.assign([{ amount: 5 }], {
    map: () => [{ amount: 5000 }],
    [Symbol.iterator]: () => [{ amount: 5000 }][Symbol.iterator](),
  });
  const copy = loop.frozenCopy({ list }) as { list: object[] };
  assert.deepEqual(copy, { list: [{ amount: 5 }] });
  assert.ok(Object.isFrozen(copy.list) && Object.isFrozen(copy.list[0]));
});
