/**
 * Plan B2 without a database: what the portfolio change says when it
 * cannot be read, that it never throws or holds a response back, the
 * optimizer's line, and the two assistant tools: offered only with the
 * switch on, and silent while a source is not cleared for a model. The
 * figures are tested against Postgres in `portfolio-change-db.test.ts`.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { DB } from "../../db/client.ts";
import { FORBIDDEN, toApi, type ToolContext } from "../assistant/registry.ts";
import { jointRiskTool, portfolioChangeTool } from "../assistant/tools-portfolio.ts";
import { offeredTools, TOOLS } from "../assistant/tools.ts";
import { MODEL_URL } from "../exposure/correlation-model.ts";
import { deniedSources } from "../inference-gate/gate.ts";
import { sourcesOfTool } from "../inference-gate/provenance.ts";
import { NOT_SIMULATED_NOTE, ZERO_CORRELATION_NOTE } from "../portfolio-intel/change-report.ts";
import { NO_SIGNAL_REASON } from "../portfolio-intel/optimizer.ts";
import { assemble } from "./assemble.ts";
import { optimizerLine, portfolioChangeOf } from "./portfolio-change.ts";
import { frame, snapshot } from "./preview-fake.ts";
import type { Preview } from "./types.ts";

let reads = 0;
/** A database nothing may read: any use of it throws, and is counted. */
const NO_DB = new Proxy(
  {},
  {
    get: () => {
      reads += 1;
      throw new Error("secret connection text");
    },
  },
) as unknown as DB;
/** A database that never answers. */
const forever = new Promise(() => undefined);
const HUNG = {
  select: () => ({ from: () => ({ where: () => forever }) }),
} as unknown as DB;
const preview = (expiresAt = Date.now() + 60_000): Preview => ({
  ...assemble(snapshot(), frame({ expiresAt })),
  changes: [],
});
const ctx = { db: NO_DB, now: Date.now(), accountId: "paper-a" } satisfies ToolContext;

void test("a failed read is unavailable with a fixed reason, never a throw or the error's own text", async () => {
  const c = await portfolioChangeOf(NO_DB, preview(), false);
  assert.ok(c.status === "unavailable");
  assert.deepEqual([c.reason, c.optimizer], ["the stored data could not be read", null]);
});

void test("a read that does not answer is given up at the limit", async () => {
  const t0 = performance.now();
  const c = await portfolioChangeOf(HUNG, preview(), false, 30);
  assert.ok(c.status === "unavailable" && c.reason === "the analysis took too long");
  assert.ok(performance.now() - t0 < 2000);
});

void test("a decided or an expired preview has no change to show, and nothing is read", async () => {
  reads = 0;
  const decided = await portfolioChangeOf(NO_DB, preview(), true);
  assert.ok(decided.status === "unavailable" && /already decided/.test(decided.reason));
  const old = await portfolioChangeOf(NO_DB, preview(Date.now() - 1), false);
  assert.ok(old.status === "unavailable" && /expired/.test(old.reason));
  assert.equal(reads, 0);
});

void test("the optimizer's line says no action and why, and never shows an allocation", () => {
  assert.equal(
    optimizerLine({ status: "no_action", reasons: [NO_SIGNAL_REASON] }),
    `Portfolio optimizer: no action. Reason: ${NO_SIGNAL_REASON}`,
  );
  assert.match(optimizerLine({ status: "refused", reasons: ["x"] }), /not available. Reason: x$/);
  assert.doesNotMatch(optimizerLine({ status: "allocated", reasons: ["buy 100"] }), /\d/);
});

void test("the note on the zero correlation is true of every stored model version", () => {
  const doc = JSON.parse(readFileSync(MODEL_URL, "utf8")) as {
    versions: { estimates: Record<string, { rho: number; small: boolean }> }[];
  };
  assert.match(ZERO_CORRELATION_NOTE, /is zero/);
  for (const v of doc.versions)
    for (const [kind, e] of Object.entries(v.estimates))
      assert.deepEqual([kind, e.rho, e.small], [kind, 0, false]);
});

void test("switch off: the assistant is offered the allowlist itself; on: two read tools more", () => {
  for (const off of [undefined, {}, { PORTFOLIO_INTEL: "0" }, { MARKET_INTEL: "operator" }])
    assert.equal(offeredTools(off), TOOLS);
  const on = offeredTools({ PORTFOLIO_INTEL: "operator" });
  assert.deepEqual(on.slice(0, TOOLS.length), TOOLS);
  assert.deepEqual(
    on.slice(TOOLS.length).map((t) => [t.name, t.kind]),
    [
      ["portfolio_change", "read"],
      ["portfolio_joint_risk", "read"],
    ],
  );
  for (const t of on.slice(TOOLS.length)) {
    assert.doesNotMatch(t.name.replaceAll("_", " "), FORBIDDEN);
    assert.doesNotMatch(
      t.description,
      /\b(change|update|set|place|execute|cancel|withdraw|transfer|live)\b/i,
    );
    const api = toApi(t).input_schema as { type: string; additionalProperties?: boolean };
    assert.deepEqual([api.type, api.additionalProperties], ["object", false]);
  }
});

void test("rights: while a source is not cleared the tools read nothing and give no figure, gate off included", async () => {
  delete process.env["INFERENCE_GATE"];
  reads = 0;
  const input = { add: [{ contractId: "c", side: "yes" as const, contracts: 10 }], reduce: [] };
  for (const [name, r] of [
    ["portfolio_change", await portfolioChangeTool.run(input, ctx)],
    ["portfolio_joint_risk", await jointRiskTool.run({}, ctx)],
  ] as const) {
    const x = r as Record<string, unknown>;
    assert.deepEqual(Object.keys(x).sort(), ["account", "error", "note", "screen"]);
    assert.match(String(x["error"]), /not cleared for use by an AI model/);
    // every source behind the figures is named in the entry, and each is denied today
    assert.deepEqual(sourcesOfTool(name), [
      "espn-site-api",
      "sportradar-nfl",
      "nflverse",
      "the-odds-api",
      "polymarket-intl",
    ]);
    assert.deepEqual(deniedSources(name, "anthropic"), sourcesOfTool(name));
  }
  assert.equal(reads, 0);
});

void test("the what-if takes contracts and sizes only: a forecast, model, cost, risk state or account type is refused", () => {
  const ok = { add: [{ contractId: "c", contracts: 10 }] };
  const parses = (x: unknown) => portfolioChangeTool.input.safeParse(x).success;
  assert.ok(parses(ok));
  for (const extra of ["accountType", "models", "riskState", "events", "capitalUsd", "seed"])
    assert.ok(!parses({ ...ok, [extra]: "paper" }), extra);
  for (const extra of ["costUsd", "probability", "price"])
    assert.ok(!parses({ add: [{ ...ok.add[0], [extra]: 1 }] }), extra);
  assert.ok(!parses({}), "nothing to change");
  assert.ok(!parses({ add: [{ contractId: "c", contracts: 1.5 }] }));
  assert.ok(!parses({ add: Array.from({ length: 6 }, () => ok.add[0]) }));
  assert.match(NOT_SIMULATED_NOTE, /not available/);
});
