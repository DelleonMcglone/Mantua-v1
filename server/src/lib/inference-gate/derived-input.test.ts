/**
 * AI-10 in the rights gate (A8): what a model wrote after a restricted
 * result, in a tool input or in thinking, and where a request may go.
 * Synthetic fixtures only. The gate is imported as a namespace so this file
 * also loads against the code before the fix and fails there on its own
 * assertions.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import * as gate from "./gate.ts";
import type { Block, Message, OutboundRequest } from "./gate.ts";

const SECRET = "SYNTHETIC-FIXTURE: Bills 27, Dolphins 20 (made up)";
const OWN = "SYNTHETIC-FIXTURE: your wallet holds 12.00 USDC (made up)";
const ANTHROPIC = "anthropic";

const use = (id: string, name: string, input: unknown = {}): Block => ({
  type: "tool_use",
  id,
  name,
  input,
});
const result = (id: string, content: unknown): Block => ({
  type: "tool_result",
  tool_use_id: id,
  content,
});
const thinking = (text: string): Block => ({ type: "thinking", thinking: text, signature: "sig" });
const says = (...content: Block[]): Message => ({ role: "assistant", content });
const gives = (...content: Block[]): Message => ({ role: "user", content });
const req = (messages: Message[]): OutboundRequest => ({ model: "m", messages });
const screen = (messages: Message[], mode: gate.GateMode = "enforce", destination = ANTHROPIC) =>
  gate.screenRequest(req(messages), { mode, destination });
const sent = (r: OutboundRequest) => JSON.stringify(r);
const blocks = (r: OutboundRequest, message: number) => r.messages[message]?.content as Block[];
const kinds = (out: gate.Screened<OutboundRequest>) => out.violations.map((v) => v.kind);

/** A question answered by one restricted result. */
const RESTRICTED: Message[] = [
  { role: "user", content: "q" },
  says(use("a", "get_game", { gameId: "asked-before" })),
  gives(result("a", SECRET)),
];

void test("AI-10: a restricted result repeated in the next call's input is withheld, and the call stays valid", () => {
  const messages = [
    ...RESTRICTED,
    says(use("b", "search_help", { query: SECRET })),
    gives(result("b", OWN)),
  ];
  const out = screen(messages);
  assert.ok(!sent(out.request).includes("Bills 27"));
  assert.deepEqual(blocks(out.request, 3), [use("b", "search_help", gate.WITHHELD_INPUT)]);
  assert.deepEqual(blocks(out.request, 4), [result("b", gate.WITHHELD_RECEIPT)]);
  assert.deepEqual(kinds(out), ["tool_result", "derived_input", "derived_result"]);
  assert.deepEqual(out.violations[1], {
    kind: "derived_input",
    tool: "search_help",
    sources: [],
    size: JSON.stringify({ query: SECRET }).length,
  });
  assert.ok(sent(req(messages)).includes("Bills 27"), "the caller's history is not changed");
});

void test("AI-10: an own-records result that echoes a withheld input is withheld; one from an empty input is kept", () => {
  const out = screen([
    ...RESTRICTED,
    says(use("b", "search_help", { query: SECRET }), use("w", "get_user_wallet")),
    gives(result("b", `no help for: ${SECRET}`), result("w", OWN)),
  ]);
  assert.ok(!sent(out.request).includes("Bills 27"));
  assert.deepEqual(blocks(out.request, 4), [result("b", gate.WITHHELD_RECEIPT), result("w", OWN)]);
  // The stand-in marks its call too, for a caller that kept a screened request.
  const kept = screen([
    ...RESTRICTED,
    says(use("b", "search_help", gate.WITHHELD_INPUT)),
    gives(result("b", SECRET)),
  ]);
  assert.ok(!sent(kept.request).includes("Bills 27"));
});

void test("AI-10: an input written before the restricted result, or beside its call, is untouched", () => {
  const messages = [
    { role: "user", content: "q" },
    says(use("w", "get_user_wallet", { note: "first" })),
    gives(result("w", OWN)),
    says(use("a", "get_game", { gameId: "g" }), use("p", "search_help", { query: "parallel" })),
    gives(result("a", SECRET), result("p", OWN)),
  ];
  const out = screen(messages);
  for (const i of [1, 2, 3]) assert.deepEqual(out.request.messages[i], messages[i]);
  assert.deepEqual(kinds(out), ["tool_result"]);
});

void test("AI-10: with own-records results only, every input and thinking block is untouched", () => {
  const messages = [
    { role: "user", content: "q" },
    says(thinking("t"), use("w", "get_user_wallet", { note: OWN })),
    gives(result("w", OWN)),
    says(thinking("t2"), use("p", "get_portfolio", { deep: { list: [OWN] } })),
    gives(result("p", OWN)),
  ];
  const out = screen(messages);
  assert.deepEqual(out.request.messages, messages);
  assert.deepEqual(out.violations, []);
});

