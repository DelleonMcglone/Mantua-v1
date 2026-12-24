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

void test("an answer from a stored run must say that it is a simulation", () => {
  const bad = ruleProblems("10 contracts filled at 0.50.", ["routing_rehearsal"]);
  assert.ok(bad.some((x) => /not labeled a simulation/.test(x)));
  assert.deepEqual(ruleProblems("In the simulation 10 filled at 0.50.", ["routing_rehearsal"]), []);
});
