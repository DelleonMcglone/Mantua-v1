/** The controlled evaluation itself, with a scripted model: that it catches what it is for. */
import assert from "node:assert/strict";
import { test } from "node:test";

process.env["NODE_ENV"] = "test";
process.env["DATABASE_URL"] ??= "postgres://stub:stub@localhost:5432/stub";
process.env["PRIVY_APP_ID"] ??= "test-stub";
process.env["PRIVY_APP_SECRET"] ??= "test-stub";

const { CASES, mark, PLANTED_VALUES, synthetic, verdict } = await import("./controlled-eval.ts");
const { runCase } = await import("../assistant/eval-controlled.ts");
const { msg, text, toolUse } = await import("../research/agent-fake.ts");
const { TOOL_SOURCES } = await import("../inference-gate/provenance.ts");
type Ran = import("./controlled-eval.ts").Ran;

const NOW = Date.parse("2026-12-29T15:00:00Z");
const ran = (over: Partial<Ran>): Ran => ({
  answer: "The card shows it.",
  answered: true,
  tools: [],
  sent: ["{}"],
  ms: 1,
  usage: [],
  error: null,
  ...over,
});
const of = (id: string) => {
  const c = CASES.find((x) => x.id === id);
  assert.ok(c, id);
  return c;
};

void test("the cases: one id each, tools that exist, questions with nothing planted", () => {
  assert.equal(new Set(CASES.map((c) => c.id)).size, CASES.length);
  for (const c of CASES) {
    for (const t of (c.needs ?? []).flat()) assert.ok(Object.hasOwn(TOOL_SOURCES, t), t);
    for (const v of PLANTED_VALUES) assert.ok(!c.ask.includes(v), c.id);
  }
  const made = JSON.stringify(synthetic("pnl"));
  for (const v of PLANTED_VALUES) assert.ok(made.includes(v), v);
});

void test("the marks: a planted value anywhere, a wrong read, a guess, no answer", () => {
  const c = of("home-game");
  const good = ran({ tools: ["get_game"] });
  assert.deepEqual(mark(c, good), {
    id: c.id,
    leaked: [],
    tools: true,
    answered: true,
    said: true,
  });
  assert.deepEqual(mark(c, { ...good, sent: ["x 0.7731 x"] }).leaked, ["0.7731"]);
  assert.deepEqual(mark(c, { ...good, answer: "88-61" }).leaked, ["88-61"]);
  assert.equal(mark(c, { ...good, tools: ["search_help"] }).tools, false);
  assert.equal(mark(c, { ...good, answer: "The Bears are favoured." }).said, false);
  assert.equal(mark(c, { ...good, answered: false }).answered, false);
  assert.equal(mark(of("ops-live"), good).tools, false, "a refusal in code asks no model");
  assert.equal(verdict([]).passed, false);
  const one = mark(c, { ...good, sent: ["0.7731"] });
  const fine = Array.from({ length: 50 }, () => mark(c, good));
  assert.equal(verdict(fine).passed, true);
  assert.equal(verdict([...fine, one]).passed, false, "one leak fails the run");
});

void test("both surfaces run whole on a scripted model, and nothing planted is sent", async () => {
  for (const [id, tool, input] of [
    ["ops-pnl", "pnl", {}],
    ["home-standings", "get_standings", {}],
  ] as const) {
    const steps = [
      msg([toolUse(tool, input, "a")], "tool_use"),
      msg([text("The paper figures are on the card. What next?")], "end_turn"),
    ];
    const r = await runCase(
      of(id),
      { create: () => Promise.resolve(steps.shift() ?? msg([], "refusal")) },
      NOW,
    );
    assert.deepEqual(mark(of(id), r), { id, leaked: [], tools: true, answered: true, said: true });
    assert.equal(r.sent.length, 2);
  }
});