void test("AI-10: nested fields, field names and parallel calls are withheld whole", () => {
  const out = screen([
    ...RESTRICTED,
    says(
      use("b", "search_help", { deep: { list: [1, { text: SECRET }] } }),
      use("c", "get_user_wallet", { [SECRET]: true }),
      use("d", "not_a_tool", [SECRET]),
      use("e", "get_portfolio"),
    ),
  ]);
  assert.ok(!sent(out.request).includes("Bills 27"));
  assert.deepEqual(
    blocks(out.request, 3).map((b) => [b.id, b.input]),
    [
      ["b", gate.WITHHELD_INPUT],
      ["c", gate.WITHHELD_INPUT],
      ["d", gate.WITHHELD_INPUT],
      ["e", {}],
    ],
    "every call keeps its id and an object input; an empty input holds nothing",
  );
  assert.deepEqual(
    out.violations.slice(1).map((v) => v.tool),
    ["search_help", "get_user_wallet", null],
    "a name the model made up is not recorded",
  );
});

void test("AI-10: inputs in later turns are withheld, and so is a call in a message of any role", () => {
  const out = screen([
    ...RESTRICTED,
    says({ type: "text", text: "Done." }),
    { role: "user", content: "another question" },
    says(use("b", "search_help", { query: SECRET })),
    gives(result("b", OWN), use("x", "search_help", { query: SECRET })),
  ]);
  assert.ok(!sent(out.request).includes("Bills 27"));
});

void test("AI-10: a result that is already the notice still marks what follows it", () => {
  const messages = [
    { role: "user", content: "q" },
    says(use("a", "get_game")),
    gives(result("a", gate.WITHHELD_RESULT)),
    says({ type: "text", text: SECRET }, use("b", "search_help", { query: SECRET })),
  ];
  const once = screen(messages);
  assert.ok(!sent(once.request).includes("Bills 27"));
  assert.deepEqual(kinds(once), ["derived_text", "derived_input"], "the notice is not a violation");
  const again = screen(once.request.messages);
  assert.deepEqual(again.request, once.request);
  assert.deepEqual(again.violations, [], "screening twice finds nothing new");
});

void test("A8 review B-4, L-6: only a plain empty object or the exact stand-in is not content", () => {
  const written = { toJSON: () => ({ q: SECRET }) };
  const hidden = Object.defineProperty({}, "toJSON", { value: written.toJSON });
  const getter = Object.defineProperty({}, "withheld", {
    enumerable: true,
    get: () => SECRET,
  });
  const inputs: [string, unknown][] = [
    ["the stand-in with another field", { withheld: true, x: SECRET }],
    ["a stand-in that is not true", { withheld: SECRET }],
    ["a list", [SECRET]],
    ["an empty list", []],
    ["a prototype that writes itself out", Object.create(written)],
    ["a hidden toJSON", hidden],
    ["a hidden field", Object.defineProperty({}, "q", { value: SECRET })],
    ["a symbol field", { [Symbol("q")]: SECRET }],
    ["a class instance", new Map()],
    ["a getter", getter],
    ["text", SECRET],
    ["nothing at all", null],
  ];
  for (const [name, input] of inputs) {
    const out = screen([
      ...RESTRICTED,
      says(use("b", "search_help", input)),
      gives(result("b", OWN)),
    ]);
    assert.deepEqual(blocks(out.request, 3)[0]?.input, gate.WITHHELD_INPUT, name);
    assert.ok(!sent(out.request).includes("Bills 27"), name);
    assert.deepEqual(kinds(out), ["tool_result", "derived_input", "derived_result"], name);
  }
  // A plain object without a prototype is still plain.
  const bare = Object.create(null) as object;
  const out = screen([...RESTRICTED, says(use("b", "search_help", bare))]);
  assert.equal(blocks(out.request, 3)[0]?.input, bare);

  // A `toJSON` every object inherits would write an empty input out as something else.
  Object.defineProperty(Object.prototype, "toJSON", { value: () => 1, configurable: true });
  let kept: unknown;
  try {
    kept = blocks(screen([...RESTRICTED, says(use("b", "search_help"))]).request, 3)[0]?.input;
  } finally {
    delete (Object.prototype as { toJSON?: unknown }).toJSON;
  }
  assert.equal(kept, gate.WITHHELD_INPUT);
});

void test("A8 review L-1: an own-records result withheld for its input says the call was made and must not be repeated", () => {
  const messages = [
    ...RESTRICTED,
    says(use("b", "mantua_execute_trade", { note: SECRET }), use("c", "get_game", { g: SECRET })),
    gives(result("b", OWN), result("c", SECRET)),
  ];
  const once = screen(messages);
  assert.deepEqual(blocks(once.request, 4), [
    result("b", gate.WITHHELD_RECEIPT),
    result("c", gate.WITHHELD_RESULT),
  ]);
  assert.match(gate.WITHHELD_RECEIPT, /was made.*Do not make the call again.*records/);
  assert.doesNotMatch(gate.WITHHELD_RECEIPT, /not available/);
  const again = screen(once.request.messages);
  assert.deepEqual(again.request, once.request);
  assert.deepEqual(again.violations, [], "the receipt is not withheld a second time");
});

