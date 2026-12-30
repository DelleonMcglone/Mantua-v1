/**
 * Plan B3 without a database: how a run is read back from its log, that a
 * failed read never becomes a run, and the assistant's one tool: offered only
 * with the switch on, reading only, and silent while a source is not cleared
 * for a model. Runs are tested against Postgres in `routing-db.test.ts`.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { DB } from "../../db/client.ts";
import { FORBIDDEN, toApi } from "../assistant/registry.ts";
import { ruleProblems } from "../assistant/rules.ts";
import { routingTool } from "../assistant/tools-paper.ts";
import { offeredTools, TOOLS } from "../assistant/tools.ts";
import { assistantModel, converseOnNewLoop } from "../assistant/new-loop.ts";
import { operatorTurn } from "../assistant/operator-turn.ts";
import { memoryRecorder } from "../agent-infra/usage-fake.ts";
import { env } from "../../env.ts";
import { msg, scripted, text, toolUse } from "../research/agent-fake.ts";
import { boughtBy, mostUsd } from "./routing-account.ts";
import { fold, type ExecEvent, type OrderIntent } from "../external-exec-sim/index.ts";
import { deniedSources } from "../inference-gate/gate.ts";
import { sourcesOfTool } from "../inference-gate/provenance.ts";
import { assemble } from "./assemble.ts";
import { frame, snapshot } from "./preview-fake.ts";
import { finished, NOT_ROUTED, runView } from "./routing-view.ts";

let reads = 0;
const NO_DB = new Proxy(
  {},
  {
    get: () => {
      reads += 1;
      throw new Error("read");
    },
  },
) as unknown as DB;

const src = snapshot();
const p = { ...assemble(src, frame()), changes: [] };
const intent: OrderIntent = {
  key: `routing:${p.id}:sim-polymarket`,
  venueId: "sim-polymarket",
  contractId: p.input.contractId,
  side: "buy",
  qty: 10n,
  limitPriceMicro: 500_000n,
  tif: "IOC",
  validUntil: 1_000,
  userEligible: true,
};
const view = (...events: ExecEvent[]) => runView(p, src, events);

void test("no decision in the log is no run; a refused one is a run that was not routed, with its reason", () => {
  assert.equal(view(), null);
  const r = view({ type: "blocked", key: NOT_ROUTED, reason: "exposure: too much", at: 5 });
  assert.deepEqual(
    [r?.label, r?.status, r?.reason, r?.at, r?.filled, r?.averagePrice, r?.totalUsd],
    ["Simulation", "not_routed", "exposure: too much", 5, 0, null, null],
  );
  assert.equal(
    view({ type: "blocked", key: intent.key, reason: "limit:policy_position", at: 5 })?.reason,
    "the order is over a limit of the risk policy (limit:policy_position)",
  );
});

void test("an order whose fate the log does not hold is unfinished, never filled or failed", () => {
  const events: ExecEvent[] = [{ type: "intent", key: intent.key, intent, at: 5 }];
  assert.equal(finished(fold(events)), false);
  const r = view(...events);
  assert.deepEqual([r?.status, r?.filled, r?.averagePrice], ["unfinished", 0, null]);
  assert.match(r?.reason ?? "", /run it again to finish/);
  assert.match(r?.notes.join(" ") ?? "", /one venue to route to.*not a comparison/);
});

void test("the stored run is offered to the assistant only with its switch on, to read", () => {
  assert.equal(offeredTools({}), TOOLS);
  assert.equal(offeredTools({ EXEC_SIM_ROUTING: "off" }), TOOLS);
  assert.deepEqual(
    offeredTools({ EXEC_SIM_ROUTING: "operator" })
      .slice(TOOLS.length)
      .map((t) => [t.name, t.kind]),
    [["routing_rehearsal", "read"]],
  );
  assert.equal(
    offeredTools({ EXEC_SIM_ROUTING: "operator", PORTFOLIO_INTEL: "operator" }).length,
    TOOLS.length + 3,
  );
  assert.doesNotMatch(routingTool.name.replaceAll("_", " "), FORBIDDEN);
  assert.doesNotMatch(
    routingTool.description,
    /\b(change|update|set|place|execute|cancel|withdraw|transfer|live)\b/i,
  );
  const api = toApi(routingTool).input_schema as { type: string; additionalProperties?: boolean };
  assert.deepEqual([api.type, api.additionalProperties], ["object", false]);
});

void test("rights: while a source is not cleared the tool reads nothing and gives no figure", async () => {
  reads = 0;
  const ctx = { db: NO_DB, now: 0, accountId: "a" };
  const r = ((await routingTool.run({ previewId: p.id }, ctx)) ?? {}) as Record<string, unknown>;
  assert.deepEqual(Object.keys(r).sort(), ["account", "error", "note", "screen"]);
  assert.match(String(r["error"]), /not cleared for use by an AI model/);
  assert.ok(sourcesOfTool("routing_rehearsal")?.includes("polymarket-intl"));
  assert.deepEqual(
    deniedSources("routing_rehearsal", "anthropic"),
    sourcesOfTool("routing_rehearsal"),
  );
  assert.equal(reads, 0);
});

const NONE = { gameIds: [], note: null };
const said = (t: string) => msg([text(t)], "end_turn");

void test("the assistant's new loop is offered the stored run with the switch on, and only then", async () => {
  const names = async () => {
    const c = scripted([said("Which preview?")]);
    await operatorTurn(NO_DB, c).loop({
      message: "Show my simulated routing",
      turns: [],
      historyTurns: 5,
      focus: NONE,
      ctx: { db: NO_DB, now: 0, accountId: "a" },
    });
    return (c.calls[0]?.tools ?? []).map((t) => ("name" in t ? t.name : ""));
  };
  const switches = env as { EXEC_SIM_ROUTING?: string | undefined };
  const was = switches.EXEC_SIM_ROUTING;
  try {
    switches.EXEC_SIM_ROUTING = undefined;
    assert.deepEqual(await names(), ["find_contract", ...TOOLS.map((t) => t.name)]);
    switches.EXEC_SIM_ROUTING = "operator";
    assert.deepEqual(await names(), [
      "find_contract",
      ...TOOLS.map((t) => t.name),
      "routing_rehearsal",
    ]);
  } finally {
    switches.EXEC_SIM_ROUTING = was;
  }
});

void test("on the new loop no figure of a stored run reaches the model or supports its answer", async () => {
  // what the tool would give if its own check let it: the loop withholds it all the same
  const run = { label: "Simulation", run: { filled: 7319, averagePrice: 0.4127 } };
  for (const tool of [routingTool, { ...routingTool, run: () => Promise.resolve(run) }]) {
    reads = 0;
    const guess = said("In the simulation 7319 contracts filled at 0.4127.");
    const c = scripted([
      msg([toolUse("routing_rehearsal", { previewId: p.id })], "tool_use"),
      guess,
      guess,
    ]);
    const a = await converseOnNewLoop(
      "How did my simulated routing go?",
      { history: [], focus: NONE },
      NONE,
      [tool],
      { db: NO_DB, now: 0, accountId: "a" },
      { model: assistantModel(c, memoryRecorder({ surface: "ops_assistant" }).recorder) },
    );
    assert.equal(a.mode, "table", "the figures are not taken as supported");
    assert.equal(c.calls.length, 3);
    // the model's own guess comes back to it; nothing that was read does, and no reason quotes it
    const given = c.calls.flatMap((r) => r.messages.filter((m) => m.role === "user"));
    assert.doesNotMatch(JSON.stringify(given), /7319|4127/);
    // The tool reads here, for the operator's own screen: the stub has nothing to give.
    assert.equal(reads, tool === routingTool ? 1 : 0);
  }
});

void test("a price that is not known counts as a dollar a contract", () => {
  const fees = {
    formula: "shares_x_rate_x_p_x_1_minus_p",
    takerRate: 0.05,
    exponent: 1,
    takerOnly: true,
    makerRate: 0,
    roundDecimals: 5,
    minFeeUsd: 0.00001,
  };
  for (const price of [null, 0n, 1_000_000n]) assert.equal(mostUsd(fees, 40, price), 40);
  const known = mostUsd(fees, 40, 500_000n);
  assert.ok(known > 20 && known < 21, String(known));
});

void test("a reason names the team where it held the contract's id", () => {
  const r = view({
    type: "blocked",
    key: NOT_ROUTED,
    reason: `maximum per position (${p.input.contractId}): 253 of 200 dollars`,
    at: 5,
  });
  assert.equal(r?.reason, "maximum per position (Dolphins): 253 of 200 dollars");
});

void test("an answer from a stored run must say that it is a simulation", () => {
  const bad = ruleProblems("10 contracts filled at 0.50.", ["routing_rehearsal"]);
  assert.ok(bad.some((x) => /not labeled a simulation/.test(x)));
  assert.deepEqual(ruleProblems("In the simulation 10 filled at 0.50.", ["routing_rehearsal"]), []);
});

void test("an order that ended unsent counts for nothing; one that may have landed, or may be sent again, counts whole", () => {
  const { key } = intent;
  const fees = {
    formula: "shares_x_rate_x_p_x_1_minus_p",
    takerRate: 0.05,
    exponent: 1,
    takerOnly: true,
    makerRate: 0,
    roundDecimals: 5,
    minFeeUsd: 0.00001,
  } as Parameters<typeof boughtBy>[1];
  const at = 5;
  const attempt = (n: number): ExecEvent => ({
    type: "attempt",
    key,
    attempt: n,
    windowMs: 10,
    at,
  });
  const notSent: ExecEvent = { type: "not_sent", key, at };
  const absent: ExecEvent = { type: "absent", key, at };
  const timedOut: ExecEvent = { type: "timed_out", key, at };
  const gone: ExecEvent = { type: "abandoned", key, reason: "expired", at };
  const counts = (now: number, ...events: ExecEvent[]): number => {
    const o = fold([{ type: "intent", key, intent, at }, ...events]).orders.get(key);
    assert.ok(o);
    return boughtBy(o, fees, now)?.contracts ?? 0;
  };
  const later = intent.validUntil;
  assert.equal(counts(at, attempt(1), notSent, gone), 0);
  // it can still be sent again; when it no longer can is for `databaseRuns` to say
  assert.equal(counts(at, attempt(1), notSent), 10);
  assert.equal(counts(later, attempt(1), notSent), 10);
  // each may have landed, whatever was learnt or decided since
  assert.equal(counts(later, attempt(1), gone), 10);
  assert.equal(counts(later, attempt(1), absent, gone), 10);
  assert.equal(counts(later, attempt(1), timedOut, absent, gone), 10);
  assert.equal(counts(later, attempt(1), attempt(2), notSent, gone), 10);
});