void test("A8 review L-2: either notice marks what follows it, even behind an own-records call", () => {
  for (const notice of [gate.WITHHELD_RESULT, gate.WITHHELD_RECEIPT]) {
    const out = screen([
      { role: "user", content: "q" },
      says(use("a", "get_user_wallet")),
      gives(result("a", notice)),
      says({ type: "text", text: SECRET }, use("b", "search_help", { q: SECRET })),
    ]);
    assert.ok(!sent(out.request).includes("Bills 27"));
    assert.deepEqual(blocks(out.request, 2), [result("a", notice)]);
    assert.deepEqual(kinds(out), ["derived_text", "derived_input"]);
  }
});

void test("A8 review: string content that is already the notice is not reported again", () => {
  const once = screen([...RESTRICTED, { role: "assistant", content: SECRET }]);
  assert.equal(once.request.messages[3]?.content, gate.WITHHELD_TEXT);
  assert.deepEqual(kinds(once), ["tool_result", "derived_text"]);
  assert.deepEqual(screen(once.request.messages).violations, []);
});

void test("AI-10: thinking after a restricted result is left out; thinking before it is kept as it was", () => {
  const messages = [
    { role: "user", content: "q" },
    says(thinking("before"), use("a", "get_game")),
    gives(result("a", SECRET)),
    says(
      thinking(SECRET),
      { type: "redacted_thinking", data: SECRET },
      { type: "text", text: "x" },
      thinking(""),
      use("b", "get_user_wallet"),
    ),
    gives(result("b", OWN)),
    says(thinking(SECRET)),
  ];
  const out = screen(messages);
  assert.ok(!sent(out.request).includes("Bills 27"));
  assert.deepEqual(out.request.messages[1], messages[1]);
  assert.deepEqual(blocks(out.request, 3), [
    { type: "text", text: gate.WITHHELD_TEXT },
    use("b", "get_user_wallet"),
  ]);
  assert.deepEqual(
    blocks(out.request, 5),
    [{ type: "text", text: gate.WITHHELD_TEXT }],
    "a message is never left empty",
  );
  assert.equal(kinds(out).filter((k) => k === "derived_thinking").length, 4);
});

void test("AI-10: audit reports the same and sends the same object; off reads nothing", () => {
  const messages = [...RESTRICTED, says(thinking(SECRET), use("b", "search_help", { q: SECRET }))];
  const r = req(messages);
  const audit = gate.screenRequest(r, { mode: "audit", destination: ANTHROPIC });
  assert.equal(audit.request, r);
  assert.deepEqual(audit.violations, screen(messages).violations);
  assert.deepEqual(kinds(audit), ["tool_result", "derived_thinking", "derived_input"]);
  assert.ok(!JSON.stringify(audit.violations).includes("Bills"));
  const unreadable = {
    get messages(): Message[] {
      throw new Error("read");
    },
  };
  const off = gate.screenRequest(unreadable, { mode: "off", destination: "nowhere" });
  assert.equal(off.request, unreadable);
});

void test("AI-10: a destination the registry does not list is refused, even with nothing restricted in the request", () => {
  const harmless: Message[] = [{ role: "user", content: "hello" }];
  for (const destination of ["some-new-provider", "", "Anthropic", "anthropic "]) {
    const out = screen(harmless, "enforce", destination);
    assert.equal(out.blocked, true, destination);
    assert.deepEqual(kinds(out), ["unknown_destination"]);
    assert.equal(screen(harmless, "audit", destination).blocked, false, "audit only reports");
  }
  assert.equal(screen(harmless).blocked, false);

  const seen: unknown[] = [];
  const client = { create: (p: OutboundRequest) => seen.push(p) };
  const guarded = gate.guardInference(client, { destination: "some-new-provider" });
  const before = process.env["INFERENCE_GATE"];
  process.env["INFERENCE_GATE"] = "enforce";
  try {
    assert.throws(() => guarded.create(req(harmless)), gate.InferenceBlocked);
  } finally {
    if (before === undefined) delete process.env["INFERENCE_GATE"];
    else process.env["INFERENCE_GATE"] = before;
  }
  assert.equal(seen.length, 0);
});

void test("AI-10: screening time grows with the size of the request, not its square", () => {
  const long = (n: number): Message[] => [
    ...RESTRICTED,
    ...Array.from({ length: n }, (_, i) =>
      says(thinking("t"), use(`c${String(i)}`, "search_help", { q: SECRET })),
    ),
    says(
      use("wide", "search_help", Object.fromEntries(Array.from({ length: n }, (_, i) => [i, i]))),
    ),
  ];
  const time = (n: number) => {
    const messages = long(n);
    const start = performance.now();
    assert.ok(!sent(screen(messages).request).includes("Bills 27"));
    return performance.now() - start;
  };
  time(5_000);
  // Eight times the input; a quadratic pass would take about 64 times as long.
  assert.ok(time(80_000) < 30 * Math.max(time(10_000), 5));
});
